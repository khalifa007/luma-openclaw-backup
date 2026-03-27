import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import { initDB } from './db/index.js';
import authRoutes, { authMiddleware } from './routes/auth.js';
import chatRoutes from './routes/chat.js';
import creditRoutes from './routes/credits.js';
import aiProxyRoutes from './routes/ai-proxy.js';
import settingsRoutes from './routes/settings.js';
import siteRoutes, { handleSiteProxy } from './routes/sites.js';
import skillsRoutes from './routes/skills.js';
import commandRoutes from './routes/commands.js';
import { ensureNetwork, prePullImage } from './services/container.js';
import { startWorker } from './services/worker.js';
import { getQueue } from './services/queue.js';
import { checkNodeHealth } from './services/nodes.js';
import { isAllowedOrigin } from './lib/cors.js';

const app = Fastify({ logger: true });

// ── Plugins ──
await app.register(cookie);
await app.register(cors, {
    origin: (origin, cb) => {
        if (isAllowedOrigin(origin)) {
            cb(null, true);
            return;
        }
        cb(new Error('Not allowed by CORS'), false);
    },
    credentials: true,
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE',
});
await app.register(rateLimit, {
    max: 200,
    timeWindow: '1 minute',
    allowList: (request) => request.url === '/api/health',
});

// ── Global error handler ──
app.setErrorHandler((error, request, reply) => {
    const statusCode = error.statusCode || 500;
    request.log.error({ err: error, url: request.url, method: request.method }, 'request error');

    if (statusCode === 429) {
        return reply.status(429).send({ error: 'Too many requests. Please slow down.' });
    }

    if (statusCode >= 400 && statusCode < 500) {
        // Sanitize: only expose validation details for 400, generic messages for others
        const safeMessage = statusCode === 400 ? error.message : (
            statusCode === 401 ? 'Not authenticated' :
            statusCode === 403 ? 'Forbidden' :
            statusCode === 404 ? 'Not found' :
            'Request error'
        );
        return reply.status(statusCode).send({ error: safeMessage });
    }

    reply.status(500).send({ error: 'Internal server error' });
});

// ── Site proxy (short-circuits subdomain requests before auth) ──
app.addHook('onRequest', handleSiteProxy);

// ── Auth middleware (runs before every request) ──
app.addHook('preHandler', authMiddleware);

// ── Routes ──
await app.register(authRoutes);
await app.register(chatRoutes);
await app.register(creditRoutes);
await app.register(aiProxyRoutes);
await app.register(settingsRoutes);
await app.register(siteRoutes);
await app.register(skillsRoutes);
await app.register(commandRoutes);

// ── Health check ──
app.get('/api/health', async () => ({ ok: true }));

// ── Start ──
let worker;
try {
    await initDB();
    await checkNodeHealth();
    await ensureNetwork();
    await app.listen({ port: parseInt(process.env.PORT || '3000'), host: '0.0.0.0' });
    console.log(`[api] listening on port ${process.env.PORT || 3000}`);

    // Pre-pull the container image in the background (non-blocking)
    prePullImage().catch((err) => {
        console.warn('[api] image pre-pull failed:', err.message);
    });

    // Start BullMQ worker for pool management + async provisioning
    try {
        worker = await startWorker();
    } catch (workerErr) {
        console.error('[api] BullMQ worker failed to start (Redis may be unavailable):', workerErr.message);
        console.warn('[api] running without pool/queue — provision will fall back to inline container creation');
    }
} catch (err) {
    app.log.error(err);
    process.exit(1);
}

// ── Graceful shutdown ──
const shutdown = async () => {
    console.log('[api] shutting down gracefully...');
    if (worker) {
        await worker.close();
    }
    try { await getQueue().close(); } catch {}
    await app.close();
    process.exit(0);
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
