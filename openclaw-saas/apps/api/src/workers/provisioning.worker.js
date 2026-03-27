import { Worker } from 'bullmq';
import IORedis from 'ioredis';
import dotenv from 'dotenv';

import { sql } from '../db/index.js';
import { JOB_TYPES } from '../queue/index.js';
import { startBillingWorker } from './billing.worker.js';
import dockerSwarm from '../services/docker-swarm.js';
import { getImageSpec } from '../config/image-registry.js';

dotenv.config();

// Redis connection for worker
const redisConnection = new IORedis({
    host: process.env.REDIS_HOST || 'redis',
    port: parseInt(process.env.REDIS_PORT || '6379'),
    password: process.env.REDIS_PASSWORD || undefined,
    maxRetriesPerRequest: null,
});

console.log('Using Docker Swarm orchestrator');

/**
 * Process provisioning jobs
 */
async function processJob(job) {
    const { type } = job.data;

    console.log(`Processing job ${job.id}: ${type}`);

    switch (type) {
        case JOB_TYPES.CREATE_INSTANCE:
        case 'create': // Legacy support
            return await createInstance(job);

        case JOB_TYPES.DELETE_INSTANCE:
        case 'delete': // Legacy support
            return await deleteInstance(job);

        case JOB_TYPES.FREEZE_INSTANCE:
            return await freezeInstance(job);

        case JOB_TYPES.UNFREEZE_INSTANCE:
            return await unfreezeInstance(job);

        case JOB_TYPES.SUSPEND_INSTANCE:
            return await suspendInstance(job);

        default:
            throw new Error(`Unknown job type: ${type}`);
    }
}

/**
 * Create a new OpenClaw instance
 */
async function createInstance(job) {
    const { instanceId, userId, telegramBotToken, telegramUserId, imageType = 'openclaw', apiKey, apiKeyProvider, model, configOverrides } = job.data;

    console.log(`Creating instance ${instanceId} for user ${userId} (image: ${imageType})`);

    // Update status to provisioning
    await updateInstanceStatus(instanceId, 'provisioning');

    try {
        const result = await dockerSwarm.createUserEnvironment({
            userId,
            instanceId,
            telegramBotToken,
            telegramUserId,
            imageType,
            apiKey,
            apiKeyProvider: apiKeyProvider || 'anthropic',
            model,
            configOverrides,
        });

        // Save gateway_token to DB BEFORE waiting for health, so the container
        // startup script's API call returns the correct token (prevents race condition
        // where the container overwrites the Swarm config with a token-less API response)
        if (result.gatewayToken) {
            await sql`
                UPDATE instances
                SET gateway_token = ${result.gatewayToken}
                WHERE id = ${instanceId}
            `;
        }

        // Wait for service to be healthy (use image-specific startup delay)
        const spec = getImageSpec(imageType);
        // For OpenClaw images, poll the gateway HTTP endpoint (port 18789) instead of
        // doing a blind timed wait. Any HTTP response (even 401) means the app is serving.
        // Other image types (picoclaw) don't expose HTTP, so they use startupDelayMs.
        const healthCheckUrl = spec.id === 'openclaw'
            ? `http://${result.namespace}:18789/`
            : null;
        console.log(`Waiting for service ${result.namespace} to be healthy (startup delay: ${spec.startupDelayMs}ms, healthCheck: ${healthCheckUrl || 'none'})...`);
        await dockerSwarm.waitForServiceHealthy(result.namespace, {
            startupDelayMs: spec.startupDelayMs,
            healthCheckUrl,
            // Set status to 'building' once Docker container is confirmed running and stable
            onContainerRunning: () => updateInstanceStatus(instanceId, 'building'),
        });

        // Update instance with provisioning info; explicitly clear webui_locked since service starts with Traefik labels active
        await sql`
            UPDATE instances
            SET
                status = 'running',
                namespace = ${result.namespace},
                public_url = ${result.publicUrl || null},
                gateway_token = ${result.gatewayToken || null},
                webui_locked = FALSE,
                provisioned_at = NOW(),
                last_billed_at = NOW()
            WHERE id = ${instanceId}
        `;

        console.log(`Instance ${instanceId} created successfully at ${result.publicUrl}`);

        // Create job record for tracking
        await createJobRecord(instanceId, 'create', 'completed');

        return {
            success: true,
            namespace: result.namespace,
            publicUrl: result.publicUrl,
        };

    } catch (error) {
        console.error(`Failed to create instance ${instanceId}:`, error.message);

        // Update status to error
        await updateInstanceStatus(instanceId, 'error');
        await createJobRecord(instanceId, 'create', 'failed', error.message);

        throw error;
    }
}

