import crypto from 'node:crypto';
import sql from '../db/index.js';
import { getInstance, removeContainerById } from '../services/container.js';
import { LRUCache } from '../lib/lru-cache.js';

const {
    GOOGLE_CLIENT_ID,
    GOOGLE_CLIENT_SECRET,
    GOOGLE_IOS_CLIENT_ID,
    GOOGLE_REDIRECT_URI,
    FRONTEND_URL,
    COOKIE_DOMAIN,
} = process.env;

// Accepted audience values for Google ID token verification
const ACCEPTED_CLIENT_IDS = new Set(
    [GOOGLE_CLIENT_ID, GOOGLE_IOS_CLIENT_ID].filter(Boolean)
);

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_USERINFO_URL = 'https://www.googleapis.com/oauth2/v2/userinfo';
const SESSION_DAYS = 7;
const SESSION_CACHE_TTL_MS = 30_000; // 30 seconds

const sessionCache = new LRUCache(10_000);

// ── Helpers ──

function sessionCookieOpts() {
    const isProd = process.env.NODE_ENV === 'production';
    return {
        path: '/',
        httpOnly: true,
        secure: isProd,
        sameSite: 'lax',
        maxAge: SESSION_DAYS * 86400,
        ...(COOKIE_DOMAIN ? { domain: COOKIE_DOMAIN } : {}),
    };
}

async function createSession(userId) {
    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400 * 1000);
    await sql`
        INSERT INTO sessions (token, user_id, expires_at)
        VALUES (${token}, ${userId}, ${expiresAt})
    `;
    return token;
}

function getGoogleRedirectUri(request) {
    if (GOOGLE_REDIRECT_URI) {
        return GOOGLE_REDIRECT_URI;
    }

    const forwardedProto = request.headers['x-forwarded-proto']?.split(',')[0]?.trim();
    const forwardedHost = request.headers['x-forwarded-host']?.split(',')[0]?.trim();
    const host = forwardedHost || request.headers.host;
    const protocol = forwardedProto || (request.protocol || 'http');

    if (!host) {
        throw new Error('Unable to determine host for Google OAuth redirect URI');
    }

    return `${protocol}://${host}/api/auth/google/callback`;
}

// ── Auth middleware (runs on every request) ──

export async function authMiddleware(request) {
    request.userId = null;
    request.user = null;

    // Support both cookie and Bearer token auth
    let token = request.cookies?.session;
    if (!token) {
        const authHeader = request.headers.authorization;
        if (authHeader?.startsWith('Bearer ')) {
            token = authHeader.slice(7);
        }
    }
    if (!token) return;

    // Check session cache first
    const cached = sessionCache.get(token);
    if (cached && Date.now() - cached.ts < SESSION_CACHE_TTL_MS) {
        request.userId = cached.user.id;
        request.user = cached.user;
        return;
    }

    const [row] = await sql`
        SELECT u.id, u.email, u.name, u.avatar_url, u.credits, u.is_admin, u.is_subscribed, u.subdomain
        FROM sessions s
        JOIN users u ON u.id = s.user_id
        WHERE s.token = ${token} AND s.expires_at > NOW()
    `;

    if (row) {
        request.userId = row.id;
        request.user = row;
        sessionCache.set(token, { user: row, ts: Date.now() });
    } else {
        sessionCache.delete(token);
    }
}

export function invalidateSessionCache(token) {
    sessionCache.delete(token);
}

const GOOGLE_TOKENINFO_URL = 'https://oauth2.googleapis.com/tokeninfo';

// ── Routes ──

