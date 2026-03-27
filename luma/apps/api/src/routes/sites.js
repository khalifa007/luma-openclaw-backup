import sql from '../db/index.js';

/**
 * Validate that an IP address belongs to a private/Docker overlay range.
 * Rejects loopback, link-local, and public IPs to prevent SSRF.
 */
function isDockerOverlayIp(ip) {
    if (!ip || typeof ip !== 'string') return false;
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some(p => isNaN(p) || p < 0 || p > 255)) return false;
    // 10.0.0.0/8 (Docker overlay default)
    if (parts[0] === 10) return true;
    // 172.16.0.0/12 (Docker bridge default)
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    // 192.168.0.0/16
    if (parts[0] === 192 && parts[1] === 168) return true;
    return false;
}

const SUBDOMAIN_RE = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
const MIN_LENGTH = 3;
const BLOCKLIST = new Set([
    'api', 'www', 'mail', 'admin', 'app', 'chat',
    'login', 'static', 'cdn', 'status', 'ns1', 'ns2',
]);

// Hosts that should NOT be treated as subdomain site requests
const RESERVED_HOSTS = new Set(['luma.om', 'api.luma.om', 'www.luma.om']);

// In-memory subdomain→{userId, containerIp, status, ts} cache (30s TTL)
const subdomainCache = new Map();
const CACHE_TTL_MS = 30_000;

