import sql from '../db/index.js';
import { getInstance, checkContainerReady, waitForReady } from '../services/container.js';
import { getDockerClient } from '../services/nodes.js';

function resolveHost(instance) {
    return instance.container_ip || instance.container_name;
}

async function invokeGatewayTool(instance, tool, args = {}) {
    const host = resolveHost(instance);
    const res = await fetch(`http://${host}:18789/tools/invoke`, {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${instance.gateway_token}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({ tool, action: 'json', args }),
        signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
        let body;
        try { body = await res.text(); } catch { body = ''; }
        throw new Error(`Gateway returned ${res.status}: ${body.slice(0, 200)}`);
    }
    return res.json();
}

async function requireInstance(userId, reply) {
    const instance = await getInstance(userId);
    if (!instance || instance.status !== 'running') {
        reply.status(503).send({ ok: false, error: 'No running instance. Please provision first.' });
        return null;
    }
    const probe = await checkContainerReady(instance, 3000);
    if (!probe.ready) {
        reply.status(503).send({ ok: false, error: 'Instance is not ready yet. Please wait a moment.' });
        return null;
    }
    return instance;
}

// ── Command handlers ──

async function handleStatus(instance, userId) {
    let gatewayInfo = {};
    try {
        gatewayInfo = await invokeGatewayTool(instance, 'sessions_list');
    } catch {
        gatewayInfo = { error: 'Could not reach OpenClaw gateway' };
    }

    const [user] = await sql`SELECT credits FROM users WHERE id = ${userId}`;
    const uptime = instance.created_at
        ? Math.floor((Date.now() - new Date(instance.created_at).getTime()) / 1000)
        : null;

    const lines = [
        `Container: ${instance.container_name}`,
        `Host: ${instance.docker_host}`,
        `Status: ${instance.status}`,
        uptime !== null ? `Uptime: ${formatUptime(uptime)}` : null,
        user ? `Credits: ${user.credits}` : null,
    ].filter(Boolean);

    if (gatewayInfo && !gatewayInfo.error) {
        lines.push('', 'Sessions:');
        if (Array.isArray(gatewayInfo)) {
            for (const s of gatewayInfo) {
                lines.push(`  ${s.key || s.sessionKey || JSON.stringify(s)}`);
            }
        } else {
            lines.push(`  ${JSON.stringify(gatewayInfo, null, 2)}`);
        }
    } else if (gatewayInfo?.error) {
        lines.push('', `Gateway: ${gatewayInfo.error}`);
    }

    return lines.join('\n');
}

function formatUptime(seconds) {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    if (h > 0) return `${h}h ${m}m ${s}s`;
    if (m > 0) return `${m}m ${s}s`;
    return `${s}s`;
}

async function handleSessionSend(instance, message) {
    const result = await invokeGatewayTool(instance, 'sessions_send', {
        sessionKey: 'main',
        message,
    });
    if (result?.error) {
        throw new Error(result.error);
    }
    return typeof result === 'string' ? result : JSON.stringify(result, null, 2);
}

async function handleRestart(instance) {
    const docker = getDockerClient(instance.docker_host);
    const container = docker.getContainer(instance.container_id);
    await container.restart({ t: 10 });

    const ready = await waitForReady(instance, 30000);
    if (ready) {
        return 'Container restarted successfully.';
    }
    return 'Container restarted but is not ready yet. It may take a moment.';
}

// ── Route registration ──

export default async function commandRoutes(app) {
    app.post('/api/chat/command', {
        config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
    }, async (request, reply) => {
        if (!request.userId) {
            return reply.status(401).send({ ok: false, error: 'Not authenticated' });
        }

        const { command, args } = request.body || {};
        if (!command || typeof command !== 'string') {
            return reply.status(400).send({ ok: false, error: 'command is required' });
        }

        const cmd = command.toLowerCase().trim();

        const instance = await requireInstance(request.userId, reply);
        if (!instance) return;

        try {
            let output;

            switch (cmd) {
                case 'status': {
                    output = await handleStatus(instance, request.userId);
                    break;
                }
                case 'compact': {
                    output = await handleSessionSend(instance, '/compact');
                    break;
                }
                case 'think': {
                    const level = (args || '').trim();
                    if (!level) {
                        return reply.status(400).send({ ok: false, error: 'Usage: /think <off|low|medium|high>' });
                    }
                    output = await handleSessionSend(instance, `/think ${level}`);
                    break;
                }
                case 'verbose': {
                    const flag = (args || '').trim().toLowerCase();
                    if (flag !== 'on' && flag !== 'off') {
                        return reply.status(400).send({ ok: false, error: 'Usage: /verbose <on|off>' });
                    }
                    output = await handleSessionSend(instance, `/verbose ${flag}`);
                    break;
                }
                case 'usage': {
                    const level = (args || '').trim().toLowerCase();
                    if (!['off', 'tokens', 'full'].includes(level)) {
                        return reply.status(400).send({ ok: false, error: 'Usage: /usage <off|tokens|full>' });
                    }
                    output = await handleSessionSend(instance, `/usage ${level}`);
                    break;
                }
                case 'restart': {
                    output = await handleRestart(instance);
                    break;
                }
                default:
                    return reply.status(400).send({ ok: false, error: `Unknown command: /${cmd}` });
            }

            return { ok: true, output: output || 'Done.' };
        } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            console.error(`[commands] /${cmd} failed for user ${request.userId}:`, message);
            return reply.status(500).send({ ok: false, error: `Command failed: ${message}` });
        }
    });
}
