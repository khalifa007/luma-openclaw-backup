import { sql } from '../db/index.js';
import { queueProvisioningJob, JOB_TYPES } from '../queue/index.js';
import dockerSwarm from '../services/docker-swarm.js';
import { getImageSpec, listImageTypes, IMAGE_REGISTRY } from '../config/image-registry.js';

const MAX_CLUSTER_INSTANCES = parseInt(process.env.MAX_CLUSTER_INSTANCES || '10');

// Map provider names to env var keys
const API_KEY_ENV_MAP = {
    anthropic: 'ANTHROPIC_API_KEY',
    openai: 'OPENAI_API_KEY',
    google: 'GOOGLE_API_KEY',
    openrouter: 'OPENROUTER_API_KEY',
    zai: 'ZAI_API_KEY',
};

function parseApiCredentials(raw) {
    if (!raw) return null;
    try {
        const parsed = JSON.parse(raw);
        return {
            provider: parsed.provider,
            keyMasked: parsed.key ? '...' + parsed.key.slice(-4) : null,
        };
    } catch {
        // Legacy: raw string = anthropic key
        return {
            provider: 'anthropic',
            keyMasked: raw ? '...' + raw.slice(-4) : null,
        };
    }
}

function maskToken(token) {
    if (!token) return null;
    return '...' + token.slice(-4);
}

