import Dockerode from 'dockerode';
import crypto from 'crypto';
import { getImageSpec } from '../config/image-registry.js';

/**
 * Docker Swarm Service for tenant provisioning.
 * Manages services, networks, env vars, and Traefik routing labels.
 */
export class DockerSwarmService {
    constructor() {
        this.docker = new Dockerode({ socketPath: '/var/run/docker.sock' });
        this.publicNetwork = 'openclaw_public';
    }

    /**
     * Recursively remove null/undefined values from an object.
     * Prevents OpenClaw's config validator from rejecting fields like `botToken: null`.
     */
    sanitizeConfig(obj) {
        if (Array.isArray(obj)) {
            return obj.filter(v => v !== null && v !== undefined).map(v =>
                typeof v === 'object' ? this.sanitizeConfig(v) : v
            );
        }
        if (obj && typeof obj === 'object') {
            const cleaned = {};
            for (const [key, value] of Object.entries(obj)) {
                if (value === null || value === undefined) continue;
                cleaned[key] = typeof value === 'object' ? this.sanitizeConfig(value) : value;
            }
            return cleaned;
        }
        return obj;
    }

    /**
     * Mask sensitive values in logs
     */
    maskSecret(value, maskLength = 8) {
        if (!value || typeof value !== 'string') return '[empty]';
        if (value.length <= maskLength * 2) return '*'.repeat(value.length);
        return value.slice(0, 4) + '*'.repeat(maskLength) + value.slice(-4);
    }

    /**
     * Create a complete user environment in Docker Swarm
     */
    async createUserEnvironment(params) {
        const { userId, instanceId, telegramBotToken, telegramUserId, imageType = 'openclaw', apiKey, apiKeyProvider, model, configOverrides } = params;
        const spec = getImageSpec(imageType);
        const hash = instanceId.slice(0, 8);
        const serviceName = `tenant-${hash}`;

        // Map provider to environment variable name
        const apiKeyEnvMap = {
            anthropic: 'ANTHROPIC_API_KEY',
            openai: 'OPENAI_API_KEY',
            google: 'GOOGLE_API_KEY',
            openrouter: 'OPENROUTER_API_KEY',
            zai: 'ZAI_API_KEY',
        };
        const apiKeyEnvName = apiKey ? (apiKeyEnvMap[apiKeyProvider] || null) : null;

        console.log(`Creating user environment: ${serviceName} (image: ${spec.displayName}, provider: ${apiKeyProvider || 'none'})`);

        try {
            // 1. Build env vars (sync — do before any awaits)
            const env = this.buildEnvVars(spec, { apiKey, apiKeyEnvName, telegramBotToken, telegramUserId, model });

            // 2. Build config data (sync)
            let configData = null;
            if (spec.id === 'openclaw') {
                // OpenClaw always uses buildOpenclawConfig()
                configData = this.buildOpenclawConfig(telegramBotToken, telegramUserId, model, configOverrides, apiKey, apiKeyProvider);
            } else if (spec.buildConfigMap) {
                // Other image types use buildConfigMap() if available
                const configFiles = spec.buildConfigMap({ telegramBotToken, telegramUserId, apiKey, apiKeyProvider, model });
                const configFileName = Object.keys(configFiles)[0];
                configData = JSON.parse(configFiles[configFileName]);
            }

            // 3. Extract gateway token from config before creating swarm config
            const gatewayToken = configData?.gateway?.auth?.token || null;

            // 4. Create config if needed
            let configInfo = null;
            if (configData) {
                configInfo = await this.createSwarmConfig(serviceName, configData);
                console.log(`Created config: ${configInfo.name}`);
            }

            // 5. Create the tenant service
            await this.createService(serviceName, spec, env, configInfo?.id, configInfo?.name);
            console.log(`Created service: ${serviceName}`);

            return {
                namespace: serviceName,  // Keep same field name for DB compatibility
                gatewayToken,            // Return token so worker can persist it to DB
            };
        } catch (error) {
            console.error(`Failed to create environment for ${serviceName}:`, error.message);
            // Attempt cleanup on failure
            await this.deleteUserEnvironment(serviceName).catch(() => { });
            throw error;
        }
    }

    /**
     * Delete a user environment (service only, no private network)
     */
    async deleteUserEnvironment(serviceName) {
        console.log(`Deleting user environment: ${serviceName}`);

        try {
            // Remove service
            const service = this.docker.getService(serviceName);
            await service.remove().catch(() => { });
            console.log(`Deleted service: ${serviceName}`);

            // Wait for containers to stop
            await new Promise(resolve => setTimeout(resolve, 3000));

            // Clean up Docker Swarm configs associated with this service
            try {
                const configs = await this.docker.listConfigs({
                    filters: { label: [`openclaw.ai/service=${serviceName}`] }
                });
                for (const cfg of configs) {
                    try {
                        const config = this.docker.getConfig(cfg.ID);
                        await config.remove();
                        console.log(`Deleted config: ${cfg.Spec?.Name || cfg.ID}`);
                    } catch (cfgError) {
                        if (cfgError.statusCode !== 404) {
                            console.warn(`Failed to delete config ${cfg.ID}: ${cfgError.message}`);
                        }
                    }
                }
            } catch (listError) {
                console.warn(`Failed to list configs for ${serviceName}: ${listError.message}`);
            }

            return true;
        } catch (error) {
            if (error.statusCode === 404) {
                console.log(`Service ${serviceName} not found, already deleted`);
                return true;
            }
            throw error;
        }
    }

