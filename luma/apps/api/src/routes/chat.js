import sql from '../db/index.js';
import {
    checkContainerReady,
    createContainer,
    getInstance,
    proxyChat,
    proxyChatStream,
    removeContainerById,
    startSiteServer,
    waitForReady,
} from '../services/container.js';
import { claimFromPool } from '../services/pool.js';
import { getDockerClient } from '../services/nodes.js';
import { getQueue } from '../services/queue.js';
import { isAllowedOrigin } from '../lib/cors.js';

const CHAT_RATE_LIMIT_MAX = parseInt(process.env.CHAT_RATE_LIMIT_MAX || '15', 10);
const CHAT_RATE_LIMIT_WINDOW = process.env.CHAT_RATE_LIMIT_WINDOW || '1 minute';
const MAX_MESSAGES = 200;
const MAX_CONTENT_LENGTH = 100_000;
const ALLOWED_ROLES = new Set(['user', 'assistant', 'system']);

function validateMessages(messages) {
    if (!Array.isArray(messages) || messages.length === 0 || messages.length > MAX_MESSAGES) return false;
    for (const msg of messages) {
        if (!msg || typeof msg !== 'object') return false;
        if (!ALLOWED_ROLES.has(msg.role)) return false;
        if (typeof msg.content !== 'string' || msg.content.length > MAX_CONTENT_LENGTH) return false;
    }
    return true;
}

const PROVISION_STALE_AFTER_MS = parseInt(process.env.PROVISION_STALE_AFTER_MS || '300000', 10);
const USE_PROVISION_QUEUE = process.env.USE_PROVISION_QUEUE === 'true';

function mapProxyError(message, reply) {
    if (message.includes('timed out')) {
        return reply.status(504).send({ error: 'AI response timed out. Please try again with a shorter message.', code: 'TIMEOUT' });
    }
    if (message.includes('Failed to reach')) {
        return reply.status(503).send({ error: 'Your AI instance is not reachable. It may be restarting — please try again in a moment.', code: 'UNREACHABLE' });
    }
    if (message.includes('429') || message.includes('rate limit')) {
        return reply.status(429).send({ error: 'AI service is temporarily busy (rate limited). Please wait a moment and try again.', code: 'RATE_LIMITED', retryAfter: 10 });
    }
    return reply.status(502).send({ error: 'AI service temporarily unavailable. Please try again.' });
}

async function deductTokens(userId, tokensUsed, content) {
    // Use actual token count when available, otherwise estimate from content length
    let tokens = tokensUsed;
    if (!tokens && content) {
        tokens = Math.ceil(content.length / 4); // ~4 chars per token estimate
    }
    tokens = Math.max(tokens || 1, 1); // minimum 1 token

    const [updated] = await sql`
        UPDATE users
        SET credits = credits - ${tokens}
        WHERE id = ${userId} AND credits >= ${tokens}
        RETURNING credits
    `;

    if (!updated) {
        return null;
    }

    await sql`
        INSERT INTO credit_transactions (user_id, amount, balance_after, description)
        VALUES (${userId}, ${-tokens}, ${updated.credits}, ${'Chat message (' + tokens + ' tokens)'})
    `;

    return updated.credits;
}

/**
 * Prepare instance for chat — no ensureContainer, just DB lookup + readiness probe.
 */
async function prepareInstanceForChat(userId, reply) {
    const [user] = await sql`SELECT credits FROM users WHERE id = ${userId}`;
    if (!user || user.credits < 1) {
        reply.status(402).send({ error: 'Insufficient credits' });
        return null;
    }

    const [instance] = await sql`
        SELECT * FROM instances WHERE user_id = ${userId} AND status = 'running'
    `;

    if (!instance) {
        reply.status(503).send({ error: 'Not provisioned', retryAfter: 3 });
        return null;
    }

    const probe = await checkContainerReady(instance, 3000);
    if (!probe.ready) {
        reply.status(503).send({ error: 'Still starting', retryAfter: 3 });
        return null;
    }

    return instance;
}

function writeSse(reply, payload) {
    reply.raw.write(`data: ${JSON.stringify(payload)}\n\n`);
}