export async function instanceRoutes(app) {

    // List available image types for the create-instance dropdown
    app.get('/api/images', async () => ({ images: listImageTypes() }));

    // Create instance (credit-gated, no invite code needed)
    app.post('/api/instances', async (request, reply) => {
        if (!request.userId) {
            return reply.status(401).send({ error: 'Authentication required' });
        }

        const { name, telegramBotToken, telegramUserId, imageType = 'openclaw', apiKey, model, provider } = request.body;

        // Validate image type
        let spec;
        try {
            spec = getImageSpec(imageType);
        } catch (err) {
            return reply.status(400).send({ error: err.message });
        }

        if (!name || typeof name !== 'string' || name.trim().length === 0) {
            return reply.status(400).send({ error: 'Instance name is required' });
        }

        if (spec.requiresTelegramToken && !telegramBotToken) {
            return reply.status(400).send({ error: 'Telegram bot token is required for this image type' });
        }

        if (telegramBotToken && !/^\d+:[A-Za-z0-9_-]+$/.test(telegramBotToken)) {
            return reply.status(400).send({ error: 'Invalid Telegram bot token format' });
        }

        // Validate Telegram User ID if provided
        if (telegramUserId && !/^\d+$/.test(telegramUserId)) {
            return reply.status(400).send({ error: 'Telegram User ID must be numeric (e.g., 123456789)' });
        }

        if (spec.requiresApiKey && !apiKey) {
            return reply.status(400).send({ error: `${spec.apiKeyLabel || 'API key'} is required for this image type` });
        }

        // Global cluster capacity check (fail fast, before any DB writes).
        // Uses weighted count so lightweight images (picoclaw) don't consume a full slot.
        const activeByType = await sql`
            SELECT image_type, COUNT(*) as count FROM instances
            WHERE status NOT IN ('deleted', 'deleting')
            GROUP BY image_type
        `;
        const weightedTotal = activeByType.reduce((sum, row) => {
            const weight = IMAGE_REGISTRY[row.image_type]?.clusterWeight ?? 1.0;
            return sum + parseInt(row.count) * weight;
        }, 0);
        if (weightedTotal >= MAX_CLUSTER_INSTANCES) {
            return reply.status(503).send({
                error: 'The platform is currently at full capacity. Please try again later, or free up space by deleting or freezing an existing instance.',
            });
        }

        // Atomic credit check + instance creation (prevents concurrent overspending or limit bypass)
        const apiCredentials = apiKey ? JSON.stringify({ provider: provider || 'anthropic', key: apiKey }) : null;
        let instance;
        try {
            instance = await sql.begin(async (tx) => {
                const [user] = await tx`SELECT credits FROM users WHERE id = ${request.userId} FOR UPDATE`;
                if (parseFloat(user.credits) < 0.02) {
                    throw Object.assign(new Error('Insufficient credits. You need at least $0.02 to create an instance.'), { statusCode: 400 });
                }
                // Enforce per-user instance limit inside the transaction to prevent race conditions
                const [{ count: instanceCount }] = await tx`
                    SELECT COUNT(*) FROM instances
                    WHERE user_id = ${request.userId}
                    AND status NOT IN ('deleted', 'deleting')
                `;
                if (parseInt(instanceCount) >= 3) {
                    throw Object.assign(new Error('Instance limit reached. You can have a maximum of 3 instances.'), { statusCode: 400 });
                }
                const [row] = await tx`
                    INSERT INTO instances (user_id, name, telegram_bot_token, telegram_user_id, image_type, api_credentials, status)
                    VALUES (${request.userId}, ${name.trim()}, ${telegramBotToken || null}, ${telegramUserId || null}, ${imageType}, ${apiCredentials}, 'pending')
                    RETURNING id, name, status, image_type
                `;
                return row;
            });
        } catch (err) {
            if (err.statusCode === 400) {
                return reply.status(400).send({ error: err.message });
            }
            throw err;
        }

        // Queue provisioning job
        try {
            // Auto-prefix model with provider if missing slash
            let effectiveModel = model || null;
            const effectiveProvider = provider || 'anthropic';
            if (effectiveModel && !effectiveModel.includes('/') && effectiveProvider) {
                effectiveModel = `${effectiveProvider}/${effectiveModel}`;
            }

            await queueProvisioningJob(JOB_TYPES.CREATE_INSTANCE, {
                type: JOB_TYPES.CREATE_INSTANCE,
                instanceId: instance.id,
                userId: request.userId,
                telegramBotToken: telegramBotToken || null,
                telegramUserId: telegramUserId || null,
                imageType,
                apiKey: apiKey || null,
                apiKeyProvider: effectiveProvider,
                model: effectiveModel,
            });
        } catch (queueError) {
            console.error('Failed to queue provisioning job:', queueError.message);
        }

        return {
            success: true,
            instanceId: instance.id,
            instance: {
                id: instance.id,
                name: instance.name,
                status: 'pending',
                message: 'Instance creation queued. It will be ready in a few minutes.',
            }
        };
    });

    // List user's instances
    app.get('/api/instances', async (request, reply) => {
        if (!request.userId) {
            return reply.status(401).send({ error: 'Authentication required' });
        }
        const instances = await sql`
            SELECT
                i.id,
                i.name,
                i.status,
                i.namespace,
                i.telegram_bot_token,
                i.image_type,
                i.api_credentials,
                i.frozen_at,
                i.created_at,
                i.provisioned_at
            FROM instances i
            WHERE i.user_id = ${request.userId} AND i.status != 'deleted'
            ORDER BY i.created_at DESC
            LIMIT 50
        `;
        // Add masked fields, remove secrets
        const safeInstances = instances.map(inst => {
            const { telegram_bot_token, api_credentials, ...safe } = inst;
            safe.telegram_token_masked = maskToken(telegram_bot_token);
            safe.api_key_info = parseApiCredentials(api_credentials);
            return safe;
        });
        return { instances: safeInstances };
    });

    // Get single instance
    app.get('/api/instances/:id', async (request, reply) => {
        if (!request.userId) {
            return reply.status(401).send({ error: 'Authentication required' });
        }
        const { id } = request.params;

        const [instance] = await sql`
            SELECT i.*
            FROM instances i
            WHERE i.id = ${id} AND i.user_id = ${request.userId}
        `;

        if (!instance) {
            return reply.status(404).send({ error: 'Instance not found' });
        }

        const { telegram_bot_token, api_credentials, ...safeInstance } = instance;
        safeInstance.telegram_token_masked = maskToken(telegram_bot_token);
        safeInstance.api_key_info = parseApiCredentials(api_credentials);

        return { instance: safeInstance };
    });

    // Delete instance (triggers cleanup via queue)
    app.delete('/api/instances/:id', async (request, reply) => {
        if (!request.userId) {
            return reply.status(401).send({ error: 'Authentication required' });
        }
        const { id } = request.params;

        const [instance] = await sql`
            SELECT id, namespace, status, user_id FROM instances WHERE id = ${id} AND user_id = ${request.userId}
        `;

        if (!instance) {
            return reply.status(404).send({ error: 'Instance not found' });
        }

        if (instance.status === 'deleted' || instance.status === 'deleting') {
            return reply.status(400).send({ error: 'Instance is already being deleted or deleted' });
        }

        // If frozen or suspended, also clear frozen_at
        if (instance.status === 'frozen' || instance.status === 'suspended') {
            await sql`UPDATE instances SET frozen_at = NULL WHERE id = ${id}`;
        }

        // Mark as deleting
        await sql`
            UPDATE instances SET status = 'deleting' WHERE id = ${id}
        `;

        // Queue deletion job
        try {
            await queueProvisioningJob(JOB_TYPES.DELETE_INSTANCE, {
                type: JOB_TYPES.DELETE_INSTANCE,
                instanceId: id,
                namespace: instance.namespace,
                userId: instance.user_id,
            });
        } catch (queueError) {
            console.error('Failed to queue deletion job:', queueError.message);
            // Revert status if queueing failed
            await sql`
                UPDATE instances SET status = ${instance.status} WHERE id = ${id}
            `;
            return reply.status(500).send({ error: 'Failed to queue deletion. Please try again.' });
        }

        return {
            success: true,
            message: 'Instance deletion queued. It will be removed shortly.'
        };
    });

    // Get instance logs/events (for debugging)
    app.get('/api/instances/:id/jobs', async (request, reply) => {
        if (!request.userId) {
            return reply.status(401).send({ error: 'Authentication required' });
        }
        const { id } = request.params;

        // Verify ownership
        const [instance] = await sql`
            SELECT id FROM instances WHERE id = ${id} AND user_id = ${request.userId}
        `;
        if (!instance) {
            return reply.status(404).send({ error: 'Instance not found' });
        }

        const jobs = await sql`
            SELECT id, type, status, error_message, created_at
            FROM provisioning_jobs
            WHERE instance_id = ${id}
            ORDER BY created_at DESC
            LIMIT 20
        `;

        return { jobs };
    });

    // Retry failed provisioning
    app.post('/api/instances/:id/retry', async (request, reply) => {
        if (!request.userId) {
            return reply.status(401).send({ error: 'Authentication required' });
        }
        const { id } = request.params;

        const [instance] = await sql`
            SELECT id, user_id, telegram_bot_token, status, namespace, image_type, api_credentials
            FROM instances WHERE id = ${id} AND user_id = ${request.userId}
        `;

        if (!instance) {
            return reply.status(404).send({ error: 'Instance not found' });
        }

        if (instance.status !== 'error' && instance.status !== 'pending') {
            return reply.status(400).send({
                error: 'Can only retry instances with status "error" or "pending"'
            });
        }

        // Reset status to pending
        await sql`
            UPDATE instances SET status = 'pending' WHERE id = ${id}
        `;

        // Queue new provisioning job
        await queueProvisioningJob(JOB_TYPES.CREATE_INSTANCE, {
            type: JOB_TYPES.CREATE_INSTANCE,
            instanceId: id,
            userId: instance.user_id,
            telegramBotToken: instance.telegram_bot_token,
            imageType: instance.image_type || 'openclaw',
            apiKey: instance.api_credentials || null,
        });

        return {
            success: true,
            message: 'Provisioning retry queued'
        };
    });

    // Stop instance (freeze - scale to 0)
    app.post('/api/instances/:id/stop', async (request, reply) => {
        if (!request.userId) {
            return reply.status(401).send({ error: 'Authentication required' });
        }
        const { id } = request.params;

        const [instance] = await sql`
            SELECT id, status, user_id FROM instances WHERE id = ${id} AND user_id = ${request.userId}
        `;
        if (!instance) {
            return reply.status(404).send({ error: 'Instance not found' });
        }
        if (instance.status !== 'running') {
            return reply.status(400).send({ error: 'Instance must be running to stop' });
        }

        try {
            await queueProvisioningJob(JOB_TYPES.FREEZE_INSTANCE, {
                type: JOB_TYPES.FREEZE_INSTANCE,
                instanceId: id,
            });
            return { success: true, message: 'Instance is being stopped...' };
        } catch (err) {
            console.error('Failed to queue freeze:', err.message);
            return reply.status(500).send({ error: 'Failed to stop instance' });
        }
    });

    // Start instance (unfreeze - scale back to 1)
    app.post('/api/instances/:id/start', async (request, reply) => {
        if (!request.userId) {
            return reply.status(401).send({ error: 'Authentication required' });
        }
        const { id } = request.params;

        const [instance] = await sql`
            SELECT id, status, user_id FROM instances WHERE id = ${id} AND user_id = ${request.userId}
        `;
        if (!instance) {
            return reply.status(404).send({ error: 'Instance not found' });
        }
        if (instance.status !== 'frozen' && instance.status !== 'suspended') {
            return reply.status(400).send({ error: 'Instance must be frozen or suspended to start' });
        }

        // Atomic credit check (prevents concurrent overspending)
        try {
            await sql.begin(async (tx) => {
                const [user] = await tx`SELECT credits FROM users WHERE id = ${request.userId} FOR UPDATE`;
                if (parseFloat(user.credits) < 0.02) {
                    throw Object.assign(new Error('Insufficient credits. You need at least $0.02 to start an instance.'), { statusCode: 400 });
                }
            });
        } catch (err) {
            if (err.statusCode === 400) {
                return reply.status(400).send({ error: err.message });
            }
            throw err;
        }

        try {
            await queueProvisioningJob(JOB_TYPES.UNFREEZE_INSTANCE, {
                type: JOB_TYPES.UNFREEZE_INSTANCE,
                instanceId: id,
            });
            return { success: true, message: 'Instance is starting...' };
        } catch (err) {
            console.error('Failed to queue unfreeze:', err.message);
            return reply.status(500).send({ error: 'Failed to start instance' });
        }
    });



    // Update instance name
    app.patch('/api/instances/:id/name', async (request, reply) => {
        if (!request.userId) {
            return reply.status(401).send({ error: 'Authentication required' });
        }
        const { id } = request.params;
        const { name } = request.body;

        if (!name || typeof name !== 'string' || name.trim().length === 0) {
            return reply.status(400).send({ error: 'Name is required' });
        }
        if (name.trim().length > 100) {
            return reply.status(400).send({ error: 'Name must be 100 characters or less' });
        }

        const [instance] = await sql`
            SELECT id FROM instances WHERE id = ${id} AND user_id = ${request.userId}
        `;
        if (!instance) {
            return reply.status(404).send({ error: 'Instance not found' });
        }

        await sql`UPDATE instances SET name = ${name.trim()} WHERE id = ${id}`;
        return { success: true, name: name.trim() };
    });

    // Update Telegram bot token
    app.patch('/api/instances/:id/telegram-token', async (request, reply) => {
        if (!request.userId) {
            return reply.status(401).send({ error: 'Authentication required' });
        }
        const { id } = request.params;
        const { telegramBotToken } = request.body;

        if (!telegramBotToken || typeof telegramBotToken !== 'string') {
            return reply.status(400).send({ error: 'Telegram bot token is required' });
        }
        if (!/^\d+:[A-Za-z0-9_-]+$/.test(telegramBotToken.trim())) {
            return reply.status(400).send({ error: 'Invalid Telegram bot token format' });
        }

        const [instance] = await sql`
            SELECT id, namespace, status, image_type, gateway_token, telegram_user_id, config_overrides, api_credentials
            FROM instances WHERE id = ${id} AND user_id = ${request.userId}
        `;
        if (!instance) {
            return reply.status(404).send({ error: 'Instance not found' });
        }
        if (instance.status !== 'running') {
            return reply.status(400).send({ error: 'Instance must be running to update token' });
        }
        if (!instance.namespace) {
            return reply.status(400).send({ error: 'Instance is not fully provisioned' });
        }

        try {
            const token = telegramBotToken.trim();

            // Update DB
            await sql`UPDATE instances SET telegram_bot_token = ${token} WHERE id = ${id}`;

            // Update env var on running service (compatibility)
            await dockerSwarm.updateServiceEnv(instance.namespace, { TELEGRAM_BOT_TOKEN: token });

            // Regenerate configuration file
            const imgSpec = getImageSpec(instance.image_type || 'openclaw');
            const overrides = instance.config_overrides || {};
            const apiCreds = instance.api_credentials ? JSON.parse(instance.api_credentials) : null;

            let newConfig;
            if (imgSpec.id === 'openclaw') {
                newConfig = dockerSwarm.buildOpenclawConfig(
                    token,
                    instance.telegram_user_id, // Original user ID
                    null, // Model is handled via overrides or defaults
                    overrides, // Use existing overrides
                    apiCreds?.key || null,
                    apiCreds?.provider || null,
                    instance.gateway_token || null
                );
            } else if (imgSpec.buildConfigMap) {
                // Use the spec's buildConfigMap for other image types
                const configFiles = imgSpec.buildConfigMap({
                    telegramBotToken: token,
                    telegramUserId: overrides.telegramUserIds?.[0] || instance.telegram_user_id,
                    apiKey: apiCreds?.key || null,
                    apiKeyProvider: apiCreds?.provider || null,
                    model: overrides.model || null,
                });
                const configFileName = Object.keys(configFiles)[0];
                newConfig = JSON.parse(configFiles[configFileName]);
            }

            // Apply new config if supported
            if (newConfig && imgSpec.configStagingPath) {
                await dockerSwarm.updateInstanceConfig(instance.namespace, newConfig, imgSpec.configStagingPath);
            }

            return {
                success: true,
                message: 'Telegram token updated. Instance is restarting to apply changes.',
                telegramTokenMasked: maskToken(token),
            };
        } catch (error) {
            console.error('Failed to update telegram token:', error.message);
            return reply.status(500).send({ error: 'Failed to update Telegram token' });
        }
    });

    // Approve a Telegram pairing request (runs openclaw pairing approve inside the container)
    app.post('/api/instances/:id/approve-pairing', async (request, reply) => {
        if (!request.userId) {
            return reply.status(401).send({ error: 'Authentication required' });
        }
        const { id } = request.params;
        const { pairingCode } = request.body;

        if (!pairingCode || typeof pairingCode !== 'string') {
            return reply.status(400).send({ error: 'Pairing code is required' });
        }
        const code = pairingCode.trim().toUpperCase();
        if (!/^[A-Z0-9]{6,12}$/.test(code)) {
            return reply.status(400).send({ error: 'Invalid pairing code format (expected 6-12 alphanumeric characters)' });
        }

        const [instance] = await sql`
            SELECT id, namespace, status FROM instances WHERE id = ${id} AND user_id = ${request.userId}
        `;
        if (!instance) {
            return reply.status(404).send({ error: 'Instance not found' });
        }
        if (instance.status !== 'running') {
            return reply.status(400).send({ error: 'Instance must be running to approve pairing' });
        }
        if (!instance.namespace) {
            return reply.status(400).send({ error: 'Instance is not fully provisioned' });
        }

        try {
            await dockerSwarm.approveTelegramPairing(instance.namespace, code);
            return { success: true, message: 'Pairing approved. The user can now chat with the bot.' };
        } catch (err) {
            request.log.error(err, 'Pairing approval failed');
            return reply.status(500).send({ error: err.message });
        }
    });

    // Update API key
    app.patch('/api/instances/:id/api-key', async (request, reply) => {
        if (!request.userId) {
            return reply.status(401).send({ error: 'Authentication required' });
        }
        const { id } = request.params;
        const { provider, apiKey } = request.body;

        const validProviders = Object.keys(API_KEY_ENV_MAP);
        if (!provider || !validProviders.includes(provider)) {
            return reply.status(400).send({ error: `Provider must be one of: ${validProviders.join(', ')}` });
        }

        // Allow clearing the key
        if (apiKey === null || apiKey === '') {
            const [instance] = await sql`
                SELECT id, namespace FROM instances WHERE id = ${id} AND user_id = ${request.userId}
            `;
            if (!instance) return reply.status(404).send({ error: 'Instance not found' });

            await sql`UPDATE instances SET api_credentials = NULL WHERE id = ${id}`;

            // Remove all provider env vars from the service
            if (instance.namespace) {
                const envUpdates = {};
                for (const envKey of Object.values(API_KEY_ENV_MAP)) {
                    envUpdates[envKey] = null;
                }
                await dockerSwarm.updateServiceEnv(instance.namespace, envUpdates);
            }

            return { success: true, message: 'API key cleared. Restart to apply.' };
        }

        if (typeof apiKey !== 'string' || apiKey.trim().length < 10) {
            return reply.status(400).send({ error: 'API key must be at least 10 characters' });
        }

        const [instance] = await sql`
            SELECT id, namespace, status, image_type, gateway_token, telegram_bot_token, telegram_user_id, config_overrides
            FROM instances WHERE id = ${id} AND user_id = ${request.userId}
        `;
        if (!instance) {
            return reply.status(404).send({ error: 'Instance not found' });
        }
        if (instance.status !== 'running') {
            return reply.status(400).send({ error: 'Instance must be running to update API key' });
        }
        if (!instance.namespace) {
            return reply.status(400).send({ error: 'Instance is not fully provisioned' });
        }

        try {
            const key = apiKey.trim();
            const envKey = API_KEY_ENV_MAP[provider];

            // Store as JSON in DB
            await sql`UPDATE instances SET api_credentials = ${JSON.stringify({ provider, key })} WHERE id = ${id}`;

            // Build env updates: set the new key, remove all other provider keys
            const envUpdates = {};
            for (const oldKey of Object.values(API_KEY_ENV_MAP)) {
                envUpdates[oldKey] = oldKey === envKey ? key : null;
            }
            await dockerSwarm.updateServiceEnv(instance.namespace, envUpdates);

            // Regenerate configuration file
            const imgSpec = getImageSpec(instance.image_type || 'openclaw');
            const overrides = instance.config_overrides || {};
            // Note: we use the new credentials
            const apiCreds = { provider, key };

            let newConfig;
            if (imgSpec.id === 'openclaw') {
                newConfig = dockerSwarm.buildOpenclawConfig(
                    instance.telegram_bot_token,
                    instance.telegram_user_id,
                    null, // Model is handled via overrides or defaults
                    overrides,
                    apiCreds.key,
                    apiCreds.provider,
                    instance.gateway_token || null
                );
            } else if (imgSpec.buildConfigMap) {
                // Use the spec's buildConfigMap for other image types
                const configFiles = imgSpec.buildConfigMap({
                    telegramBotToken: instance.telegram_bot_token,
                    telegramUserId: overrides.telegramUserIds?.[0] || instance.telegram_user_id,
                    apiKey: apiCreds.key,
                    apiKeyProvider: apiCreds.provider,
                    model: overrides.model || null,
                });
                const configFileName = Object.keys(configFiles)[0];
                newConfig = JSON.parse(configFiles[configFileName]);
            }

            // Apply new config if supported
            if (newConfig && imgSpec.configStagingPath) {
                await dockerSwarm.updateInstanceConfig(instance.namespace, newConfig, imgSpec.configStagingPath);
            }

            return {
                success: true,
                message: 'API key updated. Instance is restarting to apply changes.',
                apiKeyInfo: { provider, keyMasked: '...' + key.slice(-4) },
            };
        } catch (error) {
            console.error('Failed to update API key:', error.message);
            return reply.status(500).send({ error: 'Failed to update API key' });
        }
    });

    // Restart instance pod
    app.post('/api/instances/:id/restart', async (request, reply) => {
        if (!request.userId) {
            return reply.status(401).send({ error: 'Authentication required' });
        }
        const { id } = request.params;

        const [instance] = await sql`
            SELECT id, namespace, status
            FROM instances WHERE id = ${id} AND user_id = ${request.userId}
        `;
        if (!instance) {
            return reply.status(404).send({ error: 'Instance not found' });
        }
        if (instance.status !== 'running') {
            return reply.status(400).send({ error: 'Instance must be running to restart' });
        }
        if (!instance.namespace) {
            return reply.status(400).send({ error: 'Instance is not fully provisioned' });
        }

        try {
            await dockerSwarm.restartDeployment(instance.namespace);

            return {
                success: true,
                message: 'Instance restart initiated. It may take a minute to come back online.',
            };
        } catch (error) {
            console.error('Failed to restart instance:', error.message);
            return reply.status(500).send({ error: 'Failed to restart instance' });
        }
    });

    // Get live pod status for an instance
    app.get('/api/instances/:id/pod-status', async (request, reply) => {
        if (!request.userId) {
            return reply.status(401).send({ error: 'Authentication required' });
        }
        const { id } = request.params;

        const [instance] = await sql`
            SELECT id, namespace, status FROM instances WHERE id = ${id} AND user_id = ${request.userId}
        `;
        if (!instance) {
            return reply.status(404).send({ error: 'Instance not found' });
        }
        if (!instance.namespace) {
            return { podStatus: instance.status };
        }

        try {
            const podStatus = await dockerSwarm.getPodStatus(instance.namespace);
            return { podStatus };
        } catch (error) {
            return { podStatus: 'unknown' };
        }
    });

    // Update OpenClaw configuration (Telegram users, Model, System Prompt, Plugins)
    app.patch('/api/instances/:id/config', async (request, reply) => {
        if (!request.userId) {
            return reply.status(401).send({ error: 'Authentication required' });
        }
        const { id } = request.params;
        const { telegramUserIds, model, systemPrompt, plugins } = request.body;

        try {
            // Get instance details
            const [instance] = await sql`
                SELECT id, namespace, status, telegram_bot_token, telegram_user_id, api_credentials, config_overrides, image_type, gateway_token
                FROM instances WHERE id = ${id} AND user_id = ${request.userId}
            `;

            if (!instance) {
                return reply.status(404).send({ error: 'Instance not found' });
            }
            if (instance.status !== 'running' || !instance.namespace) {
                return reply.status(400).send({ error: 'Instance must be running to update configuration' });
            }

            const imgSpec = getImageSpec(instance.image_type || 'openclaw');

            // Merge current overrides with new values
            const currentOverrides = instance.config_overrides || {};
            const newOverrides = { ...currentOverrides };

            if (Array.isArray(telegramUserIds)) {
                // Filter out empty strings and ensure strings
                newOverrides.telegramUserIds = telegramUserIds.filter(id => id && String(id).trim() !== '').map(String);
            }

            if (model !== undefined) {
                // Allow clearing model by passing null
                if (model === null) delete newOverrides.model;
                else {
                    // Auto-prefix with provider if missing slash
                    let normalizedModel = model;
                    if (normalizedModel && !normalizedModel.includes('/')) {
                        const apiCredentials = instance.api_credentials ? JSON.parse(instance.api_credentials) : null;
                        if (apiCredentials?.provider) {
                            normalizedModel = `${apiCredentials.provider}/${normalizedModel}`;
                        }
                    }
                    newOverrides.model = normalizedModel;
                }
            }

            if (systemPrompt !== undefined) {
                if (systemPrompt === null) delete newOverrides.systemPrompt;
                else newOverrides.systemPrompt = systemPrompt;
            }

            if (plugins && typeof plugins === 'object') {
                newOverrides.plugins = { ...newOverrides.plugins, ...plugins };
            }

            // Update DB
            await sql`
                UPDATE instances
                SET config_overrides = ${JSON.stringify(newOverrides)}::jsonb
                WHERE id = ${id}
            `;

            // Build new config based on image type
            const botToken = instance.telegram_bot_token;
            const originalTelegramUserId = instance.telegram_user_id;
            const apiCredentials = instance.api_credentials ? JSON.parse(instance.api_credentials) : null;

            let newConfig;
            if (imgSpec.id === 'openclaw') {
                newConfig = dockerSwarm.buildOpenclawConfig(
                    botToken,
                    originalTelegramUserId,
                    null,
                    newOverrides,
                    apiCredentials?.key || null,
                    apiCredentials?.provider || null,
                    instance.gateway_token || null
                );
            } else if (imgSpec.buildConfigMap) {
                // Use the spec's buildConfigMap for other image types
                const configFiles = imgSpec.buildConfigMap({
                    telegramBotToken: botToken,
                    telegramUserId: newOverrides.telegramUserIds?.[0] || originalTelegramUserId,
                    apiKey: apiCredentials?.key || null,
                    apiKeyProvider: apiCredentials?.provider || null,
                    model: newOverrides.model || null,
                });
                const configFileName = Object.keys(configFiles)[0];
                newConfig = JSON.parse(configFiles[configFileName]);
            } else {
                return reply.status(400).send({ error: 'This image type does not support configuration updates' });
            }

            // Try hot-reload first (fast path - no container restart)
            try {
                await dockerSwarm.updateConfigViaExec(instance.namespace, newConfig, imgSpec.configTargetPath);
                return {
                    success: true,
                    message: 'Configuration updated instantly.',
                    config: newOverrides
                };
            } catch (hotReloadErr) {
                console.log(`Hot-reload failed for ${instance.namespace}, falling back to full restart: ${hotReloadErr.message}`);
                // Fall back to full Swarm config update (slow path)
                await dockerSwarm.updateInstanceConfig(instance.namespace, newConfig, imgSpec.configStagingPath);
                return {
                    success: true,
                    message: 'Configuration updated. Instance is restarting.',
                    config: newOverrides
                };
            }
        } catch (error) {
            console.error('Failed to update instance config:', error.message);
            return reply.status(500).send({ error: 'Failed to update configuration' });
        }
    });

    // Get current configuration overrides
    app.get('/api/instances/:id/config', async (request, reply) => {
        if (!request.userId) {
            return reply.status(401).send({ error: 'Authentication required' });
        }
        const { id } = request.params;

        const [instance] = await sql`
            SELECT config_overrides FROM instances WHERE id = ${id} AND user_id = ${request.userId}
        `;

        if (!instance) return reply.status(404).send({ error: 'Instance not found' });

        return {
            config: instance.config_overrides || {}
        };
    });

    // Internal endpoint: return full config JSON for a namespace
    // Called by the wrapper startup script to fetch the latest config from DB
    // No auth required — only accessible on the internal Docker network
    app.get('/api/internal/instance-config/:namespace', async (request, reply) => {
        const { namespace } = request.params;

        const [instance] = await sql`
            SELECT id, telegram_bot_token, telegram_user_id, api_credentials, config_overrides, image_type, gateway_token
            FROM instances WHERE namespace = ${namespace} AND status != 'deleted'
        `;

        if (!instance) {
            console.error(`[internal-config] Instance not found for namespace: ${namespace}`);
            return reply.status(404).send({ error: 'Instance not found' });
        }

        const imgSpec = getImageSpec(instance.image_type || 'openclaw');
        const overrides = instance.config_overrides || {};
        const apiCreds = instance.api_credentials ? JSON.parse(instance.api_credentials) : null;

        let config;
        if (imgSpec.id === 'openclaw') {
            // OpenClaw uses buildOpenclawConfig() directly
            config = dockerSwarm.buildOpenclawConfig(
                instance.telegram_bot_token,
                instance.telegram_user_id,
                null,
                overrides,
                apiCreds?.key || null,
                apiCreds?.provider || null,
                instance.gateway_token || null
            );
            console.log(`[internal-config] Generated OpenClaw config for ${namespace}: Telegram=${!!instance.telegram_bot_token}, API=${apiCreds?.provider || 'none'}`);
        } else if (imgSpec.buildConfigMap) {
            // Other image types use buildConfigMap()
            const configFiles = imgSpec.buildConfigMap({
                telegramBotToken: instance.telegram_bot_token,
                telegramUserId: overrides.telegramUserIds?.[0] || instance.telegram_user_id,
                apiKey: apiCreds?.key || null,
                apiKeyProvider: apiCreds?.provider || null,
                model: overrides.model || null,
            });
            const configFileName = Object.keys(configFiles)[0];
            config = JSON.parse(configFiles[configFileName]);
        } else {
            // Image type doesn't support dynamic config
            return reply.status(400).send({ error: 'Image type does not support config' });
        }

        return config;
    });
}