    /**
     * Get container/service status
     */
    async getPodStatus(serviceName) {
        try {
            const service = this.docker.getService(serviceName);
            const info = await service.inspect();

            // Get tasks (containers) for this service
            const tasks = await this.docker.listTasks({
                filters: { service: [serviceName] }
            });

            if (tasks.length === 0) return 'pending';

            const latestTask = tasks.sort((a, b) =>
                new Date(b.CreatedAt) - new Date(a.CreatedAt)
            )[0];

            const state = latestTask.Status?.State?.toLowerCase() || 'unknown';

            switch (state) {
                case 'running': return 'running';
                case 'starting': return 'starting';
                case 'pending': return 'pending';
                case 'complete': return 'stopped';
                case 'failed': return 'failed';
                case 'rejected': return 'failed';
                default: return state;
            }
        } catch (error) {
            if (error.statusCode === 404) return 'not_found';
            throw error;
        }
    }

    /**
     * Check if service exists
     */
    async namespaceExists(serviceName) {
        try {
            const service = this.docker.getService(serviceName);
            await service.inspect();
            return true;
        } catch (error) {
            if (error.statusCode === 404) return false;
            throw error;
        }
    }

    /**
     * Scale a service to the given number of replicas
     */
    async scaleDeployment(serviceName, replicas) {
        const service = this.docker.getService(serviceName);
        const info = await service.inspect();

        await service.update({
            ...info.Spec,
            version: info.Version.Index,
            Mode: {
                Replicated: { Replicas: replicas }
            }
        });
        console.log(`Scaled ${serviceName} to ${replicas} replicas`);
    }

    // ============================================
    // Private helper methods
    // ============================================


    /**
     * Create a Docker Swarm config for OpenClaw configuration
     */
    async createSwarmConfig(serviceName, configData) {
        const configName = `${serviceName}-config-${Date.now()}`;
        const configContent = JSON.stringify(this.sanitizeConfig(configData), null, 2);

        try {
            const config = await this.docker.createConfig({
                Name: configName,
                Data: Buffer.from(configContent).toString('base64'),
                Labels: {
                    'openclaw.ai/managed': 'true',
                    'openclaw.ai/type': 'tenant-config',
                    'openclaw.ai/service': serviceName,
                },
            });
            return { id: config.id, name: configName };
        } catch (error) {
            console.error(`Failed to create config ${configName}:`, error.message);
            throw error;
        }
    }

    buildEnvVars(spec, { gatewayToken, apiKey, apiKeyEnvName, telegramBotToken, telegramUserId, model }) {
        const env = [
            'HOME=/root',
            'TERM=xterm-256color',
        ];

        // OpenClaw-specific Node.js env vars
        if (spec.id === 'openclaw') {
            env.push('NODE_ENV=production');
            env.push('NODE_OPTIONS=--max-old-space-size=768');
            env.push('PATH=/openclaw-bin:/root/.bun/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin');
        }

        if (gatewayToken) {
            env.push(`OPENCLAW_GATEWAY_TOKEN=${gatewayToken}`);
        }

        if (telegramBotToken) {
            env.push(`TELEGRAM_BOT_TOKEN=${telegramBotToken}`);
        }

        if (apiKey && apiKeyEnvName) {
            env.push(`${apiKeyEnvName}=${apiKey}`);
        }

        return env;
    }



