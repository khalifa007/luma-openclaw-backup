const frontendUrl = (process.env.FRONTEND_URL || 'http://localhost:3001').trim();
const extraOrigins = (process.env.CORS_ORIGINS || '')
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
const allowedOrigins = new Set([frontendUrl, ...extraOrigins]);

export function isAllowedOrigin(origin) {
    if (!origin) return true;
    return allowedOrigins.has(origin);
}
