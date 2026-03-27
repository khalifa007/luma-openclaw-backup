/**
 * Image Registry — defines all available container image types for user instances.
 */

const IMAGE_REGISTRY = {
    openclaw: {
        id: 'openclaw',
        displayName: 'OpenClaw',
        description: 'Full-featured AI assistant with Telegram bot (Telegram-only mode).',
        image: process.env.OPENCLAW_IMAGE || 'alpine/openclaw:latest',
        command: ['node', 'openclaw.mjs'],
        args: ['gateway', '--allow-unconfigured'],
        requiresTelegramToken: false,
        requiresApiKey: false,
        // Fraction of cluster capacity this image consumes (1.0 = one full openclaw slot)
        clusterWeight: 1.0,
        // Billing rate in USD per hour ($0.02/hr = $14.40/mo)
        costPerHour: 0.02,
        resources: {
            requests: { cpu: '50m', memory: '384Mi' },
            limits: { cpu: '500m', memory: '1536Mi' },
        },
        // Config injection paths
        configStagingPath: '/etc/openclaw-config/openclaw.json',
        configTargetPath: '/root/.openclaw/openclaw.json',
        configTargetDir: '/root/.openclaw',
        // OPTIMIZATION: Rely on HTTP health check instead of blind wait
        startupDelayMs: 0,
    },

    picoclaw: {
        id: 'picoclaw',
        displayName: 'PicoClaw',
        description: 'Ultra-lightweight Telegram-only AI agent (~10MB RAM).',
        image: process.env.PICOCLAW_IMAGE || 'ghcr.io/your-username/picoclaw:latest',
        command: ['/usr/local/bin/picoclaw'],
        args: ['gateway'],
        requiresTelegramToken: true,
        requiresApiKey: true,
        apiKeyLabel: 'AI Provider API Key',
        // 128Mi max ÷ 1536Mi (openclaw max) ≈ 0.083 → rounded to 0.1
        clusterWeight: 0.1,
        // Billing rate in USD per hour ($0.007/hr ≈ $5/mo)
        costPerHour: 0.007,
        resources: {
            requests: { cpu: '25m', memory: '64Mi' },
            limits: { cpu: '100m', memory: '128Mi' },
        },
        // Config injection paths
        configStagingPath: '/etc/picoclaw-config/config.json',
        configTargetPath: '/root/.picoclaw/config.json',
        configTargetDir: '/root/.picoclaw',
        // OPTIMIZATION: Minimal delay, no HTTP endpoint to poll
        startupDelayMs: 2000,
        buildConfigMap({ telegramBotToken, telegramUserId, apiKey, apiKeyProvider, model }) {
            // Map provider names to PicoClaw provider keys
            const providerKeyMap = {
                anthropic: 'anthropic',
                openai: 'openai',
                google: 'gemini',
                openrouter: 'openrouter',
                zai: 'zhipu',
            };

            // Default models for each provider (used when model is not explicitly set)
            const defaultModels = {
                anthropic: 'claude-sonnet-4-5-20250929',
                openai: 'gpt-4.1',
                google: 'gemini-2.5-flash',
                openrouter: 'anthropic/claude-sonnet-4-5-20250929',
                zai: 'glm-4.7',
            };

            // Use explicit model if provided, otherwise use provider's default
            const effectiveModel = model || (apiKeyProvider ? defaultModels[apiKeyProvider] : undefined);

            const config = {
                channels: {
                    telegram: {
                        enabled: true,
                        token: telegramBotToken,  // PicoClaw uses 'token' not 'botToken'
                        allowFrom: telegramUserId ? [telegramUserId] : undefined,  // Only set if provided
                    },
                },
                agents: {
                    defaults: {
                        model: effectiveModel,
                    },
                },
            };

            // PicoClaw expects API keys in 'providers' section, not 'env'
            if (apiKey && apiKeyProvider) {
                const providerKey = providerKeyMap[apiKeyProvider];
                if (providerKey) {
                    config.providers = {
                        [providerKey]: {
                            api_key: apiKey,
                        },
                    };
                }
            }

            return {
                'config.json': JSON.stringify(config, null, 2),
            };
        },
    },
};

/**
 * Look up an image spec by type. Throws if not found.
 */
export function getImageSpec(imageType) {
    const spec = IMAGE_REGISTRY[imageType];
    if (!spec) {
        throw new Error(`Unknown image type: "${imageType}". Available: ${Object.keys(IMAGE_REGISTRY).join(', ')}`);
    }
    return spec;
}

/**
 * Return a UI-friendly list of available image types.
 */
export function listImageTypes() {
    return Object.values(IMAGE_REGISTRY).map(spec => ({
        id: spec.id,
        displayName: spec.displayName,
        description: spec.description,
        requiresTelegramToken: spec.requiresTelegramToken,
        requiresApiKey: spec.requiresApiKey,
        apiKeyLabel: spec.apiKeyLabel || null,
        costPerHour: spec.costPerHour,
    }));
}

export { IMAGE_REGISTRY };