    buildOpenclawConfig(telegramBotToken, telegramUserId, model, overrides = {}, apiKey = null, apiKeyProvider = null, existingGatewayToken = null) {
        // Default models per provider (used when no model is explicitly set)
        const providerDefaultModels = {
            anthropic: 'anthropic/claude-sonnet-4-5',
            openai: 'openai/gpt-4o',
            google: 'google/gemini-2.0-flash-exp',
            openrouter: 'openrouter/anthropic/claude-sonnet-4-5',
            zai: 'zai/glm-4.7',
        };

        let effectiveModel = overrides.model || model || null;

        // Auto-prefix with provider if model doesn't contain a slash
        if (effectiveModel && !effectiveModel.includes('/') && apiKeyProvider) {
            effectiveModel = `${apiKeyProvider}/${effectiveModel}`;
        }

        // Fallback: if no model specified but provider is set, use provider's default
        if (!effectiveModel && apiKeyProvider) {
            effectiveModel = providerDefaultModels[apiKeyProvider] || providerDefaultModels.anthropic;
        }

        // Build complete OpenClaw config based on working example
        const config = {
            agents: {
                defaults: {
                    model: effectiveModel ? { primary: effectiveModel } : { primary: providerDefaultModels.anthropic },
                    workspace: '/root/workspace',
                    maxConcurrent: 4,
                    subagents: {
                        maxConcurrent: 8
                    },
                    ...(overrides.systemPrompt ? { systemPrompt: overrides.systemPrompt } : {}),
                },
                list: [
                    {
                        id: 'main',
                        default: true
                    }
                ]
            },
            messages: {
                ackReactionScope: 'group-mentions'
            },
            commands: {
                native: 'auto',
                nativeSkills: 'auto',
            },
            plugins: {
                entries: {
                    ...(overrides.plugins || {}),
                },
            },
            channels: {},
            models: {
                mode: 'merge',
                providers: {},
            },
            gateway: {
                port: 18789,
                mode: 'local',
                bind: 'loopback',
                auth: {
                    mode: 'token',
                    token: existingGatewayToken || crypto.randomBytes(24).toString('hex')
                }
            },
        };

        // Configure Telegram channel
        if (typeof telegramBotToken === 'string' && telegramBotToken.trim().length > 0 && telegramBotToken !== 'null') {
            // Use pairing mode when user IDs are specified, open mode otherwise
            const hasUserIds = (overrides.telegramUserIds && overrides.telegramUserIds.length > 0) || telegramUserId;
            
            config.channels.telegram = {
                enabled: true,
                botToken: telegramBotToken,
                dmPolicy: hasUserIds ? 'pairing' : 'open',
                groupPolicy: 'allowlist',
                streamMode: 'partial',
            };

            // Only add allowFrom if we have specific user IDs (for pairing mode)
            if (overrides.telegramUserIds && overrides.telegramUserIds.length > 0) {
                config.channels.telegram.allowFrom = overrides.telegramUserIds.map(String);
            } else if (telegramUserId) {
                config.channels.telegram.allowFrom = [String(telegramUserId)];
            }

            config.plugins.entries.telegram = { enabled: true };
        }

        // Configure API provider with auth
        if (typeof apiKey === 'string' && apiKey.length > 0 && apiKey !== 'null' && apiKeyProvider) {
            const providerKeyMap = {
                anthropic: 'anthropic',
                openai: 'openai',
                google: 'google',
                openrouter: 'openrouter',
                zai: 'zai',
            };
            
            // API type mapping for OpenAI-compatible providers
            const providerApiType = {
                openrouter: 'openai-completions',
                zai: 'openai-completions',
            };
            
            const providerDefaults = {
                anthropic: {
                    baseUrl: 'https://api.anthropic.com/v1',
                },
                openai: {
                    baseUrl: 'https://api.openai.com/v1',
                },
                google: {
                    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
                },
                openrouter: {
                    baseUrl: 'https://openrouter.ai/api/v1',
                },
                zai: {
                    baseUrl: 'https://api.zai.ai/v1',
                },
            };
            
            const providerKey = providerKeyMap[apiKeyProvider];
            if (providerKey) {
                const apiType = providerApiType[apiKeyProvider];
                config.models.providers[providerKey] = {
                    apiKey: apiKey,
                    models: [],
                    ...(apiType ? { api: apiType } : {}),
                    ...providerDefaults[apiKeyProvider],
                };

                // Add auth profile for the provider
                if (!config.auth) {
                    config.auth = { profiles: {} };
                }
                config.auth.profiles = config.auth.profiles || {};
                config.auth.profiles[`${providerKey}:default`] = {
                    provider: providerKey,
                    mode: providerKey === 'anthropic' ? 'token' : 'api_key'
                };
            }
        }

        console.log(`[buildOpenclawConfig] Generated config for Telegram: ${!!config.channels.telegram}, API Provider: ${apiKeyProvider || 'none'}, Model: ${effectiveModel || 'default'}`);

        return this.sanitizeConfig(config);
    }