export default async function chatRoutes(app) {

    // ── Provision user instance (pool claim + BullMQ fallback) ──
    app.post('/api/chat/provision', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (request, reply) => {
        if (!request.userId) {
            return reply.status(401).send({ error: 'Not authenticated' });
        }

        // 1. Check if user already has a running instance
        let existing = await getInstance(request.userId);
        if (existing && existing.status === 'running') {
            const probe = await checkContainerReady(existing, 1000);
            if (probe.ready) {
                return { ready: true, phase: 'ready' };
            }

            const createdAt = existing.created_at ? new Date(existing.created_at).getTime() : 0;
            const ageMs = createdAt > 0 ? Date.now() - createdAt : 0;

            if (ageMs > PROVISION_STALE_AFTER_MS) {
                console.warn(
                    `[provision] stale instance for user ${request.userId}, recreating (reason=${probe.reason}, ageMs=${ageMs})`,
                );

                if (existing.container_id) {
                    removeContainerById(existing.container_id, existing.docker_host).catch((err) => {
                        console.warn(
                            `[provision] failed removing stale container ${existing.container_name} for user ${request.userId}:`,
                            err instanceof Error ? err.message : err,
                        );
                    });
                }

                await sql`DELETE FROM instances WHERE id = ${existing.id}`;
                existing = null;
            }

            if (existing) {
                // Instance exists but not ready yet — tell frontend to poll
                return reply.status(202).send({
                    ready: false,
                    phase: 'starting',
                    retryAfter: 2,
                });
            }
        }

        // 2. Attempt inline pool claim
        if (!existing) {
            try {
                const claimed = await claimFromPool(request.userId);
                if (claimed) {
                    // Ensure site server is running on the claimed pool container
                    try {
                        const docker = getDockerClient(claimed.docker_host);
                        const container = docker.getContainer(claimed.container_id);
                        startSiteServer(container, claimed.container_name).catch(err => {
                            console.warn(`[chat] failed to start site server for claimed container:`, err instanceof Error ? err.message : err);
                        });
                    } catch {}

                    const probe = await checkContainerReady(claimed, 1000);
                    if (probe.ready) {
                        return { ready: true, phase: 'ready' };
                    }
                    // Claimed but not ready — tell frontend to poll
                    return reply.status(202).send({
                        ready: false,
                        phase: 'starting',
                        retryAfter: 2,
                    });
                }
            } catch (err) {
                console.error(`[provision] pool claim error for user ${request.userId}:`, err instanceof Error ? err.message : err);
            }
        }

        // 3. Pool empty or claim failed — queue (optional) or inline create
        if (USE_PROVISION_QUEUE) {
            try {
                const queue = getQueue();
                const jobId = `provision-${request.userId}`;

                // Check if job already exists
                let job = await queue.getJob(jobId);
                if (!job) {
                    job = await queue.add('provision-user', { userId: request.userId }, { jobId });
                }

                return reply.status(202).send({
                    ready: false,
                    jobId: job.id,
                    phase: 'provisioning',
                    retryAfter: 2,
                });
            } catch (queueErr) {
                console.warn(`[provision] queue unavailable, creating inline for user ${request.userId}:`, queueErr instanceof Error ? queueErr.message : queueErr);
            }
        }

        try {
            const instance = await createContainer(request.userId);
            const ready = await waitForReady(instance, 60_000);
            if (ready) {
                return { ready: true, phase: 'ready' };
            }
            return reply.status(202).send({
                ready: false,
                phase: 'starting',
                retryAfter: 3,
            });
        } catch (createErr) {
            console.error(`[provision] inline creation failed for user ${request.userId}:`, createErr instanceof Error ? createErr.message : createErr);
            return reply.status(503).send({ error: 'Failed to provision instance. Please try again.' });
        }
    });

    // Per-user rate limit config for chat endpoints
    const chatRateLimitConfig = {
        config: {
            rateLimit: {
                max: CHAT_RATE_LIMIT_MAX,
                timeWindow: CHAT_RATE_LIMIT_WINDOW,
                keyGenerator: (request) => request.userId || request.ip,
            },
        },
    };

    // ── Send a chat message ──
    app.post('/api/chat', chatRateLimitConfig, async (request, reply) => {
        if (!request.userId) {
            return reply.status(401).send({ error: 'Not authenticated' });
        }

        const { messages } = request.body || {};
        if (!validateMessages(messages)) {
            return reply.status(400).send({ error: 'messages array is required and must contain valid messages' });
        }

        const instance = await prepareInstanceForChat(request.userId, reply);
        if (!instance) {
            return;
        }

        // Proxy the chat request to OpenClaw
        let result;
        try {
            result = await proxyChat(instance, messages);
        } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            console.error(`[chat] proxy error for user ${request.userId}:`, message);
            return mapProxyError(message, reply);
        }

        // Empty response means upstream AI failed (e.g. rate limited)
        if (!result.content || result.content.trim().length === 0) {
            console.warn(`[chat] proxy returned empty content for user ${request.userId}`);
            return reply.status(429).send({ error: 'AI service is temporarily busy (rate limited). Please wait a moment and try again.', code: 'RATE_LIMITED', retryAfter: 10 });
        }

        const credits = await deductTokens(request.userId, result.tokensUsed, result.content);
        if (credits === null) {
            return reply.status(402).send({ error: 'Insufficient credits' });
        }

        return {
            content: result.content,
            credits,
        };
    });

    app.post('/api/chat/stream', chatRateLimitConfig, async (request, reply) => {
        if (!request.userId) {
            return reply.status(401).send({ error: 'Not authenticated' });
        }

        const { messages } = request.body || {};
        if (!validateMessages(messages)) {
            return reply.status(400).send({ error: 'messages array is required and must contain valid messages' });
        }

        const instance = await prepareInstanceForChat(request.userId, reply);
        if (!instance) {
            return;
        }

        // SSE hardened headers
        reply.raw.statusCode = 200;
        reply.raw.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        reply.raw.setHeader('Cache-Control', 'no-cache, no-transform');
        reply.raw.setHeader('Connection', 'keep-alive');
        reply.raw.setHeader('X-Accel-Buffering', 'no');
        reply.raw.setHeader('Content-Encoding', 'identity');

        // CORS headers must be set manually on raw responses (Fastify's
        // @fastify/cors plugin uses onSend which is bypassed by flushHeaders)
        const origin = request.headers.origin;
        if (origin && isAllowedOrigin(origin)) {
            reply.raw.setHeader('Access-Control-Allow-Origin', origin);
            reply.raw.setHeader('Access-Control-Allow-Credentials', 'true');
            reply.raw.setHeader('Vary', 'Origin');
        }

        reply.raw.flushHeaders();

        let clientDisconnected = false;
        let pendingId = null;

        // Extract the user message (last user message in the array)
        const lastUserMessage = [...messages].reverse().find(m => m.role === 'user');
        const userMessageText = lastUserMessage ? lastUserMessage.content : '';

        request.raw.on('close', () => {
            if (!reply.raw.writableEnded) {
                clientDisconnected = true;
                // Create pending response row so client can recover later
                createPendingResponse(request.userId, userMessageText).then(id => {
                    pendingId = id;
                }).catch(err => {
                    console.error(`[chat] failed to create pending response:`, err instanceof Error ? err.message : err);
                });
            }
        });

        const heartbeat = setInterval(() => {
            if (!clientDisconnected && !reply.raw.writableEnded) {
                reply.raw.write(': keep-alive\n\n');
            }
        }, 15000);

        let streamResult = { content: '', tokensUsed: null };

        try {
            streamResult = await proxyChatStream(instance, messages, {
                // 5-min safety timeout instead of client abort — let stream finish
                signal: AbortSignal.timeout(300_000),
                onDelta: (delta) => {
                    if (!clientDisconnected && !reply.raw.writableEnded) {
                        writeSse(reply, { type: 'chunk', delta });
                    }
                    // If client disconnected, we still accumulate content via proxyChatStream
                },
            });

            if (!clientDisconnected && !reply.raw.writableEnded) {
                // Client still connected — normal flow
                if (!streamResult.content || streamResult.content.trim().length === 0) {
                    console.warn(`[chat] stream returned empty content for user ${request.userId}`);
                    writeSse(reply, { type: 'error', error: 'AI service is temporarily busy (rate limited). Please wait a moment and try again.', code: 'RATE_LIMITED' });
                } else {
                    const credits = await deductTokens(request.userId, streamResult.tokensUsed, streamResult.content);
                    if (credits === null) {
                        writeSse(reply, { type: 'error', error: 'Insufficient credits' });
                    } else {
                        writeSse(reply, { type: 'done', content: streamResult.content, credits });
                    }
                }
            } else if (clientDisconnected && streamResult.content && streamResult.content.trim().length > 0) {
                // Client disconnected but stream completed — deduct credits and save response
                const credits = await deductTokens(request.userId, streamResult.tokensUsed, streamResult.content);
                await completePendingResponse(pendingId, request.userId, userMessageText, streamResult.content, streamResult.tokensUsed, credits);
                console.log(`[chat] saved pending response for disconnected user ${request.userId} (${streamResult.content.length} chars)`);
            }
        } catch (err) {
            const message = err instanceof Error ? err.message : String(err);

            if (clientDisconnected) {
                // Client disconnected and stream errored — mark pending as failed
                console.error(`[chat] stream error after client disconnect for user ${request.userId}:`, message);
                await failPendingResponse(pendingId, message).catch(err => {
                    console.warn(`[chat] failed to mark pending response as failed:`, err instanceof Error ? err.message : err);
                });
            } else if (!reply.raw.writableEnded) {
                console.error(`[chat] stream proxy error for user ${request.userId}:`, message);

                let errorMessage = 'AI service temporarily unavailable. Please try again.';
                let errorCode;
                if (message.includes('timed out')) {
                    errorMessage = 'AI response timed out. Please try again with a shorter message.';
                    errorCode = 'TIMEOUT';
                } else if (message.includes('Failed to reach')) {
                    errorMessage = 'Your AI instance is not reachable. It may be restarting — please try again in a moment.';
                    errorCode = 'UNREACHABLE';
                } else if (message.includes('429') || message.includes('rate limit')) {
                    errorMessage = 'AI service is temporarily busy (rate limited). Please wait a moment and try again.';
                    errorCode = 'RATE_LIMITED';
                }

                writeSse(reply, { type: 'error', error: errorMessage, ...(errorCode ? { code: errorCode } : {}) });
            }
        } finally {
            clearInterval(heartbeat);
            if (!reply.raw.writableEnded) {
                reply.raw.end();
            }
        }

        return reply;
    });

    // ── Pending response helpers ──

    async function createPendingResponse(userId, userMessage) {
        const [row] = await sql`
            INSERT INTO pending_responses (user_id, user_message)
            VALUES (${userId}, ${userMessage})
            RETURNING id
        `;
        return row.id;
    }

    async function completePendingResponse(id, userId, userMessage, content, tokensUsed, creditsAfter) {
        if (id) {
            await sql`
                UPDATE pending_responses
                SET status = 'completed',
                    assistant_content = ${content},
                    tokens_used = ${tokensUsed || null},
                    credits_after = ${creditsAfter},
                    completed_at = NOW()
                WHERE id = ${id}
            `;
        } else {
            // Pending row may not have been created yet — insert directly
            await sql`
                INSERT INTO pending_responses (user_id, status, user_message, assistant_content, tokens_used, credits_after, completed_at)
                VALUES (${userId}, 'completed', ${userMessage}, ${content}, ${tokensUsed || null}, ${creditsAfter}, NOW())
            `;
        }
    }

    async function failPendingResponse(id, errorMessage) {
        if (!id) return;
        await sql`
            UPDATE pending_responses
            SET status = 'failed', error = ${errorMessage}, completed_at = NOW()
            WHERE id = ${id}
        `;
    }

    // ── Check for pending/completed response ──
    app.get('/api/chat/pending', async (request, reply) => {
        if (!request.userId) {
            return reply.status(401).send({ error: 'Not authenticated' });
        }

        const [row] = await sql`
            SELECT id, status, user_message, assistant_content, tokens_used, credits_after, error
            FROM pending_responses
            WHERE user_id = ${request.userId}
              AND status IN ('streaming', 'completed')
            ORDER BY created_at DESC
            LIMIT 1
        `;

        if (!row) {
            return { pending: false };
        }

        return {
            pending: true,
            id: row.id,
            status: row.status,
            userMessage: row.user_message,
            content: row.assistant_content,
            tokensUsed: row.tokens_used,
            credits: row.credits_after,
            error: row.error,
        };
    });

    // ── Acknowledge (delete) a pending response ──
    app.post('/api/chat/pending/ack', async (request, reply) => {
        if (!request.userId) {
            return reply.status(401).send({ error: 'Not authenticated' });
        }

        const { id } = request.body || {};
        if (!id) {
            return reply.status(400).send({ error: 'id is required' });
        }

        await sql`
            DELETE FROM pending_responses
            WHERE id = ${id} AND user_id = ${request.userId}
        `;

        return { ok: true };
    });

    // ── Get instance status (is it provisioned / ready?) ──
    app.get('/api/chat/status', async (request, reply) => {
        if (!request.userId) {
            return reply.status(401).send({ error: 'Not authenticated' });
        }

        const [instance] = await sql`
            SELECT id, status, port, container_name, created_at FROM instances WHERE user_id = ${request.userId}
        `;

        if (!instance) {
            // Check if there's a BullMQ job in progress
            const queue = getQueue();
            const job = await queue.getJob(`provision-${request.userId}`);
            const jobState = job ? await job.getState() : null;
            const progress = job?.progress;

            return {
                provisioned: false,
                ready: false,
                phase: progress?.phase || (jobState === 'active' ? 'provisioning' : (jobState ? 'queued' : 'not-created')),
            };
        }

        let ready = false;
        let probeReason = null;
        if (instance.status === 'running') {
            const probe = await checkContainerReady(instance, 1200);
            ready = probe.ready;
            probeReason = probe.reason;
        }

        return {
            provisioned: true,
            ready,
            phase: ready ? 'ready' : 'starting',
            reason: ready ? null : probeReason,
            status: instance.status,
            since: instance.created_at,
        };
    });
}
