import { sql } from '../db/index.js';
import crypto from 'crypto';

// Session duration: 7 days
const SESSION_DURATION_MS = 7 * 24 * 60 * 60 * 1000;

// Cookie options - shared across all cookie operations
const isProduction = process.env.NODE_ENV === 'production';
const COOKIE_DOMAIN = process.env.COOKIE_DOMAIN || undefined; // e.g. '.luma.om'

function sessionCookieOpts(maxAge) {
    return {
        httpOnly: true,
        secure: isProduction,
        sameSite: 'lax',
        domain: COOKIE_DOMAIN,
        maxAge,
        path: '/',
    };
}

function clearCookieOpts() {
    return {
        httpOnly: true,
        secure: isProduction,
        sameSite: 'lax',
        domain: COOKIE_DOMAIN,
        path: '/',
    };
}

export async function authRoutes(app) {

    // Get Google OAuth URL
    app.get('/api/auth/google', async (request, reply) => {
        const clientId = process.env.GOOGLE_CLIENT_ID;
        const redirectUri = process.env.GOOGLE_REDIRECT_URI || 'http://localhost:3000/api/auth/google/callback';

        if (!clientId) {
            return reply.status(500).send({ error: 'Google OAuth not configured' });
        }

        const state = crypto.randomBytes(16).toString('hex');

        // Store state in cookie for CSRF protection
        reply.setCookie('oauth_state', state, sessionCookieOpts(600));

        const params = new URLSearchParams({
            client_id: clientId,
            redirect_uri: redirectUri,
            response_type: 'code',
            scope: 'openid email profile',
            state,
            access_type: 'offline',
            prompt: 'consent',
        });

        const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?${params}`;

        return reply.redirect(authUrl);
    });

    // Google OAuth callback
    app.get('/api/auth/google/callback', async (request, reply) => {
        const { code, state, error } = request.query;
        const storedState = request.cookies.oauth_state;

        // Clear state cookie
        reply.clearCookie('oauth_state', clearCookieOpts());

        if (error) {
            return reply.redirect(`${process.env.FRONTEND_URL || 'http://localhost:3001'}/login?error=${error}`);
        }

        if (!state || state !== storedState) {
            return reply.redirect(`${process.env.FRONTEND_URL || 'http://localhost:3001'}/login?error=invalid_state`);
        }

        if (!code) {
            return reply.redirect(`${process.env.FRONTEND_URL || 'http://localhost:3001'}/login?error=no_code`);
        }

        try {
            // Exchange code for tokens
            const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                body: new URLSearchParams({
                    code,
                    client_id: process.env.GOOGLE_CLIENT_ID,
                    client_secret: process.env.GOOGLE_CLIENT_SECRET,
                    redirect_uri: process.env.GOOGLE_REDIRECT_URI || 'http://localhost:3000/api/auth/google/callback',
                    grant_type: 'authorization_code',
                }),
            });

            const tokens = await tokenResponse.json();

            if (tokens.error) {
                console.error('Token exchange error:', tokens);
                return reply.redirect(`${process.env.FRONTEND_URL || 'http://localhost:3001'}/login?error=token_error`);
            }

            // Get user info
            const userInfoResponse = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
                headers: { Authorization: `Bearer ${tokens.access_token}` },
            });

            const userInfo = await userInfoResponse.json();

            // Create or update user
            const [user] = await sql`
                INSERT INTO users (email, name, google_id, avatar_url)
                VALUES (${userInfo.email}, ${userInfo.name}, ${userInfo.id}, ${userInfo.picture})
                ON CONFLICT (email) DO UPDATE SET
                    name = EXCLUDED.name,
                    google_id = EXCLUDED.google_id,
                    avatar_url = EXCLUDED.avatar_url
                RETURNING id, email, name, avatar_url
            `;

            // Create session token
            const sessionToken = crypto.randomBytes(32).toString('hex');
            const expiresAt = new Date(Date.now() + SESSION_DURATION_MS);

            // Store session (we'll add a sessions table)
            await sql`
                INSERT INTO sessions (token, user_id, expires_at)
                VALUES (${sessionToken}, ${user.id}, ${expiresAt})
            `;

            // Set session cookie
            reply.setCookie('session', sessionToken, sessionCookieOpts(SESSION_DURATION_MS / 1000));

            // Redirect to dashboard
            return reply.redirect(`${process.env.FRONTEND_URL || 'http://localhost:3001'}/dashboard`);

        } catch (err) {
            console.error('OAuth callback error:', err);
            return reply.redirect(`${process.env.FRONTEND_URL || 'http://localhost:3001'}/login?error=server_error`);
        }
    });

    // Get current user
    app.get('/api/auth/me', async (request, reply) => {
        const sessionToken = request.cookies.session;

        if (!sessionToken) {
            return reply.status(401).send({ error: 'Not authenticated' });
        }

        const [session] = await sql`
            SELECT s.user_id, s.expires_at, u.id, u.email, u.name, u.avatar_url, u.credits
            FROM sessions s
            JOIN users u ON s.user_id = u.id
            WHERE s.token = ${sessionToken} AND s.expires_at > NOW()
        `;

        if (!session) {
            reply.clearCookie('session', clearCookieOpts());
            return reply.status(401).send({ error: 'Session expired' });
        }

        return {
            user: {
                id: session.id,
                email: session.email,
                name: session.name,
                avatarUrl: session.avatar_url,
                credits: parseFloat(session.credits),
            }
        };
    });

    // Logout
    app.post('/api/auth/logout', async (request, reply) => {
        const sessionToken = request.cookies.session;

        if (sessionToken) {
            await sql`DELETE FROM sessions WHERE token = ${sessionToken}`;
            reply.clearCookie('session', clearCookieOpts());
        }

        return { success: true };
    });

    // Dev-only: Login as demo user (for testing without Google OAuth)
    if (process.env.NODE_ENV !== 'production') {
        app.post('/api/auth/demo', async (request, reply) => {
            // Create or get demo user
            const [user] = await sql`
                INSERT INTO users (email, name)
                VALUES ('demo@openclaw.ai', 'Demo User')
                ON CONFLICT (email) DO UPDATE SET name = 'Demo User'
                RETURNING id, email, name, avatar_url
            `;

            // Create session
            const sessionToken = crypto.randomBytes(32).toString('hex');
            const expiresAt = new Date(Date.now() + SESSION_DURATION_MS);

            await sql`
                INSERT INTO sessions (token, user_id, expires_at)
                VALUES (${sessionToken}, ${user.id}, ${expiresAt})
            `;

            reply.setCookie('session', sessionToken, sessionCookieOpts(SESSION_DURATION_MS / 1000));

            return {
                success: true,
                user: {
                    id: user.id,
                    email: user.email,
                    name: user.name,
                    avatarUrl: user.avatar_url,
                }
            };
        });
    }
}

// Auth middleware - adds user to request if authenticated
export async function authMiddleware(request, reply) {
    const sessionToken = request.cookies?.session;

    if (!sessionToken) {
        request.userId = null;
        request.user = null;
        return;
    }

    const [session] = await sql`
        SELECT s.user_id, u.id, u.email, u.name, u.avatar_url, u.credits
        FROM sessions s
        JOIN users u ON s.user_id = u.id
        WHERE s.token = ${sessionToken} AND s.expires_at > NOW()
    `;

    if (session) {
        request.userId = session.id;
        request.user = {
            id: session.id,
            email: session.email,
            name: session.name,
            avatarUrl: session.avatar_url,
            credits: parseFloat(session.credits),
        };
    } else {
        request.userId = null;
        request.user = null;
    }
}

// Require auth middleware - returns 401 if not authenticated
export async function requireAuth(request, reply) {
    await authMiddleware(request, reply);

    if (!request.userId) {
        return reply.status(401).send({ error: 'Authentication required' });
    }
}

// Require admin middleware - returns 403 if user is not admin
export async function requireAdmin(request, reply) {
    await authMiddleware(request, reply);

    if (!request.userId) {
        return reply.status(401).send({ error: 'Authentication required' });
    }

    // Check if user is admin
    const [user] = await sql`
        SELECT is_admin FROM users WHERE id = ${request.userId}
    `;

    if (!user || !user.is_admin) {
        return reply.status(403).send({ error: 'Admin access required' });
    }
}