    async createService(serviceName, spec, env, configId = null, configName = null) {
        const labels = {
            'openclaw.ai/managed': 'true',
            'openclaw.ai/type': 'tenant',
            'openclaw.ai/service': serviceName,
        };

        const containerSpec = {
            Image: spec.image,
            Env: env,
            User: 'root',
            Args: spec.args,
            Command: spec.command,
            Labels: labels,
        };

        // Mount config file and use startup script if provided
        if (configId && spec.configStagingPath && spec.configTargetPath) {
            // Mount config to a staging location (read-only)
            containerSpec.Configs = [{
                File: {
                    Name: spec.configStagingPath,
                    UID: '0',  // root
                    GID: '0',
                    Mode: 0o444,
                },
                ConfigID: configId,
                ConfigName: configName || `${serviceName}-config`,
            }];

            // Override command with wrapper script that supports SIGUSR1 hot-reload
            const originalCommand = spec.command ? spec.command.join(' ') : 'node dist/index.js';
            const originalArgs = spec.args ? spec.args.join(' ') : '';

            // Build env prefix for the child process
            const envPrefix = spec.id === 'openclaw' ? `OPENCLAW_CONFIG_PATH=${spec.configTargetPath} ` : '';

            // Wrapper script: PID 1 = shell, node = child process
            // Supports SIGUSR1 to restart child (hot-reload) and SIGTERM for graceful shutdown
            const startupScript = [
                // 0. Symlink openclaw CLI into PATH (image defines bin but doesn't npm-link it)
                'ln -sf /app/openclaw.mjs /usr/local/bin/openclaw',
                // 1. Copy config from Swarm mount to writable location
                `mkdir -p ${spec.configTargetDir}`,
                `chmod 700 ${spec.configTargetDir}`,
                `cp ${spec.configStagingPath} ${spec.configTargetPath}`,
                `chmod 600 ${spec.configTargetPath}`,
                // 2. Try to fetch latest config from internal API (handles stale Swarm configs after hot-reload)
                `wget -q -T 5 -O /tmp/_api_cfg.json "http://openclaw_api:3000/api/internal/instance-config/${serviceName}" 2>/dev/null && cp /tmp/_api_cfg.json ${spec.configTargetPath} && rm -f /tmp/_api_cfg.json || true`,
                // 2.5 Patch gateway code to fix missing scope bug with dangerouslyDisableDeviceAuth
                'echo "Patching gateway code..."',
                `node -e "const fs = require('fs'); const path = require('path'); const dist = '/app/dist'; try { const files = fs.readdirSync(dist).filter(f => f.startsWith('gateway-cli-') && f.endsWith('.js')); for (const f of files) { const p = path.join(dist, f); const c = fs.readFileSync(p, 'utf8'); if (c.includes('dangerouslyDisableDeviceAuth')) { const fixed = c.replace('if (scopes.length > 0) {', 'if (scopes.length > 0 && !disableControlUiDeviceAuth) {'); if (fixed !== c) { fs.writeFileSync(p, fixed); console.log('Patched ' + f); } } } } catch (e) { console.error('Patch failed:', e); }"`,
                // 3. Ensure directories exist and match user structure
                'mkdir -p /root/.openclaw/agents/main/sessions',
                'mkdir -p /root/.openclaw/credentials',
                'mkdir -p /root/.openclaw/telegram',
                'mkdir -p /root/.openclaw/cron',
                'mkdir -p /root/.openclaw/canvas',
                'mkdir -p /root/.openclaw/devices',
                'mkdir -p /root/.openclaw/identity',
                'mkdir -p /root/workspace/wireguard-vpn',
                'touch /root/workspace/AGENTS.md /root/workspace/SOUL.md /root/workspace/TOOLS.md /root/workspace/USER.md /root/workspace/HEARTBEAT.md /root/workspace/IDENTITY.md',
                // 4. Wrapper loop with signal handling
                'PID=0; RELOAD=0',
                'trap \'kill $PID 2>/dev/null; wait $PID 2>/dev/null; exit 0\' TERM INT',
                'trap \'RELOAD=1; kill $PID 2>/dev/null\' USR1',
                'while true; do',
                '  RELOAD=0',
                `  ${envPrefix}${originalCommand} ${originalArgs} &`,
                '  PID=$!',
                '  wait $PID; CHILD_EXIT=$?',
                '  if [ $RELOAD -eq 1 ]; then sleep 1; continue; fi',
                '  exit $CHILD_EXIT',
                'done',
            ].join('\n');

            containerSpec.Command = ['/bin/sh', '-c'];
            containerSpec.Args = [startupScript];

            // Add Healthcheck to prevent 502 errors during startup
            // OpenClaw gateway (6GB+ image) can take 2-3 minutes to initialize,
            // so allow a generous start period to avoid premature unhealthy kills.
            containerSpec.Healthcheck = {
                Test: ["CMD-SHELL", "wget --spider -q http://localhost:18789/ || exit 1"],
                Interval: 15000000000,  // 15s
                Timeout: 5000000000,    // 5s
                Retries: 5,
                StartPeriod: 180000000000, // 180s (3 minutes)
            };
        }

        const serviceConfig = {
            Name: serviceName,
            Labels: labels,
            TaskTemplate: {
                ContainerSpec: containerSpec,
                Resources: {
                    Limits: {
                        MemoryBytes: this.parseMemory(spec.resources?.limits?.memory || '1536Mi'),
                        NanoCPUs: this.parseCPU(spec.resources?.limits?.cpu || '1000m'),
                    },
                    Reservations: {
                        MemoryBytes: this.parseMemory(spec.resources?.requests?.memory || '384Mi'),
                        NanoCPUs: this.parseCPU(spec.resources?.requests?.cpu || '50m'),
                    },
                },
                RestartPolicy: {
                    Condition: 'on-failure',
                    MaxAttempts: 3,
                    Delay: 5000000000,  // 5 seconds in nanoseconds
                },
                Networks: [
                    { Target: this.publicNetwork },
                ],
                Placement: {
                    Constraints: ['node.hostname==your-manager-hostname'],
                },
            },
            Mode: {
                Replicated: { Replicas: 1 },
            },
            EndpointSpec: {
                Mode: 'vip',
            },
        };

        try {
            await this.docker.createService(serviceConfig);
        } catch (error) {
            if (error.statusCode === 409) {
                console.log(`Service ${serviceName} already exists, updating with new config...`);
                // Update the existing service with new env vars, config, and labels
                const service = this.docker.getService(serviceName);
                const info = await service.inspect();
                await service.update({
                    ...serviceConfig,
                    version: info.Version.Index,
                    TaskTemplate: {
                        ...serviceConfig.TaskTemplate,
                        ForceUpdate: (info.Spec.TaskTemplate.ForceUpdate || 0) + 1,
                    },
                });
                console.log(`Updated existing service ${serviceName}`);
                return;
            }
            throw error;
        }
    }

