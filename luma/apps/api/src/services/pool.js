import sql from '../db/index.js';
import {
    createPoolContainer,
    checkContainerReady,
    removeContainerById,
} from './container.js';

const POOL_SIZE = parseInt(process.env.POOL_SIZE || '3', 10);
const FREE_IDLE_TIMEOUT_MS = parseInt(process.env.IDLE_TIMEOUT_MS || '86400000', 10); // 24 hours

/**
 * Atomically claim a warm pool container for a user.
 * Uses SELECT FOR UPDATE SKIP LOCKED for safe concurrent access.
 * Only claims containers that have passed at least one health check
 * (last_health_check_at IS NOT NULL), ensuring they are actually ready.
 * Falls back to any warm container if none have been health-checked yet.
 */
export async function claimFromPool(userId) {
    // Prefer containers that have been health-checked (proven ready)
    let [claimed] = await sql`
        UPDATE instances
        SET user_id = ${userId},
            pool_status = 'claimed',
            claimed_at = NOW(),
            last_active_at = NOW()
        WHERE id = (
            SELECT id FROM instances
            WHERE pool_status = 'warm'
              AND user_id IS NULL
              AND status = 'running'
              AND last_health_check_at IS NOT NULL
            ORDER BY created_at ASC
            LIMIT 1
            FOR UPDATE SKIP LOCKED
        )
        RETURNING *
    `;

    // Fallback: claim any warm container (may still be booting)
    if (!claimed) {
        [claimed] = await sql`
            UPDATE instances
            SET user_id = ${userId},
                pool_status = 'claimed',
                claimed_at = NOW(),
                last_active_at = NOW()
            WHERE id = (
                SELECT id FROM instances
                WHERE pool_status = 'warm'
                  AND user_id IS NULL
                  AND status = 'running'
                ORDER BY created_at ASC
                LIMIT 1
                FOR UPDATE SKIP LOCKED
            )
            RETURNING *
        `;
    }

    return claimed || null;
}

/**
 * How many warm containers need to be created to meet POOL_SIZE.
 */
export async function getPoolDeficit() {
    const [{ count }] = await sql`
        SELECT COUNT(*)::int AS count FROM instances
        WHERE pool_status = 'warm' AND user_id IS NULL
    `;
    return Math.max(0, POOL_SIZE - count);
}

/**
 * Health-check all warm pool containers. Remove unhealthy ones.
 * Skips containers created less than 90s ago (still booting).
 */
export async function healthCheckPool() {
    const warmContainers = await sql`
        SELECT * FROM instances
        WHERE pool_status = 'warm' AND user_id IS NULL AND status = 'running'
          AND created_at < NOW() - INTERVAL '90 seconds'
    `;

    let removed = 0;
    for (const instance of warmContainers) {
        const probe = await checkContainerReady(instance, 5000);
        await sql`UPDATE instances SET last_health_check_at = NOW() WHERE id = ${instance.id}`;

        if (!probe.ready) {
            console.log(`[pool] removing unhealthy pool container ${instance.container_name}: ${probe.reason}`);
            if (instance.container_id) {
                await removeContainerById(instance.container_id, instance.docker_host);
            }
            await sql`DELETE FROM instances WHERE id = ${instance.id}`;
            removed++;
        }
    }

    if (removed > 0) {
        console.log(`[pool] health-check removed ${removed} unhealthy containers`);
    }
}

/**
 * Stop and remove containers idle longer than FREE_IDLE_TIMEOUT_MS.
 * Subscribed users' containers are never reaped.
 */
export async function reapIdleContainers() {
    const idleInstances = await sql`
        SELECT i.* FROM instances i
        JOIN users u ON u.id = i.user_id
        WHERE i.user_id IS NOT NULL
          AND i.pool_status = 'claimed'
          AND i.status = 'running'
          AND u.is_subscribed = FALSE
          AND i.last_active_at < NOW() - ${FREE_IDLE_TIMEOUT_MS + ' milliseconds'}::interval
    `;

    for (const instance of idleInstances) {
        console.log(`[pool] reaping idle container ${instance.container_name} for user ${instance.user_id}`);
        if (instance.container_id) {
            await removeContainerById(instance.container_id, instance.docker_host);
        }
        await sql`DELETE FROM instances WHERE id = ${instance.id}`;
    }

    if (idleInstances.length > 0) {
        console.log(`[pool] reaped ${idleInstances.length} idle containers`);
    }
}

/**
 * Return pool statistics for observability.
 */
export async function getPoolStats() {
    const rows = await sql`
        SELECT pool_status, COUNT(*)::int AS count FROM instances GROUP BY pool_status
    `;
    const stats = { warm: 0, claimed: 0, total: 0 };
    for (const row of rows) {
        stats[row.pool_status] = row.count;
        stats.total += row.count;
    }
    return stats;
}

export { POOL_SIZE };