/**
 * Delete an OpenClaw instance
 */
async function deleteInstance(job) {
    const { instanceId, namespace } = job.data;

    console.log(`Deleting instance ${instanceId} (namespace: ${namespace})`);

    try {
        // Get namespace if not provided
        let ns = namespace;
        if (!ns) {
            const [instance] = await sql`
                SELECT namespace FROM instances WHERE id = ${instanceId}
            `;
            ns = instance?.namespace;
        }

        if (ns) {
            await dockerSwarm.deleteUserEnvironment(ns);
        }

        // Update instance status
        await sql`
            UPDATE instances 
            SET status = 'deleted'
            WHERE id = ${instanceId}
        `;

        console.log(`Instance ${instanceId} deleted successfully`);

        // Create job record
        await createJobRecord(instanceId, 'delete', 'completed');

        return { success: true };

    } catch (error) {
        console.error(`Failed to delete instance ${instanceId}:`, error.message);

        await createJobRecord(instanceId, 'delete', 'failed', error.message);

        throw error;
    }
}

/**
 * Freeze an instance (scale to 0, charge remaining time)
 */
async function freezeInstance(job) {
    const { instanceId } = job.data;

    console.log(`Freezing instance ${instanceId}`);

    try {
        const [instance] = await sql`
            SELECT id, namespace, user_id, last_billed_at, status
            FROM instances WHERE id = ${instanceId}
        `;

        if (!instance || !instance.namespace) {
            throw new Error('Instance or namespace not found');
        }

        await dockerSwarm.scaleDeployment(instance.namespace, 0);

        // Calculate final charge since last_billed_at
        if (instance.last_billed_at) {
            const hoursElapsed = (Date.now() - new Date(instance.last_billed_at).getTime()) / 3600000;
            const charge = Math.max(0, hoursElapsed * 0.02);

            if (charge > 0) {
                const [user] = await sql`
                    UPDATE users SET credits = GREATEST(0, credits - ${charge})
                    WHERE id = ${instance.user_id}
                    RETURNING credits
                `;

                await sql`
                    INSERT INTO credit_transactions (user_id, instance_id, type, amount, balance_after, description)
                    VALUES (${instance.user_id}, ${instanceId}, 'charge', ${-charge}, ${parseFloat(user.credits)}, 'Final charge before freeze')
                `;
            }
        }

        // Update instance status
        await sql`
            UPDATE instances
            SET status = 'frozen', frozen_at = NOW(), last_billed_at = NULL
            WHERE id = ${instanceId}
        `;

        await createJobRecord(instanceId, 'freeze', 'completed');

        console.log(`Instance ${instanceId} frozen successfully`);
        return { success: true };

    } catch (error) {
        console.error(`Failed to freeze instance ${instanceId}:`, error.message);
        await createJobRecord(instanceId, 'freeze', 'failed', error.message);
        throw error;
    }
}

/**
 * Unfreeze an instance (scale back to 1)
 */
async function unfreezeInstance(job) {
    const { instanceId } = job.data;

    console.log(`Unfreezing instance ${instanceId}`);

    try {
        const [instance] = await sql`
            SELECT id, namespace, user_id
            FROM instances WHERE id = ${instanceId}
        `;

        if (!instance || !instance.namespace) {
            throw new Error('Instance or namespace not found');
        }

        // Atomic credit check (prevents concurrent overspending)
        await sql.begin(async (tx) => {
            const [user] = await tx`SELECT credits FROM users WHERE id = ${instance.user_id} FOR UPDATE`;
            if (parseFloat(user.credits) < 0.02) {
                throw new Error('Insufficient credits to unfreeze');
            }
        });

        await dockerSwarm.scaleDeployment(instance.namespace, 1);

        // Update instance status
        await sql`
            UPDATE instances
            SET status = 'running', frozen_at = NULL, last_billed_at = NOW()
            WHERE id = ${instanceId}
        `;

        await createJobRecord(instanceId, 'unfreeze', 'completed');

        console.log(`Instance ${instanceId} unfrozen successfully`);
        return { success: true };

    } catch (error) {
        console.error(`Failed to unfreeze instance ${instanceId}:`, error.message);
        await createJobRecord(instanceId, 'unfreeze', 'failed', error.message);
        throw error;
    }
}

