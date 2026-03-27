import sql from '../db/index.js';

const VALID_PROVIDER_IDS = ['zai', 'gemini', 'openai'];
const DEFAULT_PROVIDER_ORDER = ['zai', 'gemini', 'openai'];

/**
 * Settings routes (admin only).
 *
 * GET  /api/settings/providers — returns available providers and their order
 * PUT  /api/settings/providers — updates provider order
 */
export default async function settingsRoutes(app) {

    // ── Get provider order ──
    app.get('/api/settings/providers', async (request, reply) => {
        if (!request.userId) {
            return reply.status(401).send({ error: 'Not authenticated' });
        }
        if (!request.user.is_admin) {
            return reply.status(403).send({ error: 'Admin only' });
        }

        const order = await getProviderOrder();

        // Build list of which providers are configured (have an API key)
        const configured = getConfiguredProviders();

        return {
            order,
            providers: VALID_PROVIDER_IDS.map((id) => ({
                id,
                name: providerDisplayName(id),
                configured: configured.has(id),
            })),
        };
    });

    // ── Update provider order ──
    app.put('/api/settings/providers', async (request, reply) => {
        if (!request.userId) {
            return reply.status(401).send({ error: 'Not authenticated' });
        }
        if (!request.user.is_admin) {
            return reply.status(403).send({ error: 'Admin only' });
        }

        const { order } = request.body || {};
        if (!Array.isArray(order) || order.length === 0) {
            return reply.status(400).send({ error: 'order must be a non-empty array of provider IDs' });
        }

        // Validate all IDs
        for (const id of order) {
            if (!VALID_PROVIDER_IDS.includes(id)) {
                return reply.status(400).send({ error: `Invalid provider ID: ${id}` });
            }
        }

        // Deduplicate while preserving order
        const unique = [...new Set(order)];

        await sql`
            INSERT INTO settings (key, value, updated_at)
            VALUES ('provider_order', ${JSON.stringify(unique)}, NOW())
            ON CONFLICT (key) DO UPDATE SET value = ${JSON.stringify(unique)}, updated_at = NOW()
        `;

        return { order: unique };
    });
}

function providerDisplayName(id) {
    switch (id) {
        case 'zai': return 'Z.AI';
        case 'gemini': return 'Google Gemini';
        case 'openai': return 'OpenAI';
        default: return id;
    }
}

function getConfiguredProviders() {
    const configured = new Set();
    if (process.env.AI_PROXY_API_KEY && process.env.AI_PROXY_BASE_URL) configured.add('zai');
    if (process.env.GEMINI_API_KEY) configured.add('gemini');
    if (process.env.OPENAI_API_KEY) configured.add('openai');
    return configured;
}

/**
 * Exported for use by ai-proxy.js to load the current provider order.
 */
export async function getProviderOrder() {
    const [row] = await sql`SELECT value FROM settings WHERE key = 'provider_order'`;
    if (row && Array.isArray(row.value)) {
        return row.value;
    }
    return DEFAULT_PROVIDER_ORDER;
}
