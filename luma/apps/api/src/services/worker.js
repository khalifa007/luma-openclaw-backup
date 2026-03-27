import { Worker } from 'bullmq';
import { getRedisConnection, getQueue } from './queue.js';
import {
    getInstance,
    createContainer,
    createPoolContainer,
    startSiteServer,
    waitForReady,
    removeContainerById,
} from './container.js';
import { checkNodeHealth, getDockerClient } from './nodes.js';
import {
    claimFromPool,
    getPoolDeficit,
    healthCheckPool,
    reapIdleContainers,
} from './pool.js';
import sql from '../db/index.js';

const POOL_REFILL_INTERVAL_MS = parseInt(process.env.POOL_REFILL_INTERVAL_MS || '10000', 10);
const POOL_HEALTH_INTERVAL_MS = parseInt(process.env.POOL_HEALTH_INTERVAL_MS || '30000', 10);
const POOL_REAP_INTERVAL_MS = parseInt(process.env.POOL_REAP_INTERVAL_MS || '300000', 10);
const WORKER_CONCURRENCY = parseInt(process.env.WORKER_CONCURRENCY || '3', 10);
const POOL_READY_TIMEOUT_MS = parseInt(process.env.POOL_READY_TIMEOUT_MS || '180000', 10);

async function handleProvisionUser(job) {
    const { userId } = job.data;

    // Check if user already has an instance
    const existing = await getInstance(userId);
    if (existing && existing.status === 'running') {
        await job.updateProgress({ phase: 'ready' });
        return { status: 'already-running', instanceId: existing.id };
    }

    // Attempt to claim from pool
    await job.updateProgress({ phase: 'claiming' });
    const claimed = await claimFromPool(userId);
    if (claimed) {
        // Ensure site server is running on the claimed pool container
        try {
            const docker = getDockerClient(claimed.docker_host);
            const claimedContainer = docker.getContainer(claimed.container_id);
            await startSiteServer(claimedContainer, claimed.container_name);
        } catch {}

        const ready = await waitForReady(claimed, 30_000);
        if (ready) {
            await job.updateProgress({ phase: 'ready' });
            return { status: 'claimed', instanceId: claimed.id };
        }
        // Claimed but not ready — remove and fall through to create
        console.log(`[worker] claimed pool container ${claimed.container_name} not ready, removing`);
        if (claimed.container_id) {
            await removeContainerById(claimed.container_id, claimed.docker_host);
        }
        await sql`DELETE FROM instances WHERE id = ${claimed.id}`;
    }

    // Fallback: create container inline
    await job.updateProgress({ phase: 'creating' });
    const instance = await createContainer(userId);
    await job.updateProgress({ phase: 'starting-gateway' });
    const ready = await waitForReady(instance, POOL_READY_TIMEOUT_MS);
    if (!ready) {
        throw new Error(`Container ${instance.container_name} did not become ready in time`);
    }
    await job.updateProgress({ phase: 'ready' });
    return { status: 'created', instanceId: instance.id };
}

async function handleRefillPool() {
    await checkNodeHealth();
    const deficit = await getPoolDeficit();
    if (deficit <= 0) return { created: 0 };

    let created = 0;
    // Create containers sequentially to avoid Docker socket contention.
    // Don't wait for readiness — the container boots in the background.
    // The health check job handles marking unhealthy containers later.
    for (let i = 0; i < deficit; i++) {
        try {
            await createPoolContainer();
            created++;
        } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            console.error(`[worker] failed to create pool container: ${message}`);
        }
    }

    return { deficit, created };
}

async function handleHealthCheck() {
    await healthCheckPool();
}

async function handleReapIdle() {
    await reapIdleContainers();
    // Clean up stale pending responses older than 1 hour
    await sql`DELETE FROM pending_responses WHERE created_at < NOW() - INTERVAL '1 hour'`;
}

const jobHandlers = {
    'provision-user': handleProvisionUser,
    'refill-pool': handleRefillPool,
    'health-check': handleHealthCheck,
    'reap-idle': handleReapIdle,
};

/**
 * Start the BullMQ worker and schedule repeatable jobs.
 * Returns the Worker instance for graceful shutdown.
 */
export async function startWorker() {
    const queue = getQueue();

    // Schedule repeatable jobs (upserts — safe to call on every boot)
    await queue.add('refill-pool', {}, {
        repeat: { every: POOL_REFILL_INTERVAL_MS },
        jobId: 'refill-pool-repeatable',
    });
    await queue.add('health-check', {}, {
        repeat: { every: POOL_HEALTH_INTERVAL_MS },
        jobId: 'health-check-repeatable',
    });
    await queue.add('reap-idle', {}, {
        repeat: { every: POOL_REAP_INTERVAL_MS },
        jobId: 'reap-idle-repeatable',
    });

    const worker = new Worker(
        'container-lifecycle',
        async (job) => {
            const handler = jobHandlers[job.name];
            if (!handler) {
                throw new Error(`Unknown job type: ${job.name}`);
            }
            return handler(job);
        },
        {
            connection: getRedisConnection(),
            concurrency: WORKER_CONCURRENCY,
        },
    );

    worker.on('failed', (job, err) => {
        console.error(`[worker] job ${job?.name}(${job?.id}) failed:`, err.message);
    });

    worker.on('completed', (job, result) => {
        // Only log non-repeatable or interesting results
        if (job.name === 'provision-user' || (result && result.created > 0)) {
            console.log(`[worker] job ${job.name}(${job.id}) completed:`, result);
        }
    });

    console.log(`[worker] started with concurrency=${WORKER_CONCURRENCY}`);
    return worker;
}