    /**
     * Parse K8s memory format (e.g., "512Mi") to bytes
     */
    parseMemory(memStr) {
        const match = memStr.match(/^(\d+)(Mi|Gi|Ki)?$/);
        if (!match) return 512 * 1024 * 1024; // Default 512Mi

        const value = parseInt(match[1]);
        const unit = match[2] || 'Mi';

        switch (unit) {
            case 'Ki': return value * 1024;
            case 'Mi': return value * 1024 * 1024;
            case 'Gi': return value * 1024 * 1024 * 1024;
            default: return value;
        }
    }

    /**
     * Parse K8s CPU format (e.g., "500m") to nanoCPUs
     */
    parseCPU(cpuStr) {
        const match = cpuStr.match(/^(\d+)(m)?$/);
        if (!match) return 500000000; // Default 0.5 CPU

        const value = parseInt(match[1]);
        const isMillicores = match[2] === 'm';

        // Docker uses nanoCPUs (1 CPU = 1e9 nanoCPUs)
        return isMillicores
            ? value * 1000000  // millicores to nanoCPUs
            : value * 1000000000;  // cores to nanoCPUs
    }

    /**
     * Update environment variables on a running service.
     * Pass { KEY: 'value' } to set, { KEY: null } to remove.
     */
    async updateServiceEnv(serviceName, envUpdates) {
        const service = this.docker.getService(serviceName);
        const info = await service.inspect();

        const existingEnv = info.Spec.TaskTemplate.ContainerSpec.Env || [];

        // Build a map of existing env vars
        const envMap = new Map();
        for (const entry of existingEnv) {
            const eqIdx = entry.indexOf('=');
            if (eqIdx !== -1) {
                envMap.set(entry.slice(0, eqIdx), entry.slice(eqIdx + 1));
            }
        }

        // Apply updates
        for (const [key, value] of Object.entries(envUpdates)) {
            if (value === null || value === undefined) {
                envMap.delete(key);
            } else {
                envMap.set(key, value);
            }
        }

        const newEnv = Array.from(envMap.entries()).map(([k, v]) => `${k}=${v}`);

        await service.update({
            ...info.Spec,
            version: info.Version.Index,
            TaskTemplate: {
                ...info.Spec.TaskTemplate,
                ContainerSpec: {
                    ...info.Spec.TaskTemplate.ContainerSpec,
                    Env: newEnv,
                },
                ForceUpdate: (info.Spec.TaskTemplate.ForceUpdate || 0) + 1,
            },
        });
        console.log(`Updated env vars for ${serviceName}: ${Object.keys(envUpdates).join(', ')}`);
    }


    /**
     * Restart a service
     */
    async restartDeployment(serviceName) {
        const service = this.docker.getService(serviceName);
        const info = await service.inspect();

        // Force update to trigger restart
        await service.update({
            ...info.Spec,
            version: info.Version.Index,
            TaskTemplate: {
                ...info.Spec.TaskTemplate,
                ForceUpdate: (info.Spec.TaskTemplate.ForceUpdate || 0) + 1,
            },
        });
        console.log(`Restarted service ${serviceName}`);
    }

    /**
     * Get the container ID of the running task for a service.
     * Returns null if no running container is found.
     */
    async getServiceContainerId(serviceName) {
        const tasks = await this.docker.listTasks({
            filters: JSON.stringify({ service: [serviceName], 'desired-state': ['running'] })
        });

        const runningTask = tasks.find(t => t.Status?.State === 'running');
        if (!runningTask) return null;

        return runningTask.Status?.ContainerStatus?.ContainerID || null;
    }


