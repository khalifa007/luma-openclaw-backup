import sql from '../db/index.js';
import { getProviderOrder } from './settings.js';

const {
    GEMINI_API_KEY,
    GEMINI_MODEL = 'google/gemini-3-flash-preview',
    AI_PROXY_BASE_URL,
    AI_PROXY_API_KEY,
    AI_PROXY_MODEL,
    OPENAI_API_KEY,
    OPENAI_MODEL = 'gpt-5.2',
} = process.env;

// Google Gemini OpenAI-compatible endpoint
const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/openai';
const OPENAI_BASE_URL = 'https://api.openai.com/v1';
const PROXY_TIMEOUT_MS = parseInt(process.env.PROXY_CHAT_TIMEOUT_MS || '60000', 10);
const UPSTREAM_MAX_RETRIES = parseInt(process.env.UPSTREAM_MAX_RETRIES || '3', 10);
const UPSTREAM_RETRY_BASE_MS = parseInt(process.env.UPSTREAM_RETRY_BASE_MS || '1000', 10);

// ── Provider registry: all possible providers keyed by ID ──

const PROVIDER_REGISTRY = {};

// Z.AI (primary override)
if (AI_PROXY_BASE_URL && AI_PROXY_API_KEY) {
    PROVIDER_REGISTRY.zai = {
        id: 'zai',
        name: 'Z.AI',
        baseUrl: AI_PROXY_BASE_URL.replace(/\/+$/, ''),
        apiKey: AI_PROXY_API_KEY,
        model: (AI_PROXY_MODEL || 'glm-4.7').replace(/^[^/]+\//, ''),
        isZai: true,
    };
}

// Google Gemini
if (GEMINI_API_KEY) {
    PROVIDER_REGISTRY.gemini = {
        id: 'gemini',
        name: 'Google Gemini',
        baseUrl: GEMINI_BASE_URL,
        apiKey: GEMINI_API_KEY,
        model: GEMINI_MODEL.replace(/^[^/]+\//, ''),
        isZai: false,
    };
}

// OpenAI
if (OPENAI_API_KEY) {
    PROVIDER_REGISTRY.openai = {
        id: 'openai',
        name: 'OpenAI',
        baseUrl: OPENAI_BASE_URL,
        apiKey: OPENAI_API_KEY,
        model: OPENAI_MODEL,
        isZai: false,
    };
}

/**
 * Returns the ordered list of configured providers, respecting the DB-stored order.
 */
async function getOrderedProviders() {
    let order;
    try {
        order = await getProviderOrder();
    } catch {
        order = ['zai', 'gemini', 'openai'];
    }

    const providers = [];
    for (const id of order) {
        if (PROVIDER_REGISTRY[id]) {
            providers.push(PROVIDER_REGISTRY[id]);
        }
    }

    // Append any configured providers not in the saved order (safety net)
    for (const id of Object.keys(PROVIDER_REGISTRY)) {
        if (!providers.some((p) => p.id === id)) {
            providers.push(PROVIDER_REGISTRY[id]);
        }
    }

    return providers;
}

function buildUpstreamBody(forwardBody, upstream) {
    const body = {
        ...forwardBody,
        model: upstream.model,
    };

    if (upstream.isZai && Array.isArray(body.tools) && body.tools.length > 0) {
        body.tool_stream = false;
        body.parallel_tool_calls = false;
    } else if (!upstream.isZai) {
        // Clean Z.AI-specific fields when talking to Gemini/OpenAI
        delete body.tool_stream;
    }

    return body;
}

function buildToolFallbackBody(upstreamBody) {
    const fallbackBody = { ...upstreamBody };
    delete fallbackBody.tools;
    delete fallbackBody.tool_choice;
    delete fallbackBody.parallel_tool_calls;
    delete fallbackBody.response_format;

    if (Array.isArray(fallbackBody.messages)) {
        const sanitizedMessages = fallbackBody.messages
            .filter((msg) => msg && msg.role !== 'tool')
            .filter((msg) => !(msg.role === 'assistant' && Array.isArray(msg.tool_calls) && msg.tool_calls.length > 0))
            .map((msg) => {
                let content = '';
                if (typeof msg.content === 'string') {
                    content = msg.content;
                } else if (Array.isArray(msg.content)) {
                    content = msg.content
                        .filter((part) => part && part.type === 'text' && typeof part.text === 'string')
                        .map((part) => part.text)
                        .join('\n');
                }

                return {
                    role: msg.role === 'assistant' ? 'assistant' : (msg.role === 'system' ? 'system' : 'user'),
                    content,
                };
            })
            .filter((msg) => msg.content && msg.content.trim().length > 0);

        fallbackBody.messages = [
            {
                role: 'system',
                content: 'Tools are temporarily unavailable in this session. Reply with shell commands the user can run manually.',
            },
            ...sanitizedMessages,
        ];
    }

    return fallbackBody;
}

function hasMalformedFunctionCallSignal(payload) {
    try {
        const raw = JSON.stringify(payload);
        return raw.includes('MALFORMED_FUNCTION_CALL') || raw.includes('function_call_filter');
    } catch {
        return false;
    }
}

function makeRequest(upstream, payload) {
    const url = `${upstream.baseUrl}/chat/completions`;
    return fetch(url, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${upstream.apiKey}`,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(PROXY_TIMEOUT_MS),
    });
}

async function requestWithRetry(upstream, payload, instanceId) {
    let lastRes;
    for (let attempt = 0; attempt <= UPSTREAM_MAX_RETRIES; attempt++) {
        try {
            lastRes = await makeRequest(upstream, payload);
        } catch (err) {
            if (err instanceof Error && err.name === 'TimeoutError') {
                console.error(`[ai-proxy] ${upstream.name} request timed out for instance ${instanceId} (attempt ${attempt + 1})`);
                throw err;
            }
            console.error(`[ai-proxy] ${upstream.name} request failed for instance ${instanceId} (attempt ${attempt + 1}):`, err instanceof Error ? err.message : err);
            throw err;
        }

        if (lastRes.status !== 429 || attempt === UPSTREAM_MAX_RETRIES) {
            return lastRes;
        }

        // Parse Retry-After header (seconds) or use exponential backoff
        const retryAfterHeader = lastRes.headers.get('retry-after');
        let delayMs;
        if (retryAfterHeader && !isNaN(Number(retryAfterHeader))) {
            delayMs = Math.min(Number(retryAfterHeader) * 1000, 30000);
        } else {
            delayMs = UPSTREAM_RETRY_BASE_MS * Math.pow(2, attempt);
        }

        // Consume the body so the connection can be reused
        await lastRes.text();
        console.warn(`[ai-proxy] ${upstream.name} 429 for instance ${instanceId}, retrying in ${delayMs}ms (attempt ${attempt + 1}/${UPSTREAM_MAX_RETRIES})`);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
    return lastRes;
}

/**
 * Try the request against each provider in order.
 * Falls back to the next provider on 429 (after retries) or network errors.
 */
async function requestWithCascade(providers, forwardBody, instanceId) {
    for (let i = 0; i < providers.length; i++) {
        const upstream = providers[i];
        const upstreamBody = buildUpstreamBody(forwardBody, upstream);
        const isLast = i === providers.length - 1;

        try {
            const res = await requestWithRetry(upstream, upstreamBody, instanceId);

            // If 429 after retries and there's a next provider, cascade
            if (res.status === 429 && !isLast) {
                console.warn(`[ai-proxy] ${upstream.name} 429 exhausted for instance ${instanceId}, cascading to ${providers[i + 1].name}`);
                await res.text(); // consume body
                continue;
            }

            return { res, upstream, upstreamBody };
        } catch (err) {
            // On network/timeout errors, cascade to next provider if available
            if (!isLast) {
                console.warn(`[ai-proxy] ${upstream.name} failed for instance ${instanceId}, cascading to ${providers[i + 1].name}:`, err instanceof Error ? err.message : err);
                continue;
            }
            throw err;
        }
    }

    // Should not reach here, but safety net
    throw new Error('All providers exhausted');
}

/**
 * Validate the gateway token from the Authorization header.
 * Returns the instance row on success, or sends an error response and returns null.
 */
async function validateGatewayToken(request, reply) {
    const authHeader = request.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        reply.status(401).send({ error: 'Missing or invalid Authorization header' });
        return null;
    }

    const token = authHeader.slice(7);
    if (!token) {
        reply.status(401).send({ error: 'Empty bearer token' });
        return null;
    }

    const [instance] = await sql`
        SELECT id, user_id, status FROM instances
        WHERE gateway_token = ${token}
    `;

    if (!instance) {
        reply.status(403).send({ error: 'Invalid gateway token' });
        return null;
    }

    if (instance.status !== 'running') {
        reply.status(503).send({ error: 'Container instance is not running' });
        return null;
    }

    return instance;
}

/**
 * AI Proxy routes.
 *
 * OpenClaw containers call this instead of the AI provider directly.
 * The proxy validates the request via the container's gateway token,
 * injects the real API key, and forwards to the upstream AI provider.
 * Provider cascade order: configurable via settings (default: Z.AI → Gemini → OpenAI).
 *
 * Route: POST /api/ai-proxy/v1/chat/completions
 */
export default async function aiProxyRoutes(app) {

    app.post('/api/ai-proxy/v1/chat/completions', async (request, reply) => {
        // ── 1. Validate gateway token ──
        const instance = await validateGatewayToken(request, reply);
        if (!instance) return;

        // ── 2. Build the upstream request ──
        const body = request.body;
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
            return reply.status(400).send({ error: 'Request body is required' });
        }

        // Strip fields the upstream may reject
        const {
            store: _ignoredStore,
            ...forwardBody
        } = body;

        // ── 3. Get ordered providers ──
        const providers = await getOrderedProviders();
        if (providers.length === 0) {
            return reply.status(500).send({ error: 'No AI providers configured' });
        }

        // ── 4. Forward to upstream (with cascade) ──
        let res, activeUpstream, upstreamBody;
        try {
            ({ res, upstream: activeUpstream, upstreamBody } = await requestWithCascade(providers, forwardBody, instance.id));
        } catch (err) {
            if (err instanceof Error && err.name === 'TimeoutError') {
                return reply.status(504).send({ error: 'Upstream AI request timed out' });
            }
            return reply.status(502).send({ error: 'Failed to reach upstream AI provider' });
        }

        // ── 5. Handle error responses ──
        if (!res.ok) {
            const errBody = await res.text();

            // Rate limit exhausted even after retries and cascade
            if (res.status === 429) {
                const retryAfterHeader = res.headers.get('retry-after');
                const retryAfterSec = retryAfterHeader && !isNaN(Number(retryAfterHeader)) ? Number(retryAfterHeader) : 10;
                console.error(`[ai-proxy] rate limit exhausted for instance ${instance.id} after all providers`);
                reply.header('Retry-After', String(retryAfterSec));
                return reply.status(429).send({
                    error: 'AI service is temporarily busy. Please wait a moment and try again.',
                    retryAfter: retryAfterSec,
                });
            }

            // Upstream can reject tool-call payloads with missing thought signatures.
            // Retry once in text-only mode.
            const needsToolFallback = res.status === 400 && errBody.includes('thought_signature');

            if (needsToolFallback) {
                const fallbackBody = buildToolFallbackBody(upstreamBody);

                try {
                    res = await requestWithRetry(activeUpstream, fallbackBody, instance.id);
                } catch (retryErr) {
                    if (retryErr instanceof Error && retryErr.name === 'TimeoutError') {
                        console.error(`[ai-proxy] retry timed out for instance ${instance.id}`);
                        return reply.status(504).send({ error: 'Upstream AI request timed out' });
                    }
                    console.error(`[ai-proxy] retry failed for instance ${instance.id}:`, retryErr instanceof Error ? retryErr.message : retryErr);
                    return reply.status(502).send({ error: 'Failed to reach upstream AI provider' });
                }

                if (!res.ok) {
                    const retryErrBody = await res.text();
                    console.error(`[ai-proxy] upstream returned ${res.status} for instance ${instance.id} after tool fallback:`, retryErrBody);
                    return reply.status(res.status >= 500 ? 502 : res.status).send({
                        error: 'Upstream AI error',
                        status: res.status,
                    });
                }
            } else {
                console.error(`[ai-proxy] ${activeUpstream.name} returned ${res.status} for instance ${instance.id}:`, errBody);
                return reply.status(res.status >= 500 ? 502 : res.status).send({
                    error: 'Upstream AI error',
                    status: res.status,
                });
            }
        }

        const contentType = res.headers.get('content-type') || 'application/json';

        // If upstream responds with SSE (stream=true), pass chunks through.
        if (contentType.includes('text/event-stream')) {
            if (!res.body) {
                return reply.status(502).send({ error: 'Upstream stream body missing' });
            }

            reply.raw.statusCode = 200;
            reply.raw.setHeader('Content-Type', 'text/event-stream');
            reply.raw.setHeader('Cache-Control', 'no-cache');
            reply.raw.setHeader('Connection', 'keep-alive');
            reply.raw.setHeader('X-Accel-Buffering', 'no');
            reply.raw.flushHeaders();

            try {
                const reader = res.body.getReader();
                while (true) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    if (value) {
                        reply.raw.write(Buffer.from(value));
                    }
                }
            } catch (err) {
                console.error(`[ai-proxy] stream forwarding failed for instance ${instance.id}:`, err instanceof Error ? err.message : err);
            }

            // Update last_active_at after SSE stream completes
            sql`UPDATE instances SET last_active_at = NOW() WHERE id = ${instance.id}`.catch(err => {
                console.warn(`[ai-proxy] failed to update last_active_at for instance ${instance.id}:`, err instanceof Error ? err.message : err);
            });
            reply.raw.end();
            return reply;
        }

        // Update last_active_at for non-streaming responses
        sql`UPDATE instances SET last_active_at = NOW() WHERE id = ${instance.id}`.catch(err => {
            console.warn(`[ai-proxy] failed to update last_active_at for instance ${instance.id}:`, err instanceof Error ? err.message : err);
        });

        let data = await res.json();

        if (Array.isArray(upstreamBody.tools) && upstreamBody.tools.length > 0 && hasMalformedFunctionCallSignal(data)) {
            const fallbackBody = buildToolFallbackBody(upstreamBody);

            try {
                const retryRes = await requestWithRetry(activeUpstream, fallbackBody, instance.id);
                if (retryRes.ok) {
                    data = await retryRes.json();
                } else {
                    const retryErrBody = await retryRes.text();
                    console.error(`[ai-proxy] malformed tool-call fallback failed with ${retryRes.status} for instance ${instance.id}:`, retryErrBody);
                }
            } catch (retryErr) {
                console.error(`[ai-proxy] malformed tool-call fallback request failed for instance ${instance.id}:`, retryErr instanceof Error ? retryErr.message : retryErr);
            }
        }

        reply.header('Content-Type', 'application/json');
        return data;
    });

    app.get('/api/ai-proxy/v1/site/info', async (request, reply) => {
        const instance = await validateGatewayToken(request, reply);
        if (!instance) return;

        // Pool containers (no user) gracefully return null
        if (!instance.user_id) {
            return { subdomain: null, url: null };
        }

        const [user] = await sql`
            SELECT subdomain FROM users WHERE id = ${instance.user_id}
        `;

        const subdomain = user?.subdomain || null;
        return {
            subdomain,
            url: subdomain ? `https://${subdomain}.luma.om` : null,
        };
    });

    // ── AI-assisted community skill creation ──

    const SKILL_NAME_RE = /^[a-z0-9]([a-z0-9-]{0,62}[a-z0-9])?$/;
    const RESERVED_PREFIX = 'luma-';
    const MAX_SKILL_ID_LENGTH = 52;
    const MAX_CONTENT_LENGTH = 50_000;
    const MAX_NAME_LENGTH = 100;
    const MAX_DESCRIPTION_LENGTH = 500;

    // POST /api/ai-proxy/v1/skills/create — AI creates a skill on behalf of the user
    app.post('/api/ai-proxy/v1/skills/create', async (request, reply) => {
        const instance = await validateGatewayToken(request, reply);
        if (!instance) return;

        if (!instance.user_id) {
            return reply.status(400).send({ error: 'Pool container — no user associated' });
        }

        const { skillId, name, description = '', content = '', publish } = request.body || {};

        if (!skillId || typeof skillId !== 'string' || !SKILL_NAME_RE.test(skillId)) {
            return reply.status(400).send({ error: 'Invalid or missing skillId. Use lowercase letters, numbers, and hyphens.' });
        }
        if (skillId.startsWith(RESERVED_PREFIX)) {
            return reply.status(400).send({ error: 'Skill IDs starting with "luma-" are reserved.' });
        }
        if (skillId.length > MAX_SKILL_ID_LENGTH) {
            return reply.status(400).send({ error: `Skill ID must be ${MAX_SKILL_ID_LENGTH} characters or less` });
        }
        if (!name || typeof name !== 'string') {
            return reply.status(400).send({ error: 'Missing name' });
        }
        if (name.length > MAX_NAME_LENGTH) {
            return reply.status(400).send({ error: `Name must be ${MAX_NAME_LENGTH} characters or less` });
        }
        if (typeof description === 'string' && description.length > MAX_DESCRIPTION_LENGTH) {
            return reply.status(400).send({ error: `Description must be ${MAX_DESCRIPTION_LENGTH} characters or less` });
        }
        if (typeof content === 'string' && content.length > MAX_CONTENT_LENGTH) {
            return reply.status(400).send({ error: `Content must be ${MAX_CONTENT_LENGTH} characters or less` });
        }

        const isPublished = publish === true;

        try {
            const [row] = await sql`
                INSERT INTO community_skills (creator_id, skill_id, name, description, content, is_published)
                VALUES (${instance.user_id}, ${skillId}, ${name}, ${description}, ${content}, ${isPublished})
                RETURNING id, skill_id, name, is_published
            `;
            return { ok: true, skill: row };
        } catch (e) {
            if (e && e.code === '23505') {
                return reply.status(409).send({ error: 'Skill with this ID already exists for this user' });
            }
            throw e;
        }
    });

    // GET /api/ai-proxy/v1/skills/my — AI lists user's existing skills
    app.get('/api/ai-proxy/v1/skills/my', async (request, reply) => {
        const instance = await validateGatewayToken(request, reply);
        if (!instance) return;

        if (!instance.user_id) {
            return { skills: [] };
        }

        const rows = await sql`
            SELECT skill_id, name, is_published, install_count
            FROM community_skills
            WHERE creator_id = ${instance.user_id}
            ORDER BY created_at DESC
        `;

        return { skills: rows };
    });
}
