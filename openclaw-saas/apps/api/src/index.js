import Fastify from 'fastify';
import cors from '@fastify/cors';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import dotenv from 'dotenv';

import { initDB } from './db/index.js';
import { authRoutes, authMiddleware } from './routes/auth.js';
import { instanceRoutes } from './routes/instances.js';
import { creditRoutes } from './routes/credits.js';
import { paymentRoutes } from './routes/payments.js';

dotenv.config();

const app = Fastify({
    logger: true,
    trustProxy: true,
    // Don't throw on empty body with Content-Type
    ignoreTrailingSlash: true,
});

// Register plugins
await app.register(cors, {
    origin: (origin, cb) => {
        // Allow requests with no origin (like mobile apps or curl)
        if (!origin) {
            return cb(null, true);
        }

        const allowedOrigins = [
            process.env.CORS_ORIGIN || 'http://localhost:3001',
            'https://luma.om',
            'http://localhost:3001'
        ];

        if (allowedOrigins.includes(origin)) {
            return cb(null, true);
        }

        // Reject with proper CORS error
        return cb(null, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Cookie'],
    exposedHeaders: ['Set-Cookie'],
    preflightContinue: false,
    optionsSuccessStatus: 204
});

if (!process.env.COOKIE_SECRET) {
    throw new Error('COOKIE_SECRET environment variable is required');
}

await app.register(cookie, {
    secret: process.env.COOKIE_SECRET,
});

// Register rate limiting
await app.register(rateLimit, {
    max: 100, // Global limit: 100 requests per minute per IP
    timeWindow: '1 minute',
    allowList: ['127.0.0.1'], // Allow localhost (for internal health checks)
    errorResponseBuilder: (req, context) => ({
        statusCode: 429,
        error: 'Too Many Requests',
        message: `Rate limit exceeded. Try again in ${context.after}`,
        retryAfter: context.after,
    }),
});

// Fix for DELETE/GET requests with Content-Type but no body - run before parsing
app.addHook('onRequest', async (request, reply) => {
    // If it's a DELETE or GET request with Content-Type, remove it to avoid parsing errors
    if ((request.method === 'DELETE' || request.method === 'GET') &&
        request.headers['content-type']) {
        delete request.headers['content-type'];
        delete request.headers['content-length'];
    }
});

// Add auth middleware to all requests
app.addHook('preHandler', authMiddleware);

// Health check
app.get('/health', async () => {
    return { status: 'ok', timestamp: new Date().toISOString() };
});

// API info
app.get('/api', async () => {
    return {
        name: 'OpenClaw SaaS API',
        version: '1.0.0',
        endpoints: {
            auth: [
                'GET /api/auth/google - Get Google OAuth URL',
                'GET /api/auth/google/callback - OAuth callback',
                'GET /api/auth/me - Get current user',
                'POST /api/auth/logout - Logout',
                'POST /api/auth/demo - Demo login (dev only)',
            ],
            images: [
                'GET /api/images - List available image types',
            ],
            instances: [
                'GET /api/instances - List all instances',
                'GET /api/instances/:id - Get instance details',
                'DELETE /api/instances/:id - Delete an instance',
                'GET /api/instances/:id/jobs - Get provisioning job history',
                'POST /api/instances/:id/retry - Retry failed provisioning',
                'POST /api/instances/:id/stop - Stop (freeze) a running instance',
                'POST /api/instances/:id/start - Start (unfreeze) a frozen instance',
            ],
            credits: [
                'GET /api/credits - Get credits balance and info',
                'GET /api/credits/transactions - Get transaction history',
                'POST /api/admin/credits - Admin: add credits to user',
            ],
            payments: [
                'POST /api/payments/create-order - Create PayPal payment order',
                'POST /api/payments/capture-order - Capture approved PayPal order',
            ],
        },
    };
});

// Register routes
await authRoutes(app);
await instanceRoutes(app);
await creditRoutes(app);
await paymentRoutes(app);

// Start server
const start = async () => {
    try {
        // Initialize database tables
        await initDB();

        const port = parseInt(process.env.PORT || '3000');
        const host = process.env.HOST || '0.0.0.0';

        await app.listen({ port, host });
        console.log(`Server running at http://${host}:${port}`);
    } catch (err) {
        app.log.error(err);
        process.exit(1);
    }
};

start();