    /**
     * Approve a Telegram pairing request inside the running container.
     * Runs: node /app/openclaw.mjs pairing approve telegram <CODE>
     *
     * For containers on the local node: uses Docker exec directly.
     * For containers on a remote Swarm node: spins up a temporary docker:cli
     * service on that node (with Docker socket mounted) to exec the command.
     */
    async approveTelegramPairing(namespace, pairingCode) {
        // Find the running task and its node
        const tasks = await this.docker.listTasks({
            filters: JSON.stringify({ service: [namespace], 'desired-state': ['running'] })
        });
        const runningTask = tasks.find(t => t.Status?.State === 'running');
        if (!runningTask) throw new Error('No running container found for this instance');

        const containerId = runningTask.Status?.ContainerStatus?.ContainerID;
        if (!containerId) throw new Error('Could not determine container ID');

        // Determine if the container is on the local (manager) node
        const nodeId = runningTask.NodeID;
        const node = this.docker.getNode(nodeId);
        const nodeInfo = await node.inspect();
        const isLocal = nodeInfo.Spec?.Role === 'manager';

        if (isLocal) {
            // Fast path: direct Docker exec (container is on this node)
            const container = this.docker.getContainer(containerId);
            const exec = await container.exec({
                Cmd: ['node', '/app/openclaw.mjs', 'pairing', 'approve', 'telegram', pairingCode],
                AttachStdout: true,
                AttachStderr: true,
            });
            const stream = await exec.start({});
            stream.resume();
            await new Promise((resolve) => {
                stream.on('end', resolve);
                stream.on('error', resolve);
                setTimeout(resolve, 15000);
            });
            const result = await exec.inspect();
            if (result.ExitCode !== 0) {
                throw new Error(`Pairing approval failed (exit ${result.ExitCode})`);
            }
        } else {
            // Remote path: create a one-shot service on the target node that has
            // the Docker socket mounted, so it can exec into the tenant container.
            const tempServiceName = `pairing-exec-${Date.now()}`;
            const serviceConfig = {
                Name: tempServiceName,
                TaskTemplate: {
                    ContainerSpec: {
                        Image: 'docker:cli',
                        Args: ['docker', 'exec', containerId,
                            'node', '/app/openclaw.mjs', 'pairing', 'approve', 'telegram', pairingCode],
                        Mounts: [{
                            Type: 'bind',
                            Source: '/var/run/docker.sock',
                            Target: '/var/run/docker.sock',
                        }],
                    },
                    Placement: {
                        Constraints: [`node.id == ${nodeId}`],
                    },
                    RestartPolicy: {
                        Condition: 'none',
                    },
                },
                Mode: { Replicated: { Replicas: 1 } },
            };

            const svc = await this.docker.createService(serviceConfig);
            const svcId = svc.id;

            // Wait for the task to complete (up to 30s)
            let exitCode = null;
            const deadline = Date.now() + 30000;
            while (Date.now() < deadline) {
                await new Promise(r => setTimeout(r, 1000));
                const execTasks = await this.docker.listTasks({
                    filters: JSON.stringify({ service: [tempServiceName] })
                });
                const t = execTasks[0];
                if (!t) continue;
                if (t.Status?.State === 'complete') { exitCode = 0; break; }
                if (t.Status?.State === 'failed' || t.Status?.State === 'rejected') {
                    exitCode = 1; break;
                }
            }

            // Always clean up the temp service
            try { await this.docker.getService(tempServiceName).remove(); } catch { }

            if (exitCode !== 0) {
                throw new Error('Pairing approval failed on remote node');
            }
        }

        console.log(`Approved telegram pairing for ${namespace}`);
    }

    /**
     * Execute a command in a container and wait for completion.
     * Throws if the command exits with a non-zero code.
     */
    async execInContainer(container, cmd) {
        const exec = await container.exec({
            Cmd: cmd,
            AttachStdout: true,
            AttachStderr: true,
        });
        const stream = await exec.start({});
        // Consume output so the stream ends (prevents hanging on backpressure)
        stream.resume();
        await new Promise((resolve, reject) => {
            stream.on('end', resolve);
            stream.on('error', reject);
            // Safety timeout — don't hang forever
            setTimeout(() => resolve(), 10000);
        });
        const result = await exec.inspect();
        if (result.ExitCode !== 0) {
            throw new Error(`Command failed (exit ${result.ExitCode}): ${cmd.join(' ')}`);
        }
    }