/**
 * Suspend an instance due to insufficient credits (will be auto-deleted after 24h)
 */
async function suspendInstance(job) {
    const { instanceId } = job.data;

    console.log(`Suspending instance ${instanceId} (insufficient credits)`);

    try {
        const [instance] = await sql`
            SELECT id, namespace, user_id, last_billed_at, status
            FROM instances WHERE id = ${instanceId}
        `;

        if (!instance || !instance.namespace) {
            throw new Error('Instance or namespace not found');
        }

        await dockerSwarm.scaleDeployment(instance.namespace, 0);

        // Calculate final charge since last_billed_at
        if (instance.last_billed_at) {
            const hoursElapsed = (Date.now() - new Date(instance.last_billed_at).getTime()) / 3600000;
            const charge = Math.max(0, hoursElapsed * 0.02);

            if (charge > 0) {
                const [user] = await sql`
                    UPDATE users SET credits = GREATEST(0, credits - ${charge})
                    WHERE id = ${instance.user_id}
                    RETURNING credits
                `;

                await sql`
                    INSERT INTO credit_transactions (user_id, instance_id, type, amount, balance_after, description)
                    VALUES (${instance.user_id}, ${instanceId}, 'charge', ${-charge}, ${parseFloat(user.credits)}, 'Final charge before suspension')
                `;
            }
        }

        // Update instance status to "suspended"
        await sql`
            UPDATE instances
            SET status = 'suspended', frozen_at = NOW(), last_billed_at = NULL
            WHERE id = ${instanceId}
        `;

        await createJobRecord(instanceId, 'suspend', 'completed');

        console.log(`Instance ${instanceId} suspended due to insufficient credits`);
        return { success: true };

    } catch (error) {
        console.error(`Failed to suspend instance ${instanceId}:`, error.message);
        await createJobRecord(instanceId, 'suspend', 'failed', error.message);
        throw error;
    }
}

/**
 * Helper: Update instance status
 */
async function updateInstanceStatus(instanceId, status) {
    await sql`
        UPDATE instances SET status = ${status} WHERE id = ${instanceId}
    `;
}

/**
 * Helper: Create job record for tracking
 */
async function createJobRecord(instanceId, type, status, errorMessage = null) {
    await sql`
        INSERT INTO provisioning_jobs (instance_id, type, status, error_message)
        VALUES (${instanceId}, ${type}, ${status}, ${errorMessage})
    `;
}

// Create the worker
const worker = new Worker(
    'provisioning',
    processJob,
    {
        connection: redisConnection,
        // OPTIMIZATION: Increased from 2 to 10 for burst traffic handling
        concurrency: 10, // Process up to 10 jobs at once
        limiter: {
            max: 20,        // Max 20 jobs
            duration: 60000, // Per minute
        },
        lockDuration: 300000, // 5 minutes lock (OpenClaw startup takes 3m+)
    }
);

// Event handlers
worker.on('completed', (job, result) => {
    console.log(`Job ${job.id} completed:`, result);
});

worker.on('failed', (job, error) => {
    console.error(`Job ${job?.id} failed:`, error.message);
});

worker.on('error', (error) => {
    console.error('Worker error:', error);
});

worker.on('ready', () => {
    console.log('Provisioning worker is ready and listening for jobs');
});

// Graceful shutdown
async function shutdown() {
    console.log('Shutting down worker...');
    await worker.close();
    await redisConnection.quit();
    process.exit(0);
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

console.log('Provisioning worker started');

// Start billing worker alongside provisioning worker
startBillingWorker().catch(err => {
    console.error('Failed to start billing worker:', err.message);
});