function escapeHtml(str) {
    return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function errorPage(title, message) {
    const safeTitle = escapeHtml(title);
    const safeMessage = escapeHtml(message);
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${safeTitle}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; background: #fafafa; color: #333; }
  .box { text-align: center; max-width: 420px; padding: 2rem; }
  h1 { font-size: 1.5rem; margin-bottom: 0.5rem; }
  p { color: #666; font-size: 0.95rem; }
</style>
</head>
<body>
<div class="box">
  <h1>${safeTitle}</h1>
  <p>${safeMessage}</p>
</div>
</body>
</html>`;
}

async function lookupSubdomain(subdomain) {
    const cached = subdomainCache.get(subdomain);
    if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
        return cached;
    }

    const [row] = await sql`
        SELECT u.id AS user_id, i.container_ip, i.status, i.docker_host
        FROM users u
        LEFT JOIN instances i ON i.user_id = u.id
        WHERE u.subdomain = ${subdomain}
    `;

    if (!row) {
        subdomainCache.delete(subdomain);
        return null;
    }

    const entry = {
        userId: row.user_id,
        containerIp: row.container_ip,
        status: row.status,
        dockerHost: row.docker_host,
        ts: Date.now(),
    };
    subdomainCache.set(subdomain, entry);
    return entry;
}

/**
 * Fastify onRequest hook: intercepts *.luma.om requests and proxies
 * to the user's container static file server on port 8080.
 */
export async function handleSiteProxy(request, reply) {
    const host = (request.headers.host || '').split(':')[0].toLowerCase();

    // Only handle *.luma.om subdomains
    if (!host.endsWith('.luma.om') || RESERVED_HOSTS.has(host)) {
        return; // continue to normal routing
    }

    const subdomain = host.slice(0, -('.luma.om'.length));
    if (!subdomain || !SUBDOMAIN_RE.test(subdomain)) {
        reply.status(404).type('text/html').send(
            errorPage('Not Found', 'This site does not exist.')
        );
        return reply;
    }

    const entry = await lookupSubdomain(subdomain);

    if (!entry) {
        reply.status(404).type('text/html').send(
            errorPage('Not Found', 'This site does not exist.')
        );
        return reply;
    }

    if (!entry.containerIp || entry.status !== 'running') {
        reply.status(503).type('text/html').send(
            errorPage('Site Offline', 'This site is currently offline. The owner\'s container is not running.')
        );
        return reply;
    }

    if (!isDockerOverlayIp(entry.containerIp)) {
        console.error(`[sites] SSRF blocked: containerIp=${entry.containerIp} for subdomain=${subdomain}`);
        reply.status(502).type('text/html').send(
            errorPage('Bad Gateway', 'Could not reach the site server.')
        );
        return reply;
    }

    // Only allow safe read-only methods for static sites
    if (request.method !== 'GET' && request.method !== 'HEAD') {
        reply.status(405).type('text/html').send(
            errorPage('Method Not Allowed', 'Only GET requests are supported.')
        );
        return reply;
    }

    // Sanitize the path: strip query/fragment, decode, block traversal
    let reqPath;
    try {
        const parsed = new URL(request.url, 'http://localhost');
        reqPath = decodeURIComponent(parsed.pathname);
    } catch {
        reqPath = '/';
    }
    if (reqPath.includes('..') || reqPath.includes('\0')) {
        reply.status(400).type('text/html').send(
            errorPage('Bad Request', 'Invalid path.')
        );
        return reply;
    }

    const targetUrl = `http://${entry.containerIp}:8080${reqPath}`;

    try {
        const proxyRes = await fetch(targetUrl, {
            method: request.method,
            headers: {
                // Forward standard headers but NOT cookies (security)
                'Accept': request.headers.accept || '*/*',
                'Accept-Encoding': request.headers['accept-encoding'] || '',
                'User-Agent': request.headers['user-agent'] || '',
            },
            redirect: 'manual',
            signal: AbortSignal.timeout(10_000),
        });

        reply.status(proxyRes.status);

        // Security headers — prevent clickjacking, MIME sniffing, isolate origin
        reply.header('X-Frame-Options', 'SAMEORIGIN');
        reply.header('X-Content-Type-Options', 'nosniff');
        reply.header('Referrer-Policy', 'strict-origin-when-cross-origin');
        reply.header('X-Robots-Tag', 'noindex');

        // Forward only safe response headers
        for (const [key, value] of proxyRes.headers.entries()) {
            const lower = key.toLowerCase();
            if (lower === 'content-type' || lower === 'content-length' ||
                lower === 'cache-control' || lower === 'etag' ||
                lower === 'last-modified') {
                reply.header(key, value);
            }
        }

        if (proxyRes.body) {
            reply.send(proxyRes.body);
        } else {
            const body = await proxyRes.text();
            reply.send(body);
        }
    } catch (err) {
        const message = err instanceof Error ? err.message : 'unknown';
        console.error(`[sites] proxy error for ${subdomain}.luma.om${reqPath}: ${message}`);
        reply.status(502).type('text/html').send(
            errorPage('Bad Gateway', 'Could not reach the site server.')
        );
    }

    return reply;
}

// ── Routes ──

export default async function siteRoutes(app) {
    // Get current subdomain
    app.get('/api/site/subdomain', async (request, reply) => {
        if (!request.userId) {
            return reply.status(401).send({ error: 'Not authenticated' });
        }

        const [row] = await sql`SELECT subdomain FROM users WHERE id = ${request.userId}`;
        return { subdomain: row?.subdomain || null };
    });

    // Claim or change subdomain
    app.put('/api/site/subdomain', async (request, reply) => {
        if (!request.userId) {
            return reply.status(401).send({ error: 'Not authenticated' });
        }

        const { subdomain } = request.body || {};
        if (!subdomain || typeof subdomain !== 'string') {
            return reply.status(400).send({ error: 'subdomain is required' });
        }

        const normalized = subdomain.toLowerCase().trim();

        if (normalized.length < MIN_LENGTH) {
            return reply.status(400).send({ error: `Subdomain must be at least ${MIN_LENGTH} characters` });
        }

        if (!SUBDOMAIN_RE.test(normalized)) {
            return reply.status(400).send({ error: 'Subdomain may only contain lowercase letters, numbers, and hyphens' });
        }

        if (BLOCKLIST.has(normalized)) {
            return reply.status(400).send({ error: 'This subdomain is reserved' });
        }

        try {
            // Invalidate cache for old subdomain before changing
            const [current] = await sql`SELECT subdomain FROM users WHERE id = ${request.userId}`;
            if (current?.subdomain) {
                subdomainCache.delete(current.subdomain);
            }

            await sql`UPDATE users SET subdomain = ${normalized} WHERE id = ${request.userId}`;
            subdomainCache.delete(normalized);
            return { subdomain: normalized };
        } catch (err) {
            // Unique constraint violation → already taken
            if (err?.code === '23505') {
                return reply.status(409).send({ error: 'This subdomain is already taken' });
            }
            throw err;
        }
    });

    // Release subdomain
    app.delete('/api/site/subdomain', async (request, reply) => {
        if (!request.userId) {
            return reply.status(401).send({ error: 'Not authenticated' });
        }

        const [row] = await sql`SELECT subdomain FROM users WHERE id = ${request.userId}`;
        if (row?.subdomain) {
            subdomainCache.delete(row.subdomain);
        }

        await sql`UPDATE users SET subdomain = NULL WHERE id = ${request.userId}`;
        return { subdomain: null };
    });
}