    /**
     * Hot-reload config into a running container via docker exec.
     * 1. Writes the new config JSON to the target path inside the container
     * 2. Sends SIGUSR1 to PID 1 (wrapper script) to restart the child process
     * Throws if the container doesn't support hot-reload (no wrapper script).
     */
    async updateConfigViaExec(serviceName, configData, configTargetPath) {
        const containerId = await this.getServiceContainerId(serviceName);
        if (!containerId) {
            throw new Error(`No running container found for ${serviceName}`);
        }

        const container = this.docker.getContainer(containerId);
        const configJson = JSON.stringify(this.sanitizeConfig(configData), null, 2);
        const configBase64 = Buffer.from(configJson).toString('base64');

        // Write config file via base64 decode (avoids shell escaping issues)
        const writeExec = await container.exec({
            Cmd: ['/bin/sh', '-c', `echo '${configBase64}' | base64 -d > ${configTargetPath}`],
            AttachStdout: true,
            AttachStderr: true,
        });
        const writeStream = await writeExec.start({});
        await new Promise((resolve, reject) => {
            writeStream.on('end', resolve);
            writeStream.on('error', reject);
        });
        const writeInspect = await writeExec.inspect();
        if (writeInspect.ExitCode !== 0) {
            throw new Error(`Failed to write config to container (exit code ${writeInspect.ExitCode})`);
        }

        // Send SIGUSR1 to PID 1 (wrapper script) to trigger child restart
        const signalExec = await container.exec({
            Cmd: ['kill', '-USR1', '1'],
            AttachStdout: true,
            AttachStderr: true,
        });
        const signalStream = await signalExec.start({});
        await new Promise((resolve, reject) => {
            signalStream.on('end', resolve);
            signalStream.on('error', reject);
        });
        const signalInspect = await signalExec.inspect();
        if (signalInspect.ExitCode !== 0) {
            throw new Error(`Failed to send SIGUSR1 to PID 1 (exit code ${signalInspect.ExitCode}). Container may not support hot-reload.`);
        }

        console.log(`Hot-reloaded config for ${serviceName} via docker exec`);
    }

    /**
     * Update instance configuration (openclaw.json)
     * This creates a new config version and updates the service to use it.
     */
    async updateInstanceConfig(serviceName, configData, configStagingPath = '/etc/openclaw-config/openclaw.json') {
        // 1. Create new swarm config
        // We use a timestamp or random suffix to avoid name collision and ensure update
        const configName = `${serviceName}-config-${Date.now()}`;
        const configContent = JSON.stringify(configData, null, 2);

        let configId;
        try {
            const config = await this.docker.createConfig({
                Name: configName,
                Data: Buffer.from(configContent).toString('base64'),
                Labels: {
                    'openclaw.ai/managed': 'true',
                    'openclaw.ai/type': 'tenant-config',
                    'openclaw.ai/service': serviceName,
                },
            });
            configId = config.id;
        } catch (error) {
            throw new Error(`Failed to create new config: ${error.message}`);
        }

        // 2. Update service to use new config
        const service = this.docker.getService(serviceName);
        const info = await service.inspect();

        const containerSpec = info.Spec.TaskTemplate.ContainerSpec;

        // Remove old config mount
        const configs = (containerSpec.Configs || []).filter(c =>
            c.File && c.File.Name !== configStagingPath
        );

        // Add new config mount
        configs.push({
            File: {
                Name: configStagingPath,
                UID: '1000',
                GID: '1000',
                Mode: 0o444,
            },
            ConfigID: configId,
            ConfigName: configName,
        });

        await service.update({
            ...info.Spec,
            version: info.Version.Index,
            TaskTemplate: {
                ...info.Spec.TaskTemplate,
                ContainerSpec: {
                    ...containerSpec,
                    Configs: configs,
                },
                ForceUpdate: (info.Spec.TaskTemplate.ForceUpdate || 0) + 1,
            },
        });

        console.log(`Updated config for ${serviceName} to ${configName}`);

        // 3. Cleanup old configs (optional, but good practice)
        // We can list configs for this service and remove ones that are not the current one
        // skipping for now to keep it simple, or we can use a separate cleanup job
    }

    /**
     * Poll an HTTP URL until it responds with any HTTP status code (even 401/403),
     * which means the application is up and serving. Falls back to a timed wait
     * if the URL is unreachable for the full timeout period.
     */
    async waitForHttpReady(url, timeoutMs = 60000, intervalMs = 500, onProgress = null) {
        const startTime = Date.now();
        let attempts = 0;
        while (Date.now() - startTime < timeoutMs) {
            attempts++;
            if (onProgress) onProgress(Math.floor((Date.now() - startTime) / timeoutMs * 100));
            try {
                // AbortSignal.timeout requires Node 17.3+; fall back gracefully
                const signal = typeof AbortSignal.timeout === 'function'
                    ? AbortSignal.timeout(2000)
                    : undefined;
                const res = await fetch(url, { signal });
                // Any HTTP response means the server is listening
                console.log(`HTTP ready check for ${url}: HTTP ${res.status} after ${attempts} attempts (${Math.round((Date.now() - startTime) / 1000)}s)`);
                return true;
            } catch {
                // ECONNREFUSED / timeout — app not up yet
            }
            // OPTIMIZATION: Poll every 500ms instead of 2000ms
            await new Promise(resolve => setTimeout(resolve, intervalMs));
        }
        console.warn(`HTTP ready check timed out for ${url} after ${timeoutMs / 1000}s — marking as ready anyway`);
        return false;
    }