export default async function authRoutes(app) {
    // Native app auth: exchange Google ID token for session token
    app.post('/api/auth/google/token', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (request, reply) => {
        const { id_token } = request.body || {};
        if (!id_token) {
            return reply.status(400).send({ error: 'id_token is required' });
        }

        // Verify the ID token with Google
        const verifyRes = await fetch(`${GOOGLE_TOKENINFO_URL}?id_token=${encodeURIComponent(id_token)}`);
        if (!verifyRes.ok) {
            return reply.status(401).send({ error: 'Invalid Google ID token' });
        }

        const payload = await verifyRes.json();

        // Verify the token was issued for our app (web or iOS client ID)
        if (!ACCEPTED_CLIENT_IDS.has(payload.aud)) {
            return reply.status(401).send({ error: 'Token not issued for this application' });
        }

        if (!payload.email) {
            return reply.status(400).send({ error: 'No email in Google token' });
        }

        // Upsert user
        const [user] = await sql`
            INSERT INTO users (email, name, google_id, avatar_url)
            VALUES (${payload.email}, ${payload.name || ''}, ${payload.sub}, ${payload.picture || ''})
            ON CONFLICT (email) DO UPDATE SET
                name = EXCLUDED.name,
                google_id = EXCLUDED.google_id,
                avatar_url = EXCLUDED.avatar_url
            RETURNING id
        `;

        // Create session and return token directly (no cookie, no redirect)
        const sessionToken = await createSession(user.id);
        return { session_token: sessionToken };
    });

    // Start Google OAuth
    app.get('/api/auth/google', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (request, reply) => {
        const redirectUri = getGoogleRedirectUri(request);
        const state = crypto.randomBytes(16).toString('hex');
        reply.setCookie('oauth_state', state, {
            path: '/',
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: 'lax',
            maxAge: 600,
        });

        const params = new URLSearchParams({
            client_id: GOOGLE_CLIENT_ID,
            redirect_uri: redirectUri,
            response_type: 'code',
            scope: 'openid email profile',
            state,
        });

        return reply.redirect(`${GOOGLE_AUTH_URL}?${params}`);
    });

    // Google OAuth callback
    app.get('/api/auth/google/callback', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (request, reply) => {
        const redirectUri = getGoogleRedirectUri(request);
        const { code, state } = request.query;
        const savedState = request.cookies?.oauth_state;

        if (!state || state !== savedState) {
            return reply.status(400).send({ error: 'Invalid OAuth state' });
        }

        reply.clearCookie('oauth_state', { path: '/' });

        // Exchange code for tokens
        const tokenRes = await fetch(GOOGLE_TOKEN_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
                code,
                client_id: GOOGLE_CLIENT_ID,
                client_secret: GOOGLE_CLIENT_SECRET,
                redirect_uri: redirectUri,
                grant_type: 'authorization_code',
            }),
        });

        const tokens = await tokenRes.json();
        if (!tokens.access_token) {
            return reply.status(400).send({ error: 'Failed to get access token' });
        }

        // Fetch user info
        const userRes = await fetch(GOOGLE_USERINFO_URL, {
            headers: { Authorization: `Bearer ${tokens.access_token}` },
        });
        const profile = await userRes.json();

        if (!profile.email) {
            return reply.status(400).send({ error: 'No email from Google' });
        }

        // Upsert user
        const [user] = await sql`
            INSERT INTO users (email, name, google_id, avatar_url)
            VALUES (${profile.email}, ${profile.name || ''}, ${profile.id}, ${profile.picture || ''})
            ON CONFLICT (email) DO UPDATE SET
                name = EXCLUDED.name,
                google_id = EXCLUDED.google_id,
                avatar_url = EXCLUDED.avatar_url
            RETURNING id
        `;

        // Create session
        const sessionToken = await createSession(user.id);
        reply.setCookie('session', sessionToken, sessionCookieOpts());

        return reply.redirect(`${FRONTEND_URL}/chat`);
    });

    // Get current user
    app.get('/api/auth/me', async (request, reply) => {
        if (!request.userId) {
            return reply.status(401).send({ error: 'Not authenticated' });
        }
        return {
            id: request.user.id,
            email: request.user.email,
            name: request.user.name,
            avatar_url: request.user.avatar_url,
            credits: request.user.credits,
            is_admin: request.user.is_admin,
            is_subscribed: request.user.is_subscribed,
            subdomain: request.user.subdomain || null,
        };
    });

    // Logout
    app.post('/api/auth/logout', async (request, reply) => {
        // Support both cookie and Bearer token for logout
        let token = request.cookies?.session;
        if (!token) {
            const authHeader = request.headers.authorization;
            if (authHeader?.startsWith('Bearer ')) {
                token = authHeader.slice(7);
            }
        }
        if (token) {
            await sql`DELETE FROM sessions WHERE token = ${token}`;
            sessionCache.delete(token);
        }
        reply.clearCookie('session', { path: '/' });
        return { ok: true };
    });

    // Wipe user data but keep the user row (id, email, google_id, credits)
    // so they can't delete-and-re-signup to get fresh credits.
    app.post('/api/auth/delete-permanent', { config: { rateLimit: { max: 3, timeWindow: '1 minute' } } }, async (request, reply) => {
        if (!request.userId) {
            return reply.status(401).send({ error: 'Not authenticated' });
        }

        // Get container info before removing instance rows
        const instance = await getInstance(request.userId);

        // Remove sessions, instances, credit_transactions — but NOT the user row
        await sql`DELETE FROM sessions WHERE user_id = ${request.userId}`;
        await sql`DELETE FROM instances WHERE user_id = ${request.userId}`;
        await sql`DELETE FROM credit_transactions WHERE user_id = ${request.userId}`;

        // Clear personal info but keep id, email, google_id, credits
        await sql`UPDATE users SET name = '', avatar_url = '', subdomain = NULL WHERE id = ${request.userId}`;

        sessionCache.delete(request.cookies?.session);
        reply.clearCookie('session', { path: '/' });

        // Clean up the Docker container in the background
        if (instance?.container_id) {
            removeContainerById(instance.container_id, instance.docker_host).catch((err) => {
                console.error('[auth] failed to remove container after deleting user:', err.message);
            });
        }

        return { ok: true };
    });
}