    /**
     * Wait for service to be healthy (running state with stabilization + crash detection)
     */
    async waitForServiceHealthy(serviceName, { timeoutMs = 210000, startupDelayMs = 60000, stabilizationMs = 1000, healthCheckUrl = null, onContainerRunning = null, onProgress = null } = {}) {
        const startTime = Date.now();

        // Wait for Docker task to reach running state
        while (Date.now() - startTime < timeoutMs) {
            try {
                const allTasks = await this.docker.listTasks({
                    filters: JSON.stringify({ service: [serviceName] })
                });

                // Check for crash loops — if multiple tasks have failed, bail early
                const failedTasks = allTasks.filter(t => t.Status.State === 'failed' || t.Status.State === 'rejected');
                if (failedTasks.length >= 3) {
                    const lastErr = failedTasks[0]?.Status?.Err || 'unknown error';
                    throw new Error(`Service ${serviceName} is crash-looping (${failedTasks.length} failed tasks). Last error: ${lastErr}`);
                }

                const runningTask = allTasks.find(t => t.Status.State === 'running');
                if (runningTask) {
                    // Stabilization: wait briefly then verify the task is STILL running
                    console.log(`Docker task for ${serviceName} is running, verifying stability (${stabilizationMs / 1000}s)...`);
                    await new Promise(resolve => setTimeout(resolve, stabilizationMs));

                    // Re-check: is the same task still running?
                    const recheckTasks = await this.docker.listTasks({
                        filters: JSON.stringify({ service: [serviceName] })
                    });
                    const stillRunning = recheckTasks.find(t => t.ID === runningTask.ID && t.Status.State === 'running');

                    if (!stillRunning) {
                        // Task crashed during stabilization — check if it failed
                        const crashed = recheckTasks.find(t => t.ID === runningTask.ID);
                        const errMsg = crashed?.Status?.Err || 'task exited during stabilization';
                        console.warn(`Service ${serviceName} task crashed after ${stabilizationMs / 1000}s: ${errMsg}`);
                        // Continue the loop — Swarm may restart it
                        await new Promise(resolve => setTimeout(resolve, 3000));
                        continue;
                    }

                    // Container is running and stable — notify caller before startup wait
                    if (onContainerRunning) {
                        await onContainerRunning();
                    }

                    // Use HTTP health check polling if a URL is provided,
                    // otherwise fall back to minimal timed wait.
                    if (healthCheckUrl) {
                        const remainingMs = timeoutMs - (Date.now() - startTime);
                        console.log(`Docker task for ${serviceName} stable, polling ${healthCheckUrl} for readiness (max ${Math.round(remainingMs / 1000)}s...`);
                        if (onProgress) onProgress(Math.floor((Date.now() - startTime) / timeoutMs * 100));
                        // OPTIMIZATION: Trust HTTP polling, don't enforce artificial floor
                        await this.waitForHttpReady(healthCheckUrl, remainingMs, onProgress);
                    } else {
                        // OPTIMIZATION: For non-HTTP services, use minimal delay (startupDelayMs is now 0-2s)
                        const delay = startupDelayMs || 2000;
                        console.log(`Docker task for ${serviceName} stable, waiting ${delay / 1000}s for application startup...`);
                        await new Promise(resolve => setTimeout(resolve, delay));
                    }

                    // Final verification after startup
                    const finalTasks = await this.docker.listTasks({
                        filters: JSON.stringify({ service: [serviceName] })
                    });
                    const finalRunning = finalTasks.find(t => t.Status.State === 'running');
                    if (finalRunning) {
                        console.log(`Service ${serviceName} startup complete and verified`);
                        return true;
                    }

                    const finalFailed = finalTasks.filter(t => t.Status.State === 'failed' || t.Status.State === 'rejected');
                    if (finalFailed.length >= 3) {
                        const lastErr = finalFailed[0]?.Status?.Err || 'unknown error';
                        throw new Error(`Service ${serviceName} crashed during startup (${finalFailed.length} failures). Last error: ${lastErr}`);
                    }
                    console.warn(`Service ${serviceName} no longer running after startup, retrying...`);
                }
            } catch (error) {
                if (error.message.includes('crash-looping') || error.message.includes('crashed during startup')) {
                    throw error;
                }
                console.warn(`Error checking service health for ${serviceName}: ${error.message}`);
            }

            // OPTIMIZATION: Poll every 500ms instead of 3000ms for faster convergence
            await new Promise(resolve => setTimeout(resolve, 500));
        }

        throw new Error(`Service ${serviceName} failed to become healthy within ${timeoutMs}ms`);
    }
}

// Export singleton instance
export default new DockerSwarmService();
