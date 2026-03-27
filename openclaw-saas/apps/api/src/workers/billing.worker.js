import { Worker, Queue } from 'bullmq';
import IORedis from 'ioredis';
import dotenv from 'dotenv';

import { sql } from '../db/index.js';
import { queueProvisioningJob, JOB_TYPES } from '../queue/index.js';
import dockerSwarm from '../services/docker-swarm.js';
import { getImageSpec } from '../config/image-registry.js';

dotenv.config();

// Redis connection for billing worker
const redisConnection = new IORedis({
    host: process.env.REDIS_HOST || 'redis',
    port: parseInt(process.env.REDIS_PORT || '6379'),
    password: process.env.REDIS_PASSWORD || undefined,
    maxRetriesPerRequest: null,
});

// Billing queue
const billingQueue = new Queue('billing', {
    connection: redisConnection,
});

/**
 * Charge all running instances and freeze those with no credits
 */
async function chargeRunningInstances() {
    const instances = await sql`
        SELECT i.id, i.user_id, i.last_billed_at, i.namespace, i.image_type
        FROM instances i
        WHERE i.status = 'running' AND i.last_billed_at IS NOT NULL
    `;

    console.log(`Billing cycle: charging ${instances.length} running instances`);

    for (const instance of instances) {
        try {
            const hoursElapsed = (Date.now() - new Date(instance.last_billed_at).getTime()) / 3600000;
            const costPerHour = getImageSpec(instance.image_type)?.costPerHour ?? 0.02;
            const charge = hoursElapsed * costPerHour;

            if (charge <= 0) continue;

            // Atomic deduction
            const [user] = await sql`
                UPDATE users SET credits = credits - ${charge}
                WHERE id = ${instance.user_id}
                RETURNING credits
            `;

            const newBalance = parseFloat(user.credits);

            // Update last_billed_at
            await sql`
                UPDATE instances SET last_billed_at = NOW()
                WHERE id = ${instance.id}
            `;

            // Record transaction
            await sql`
                INSERT INTO credit_transactions (user_id, instance_id, type, amount, balance_after, description)
                VALUES (${instance.user_id}, ${instance.id}, 'charge', ${-charge}, ${newBalance},
                    ${'Runtime charge: ' + hoursElapsed.toFixed(2) + 'h @ $' + costPerHour + '/hr'})
            `;

            // If balance depleted, queue suspend (not freeze)
            if (newBalance <= 0) {
                console.log(`User ${instance.user_id} out of credits, suspending instance ${instance.id}`);
                try {
                    await queueProvisioningJob(JOB_TYPES.SUSPEND_INSTANCE, {
                        type: JOB_TYPES.SUSPEND_INSTANCE,
                        instanceId: instance.id,
                    });
                } catch (qErr) {
                    console.error(`Failed to queue suspend for ${instance.id}:`, qErr.message);
                }
            }
        } catch (err) {
            console.error(`Billing error for instance ${instance.id}:`, err.message);
        }
    }
}

/**
 * Auto-delete instances suspended for more than 24 hours
 * Note: "frozen" = user manually stopped, "suspended" = system stopped due to no credits
 */
async function cleanupFrozenInstances() {
    const suspendedInstances = await sql`
        SELECT id, namespace, user_id
        FROM instances
        WHERE status = 'suspended' AND frozen_at < NOW() - INTERVAL '1 hour'
    `;

    if (suspendedInstances.length > 0) {
        console.log(`Cleanup: deleting ${suspendedInstances.length} suspended instances (>24h)`);
    }

    for (const instance of suspendedInstances) {
        try {
            await sql`
                UPDATE instances SET status = 'deleting' WHERE id = ${instance.id}
            `;
            await queueProvisioningJob(JOB_TYPES.DELETE_INSTANCE, {
                type: JOB_TYPES.DELETE_INSTANCE,
                instanceId: instance.id,
                namespace: instance.namespace,
                userId: instance.user_id,
            });
            console.log(`Queued auto-delete for suspended instance ${instance.id}`);
        } catch (err) {
            console.error(`Failed to queue auto-delete for ${instance.id}:`, err.message);
        }
    }
}


/**
 * Process a billing cycle job
 */
async function processBillingJob(job) {
    console.log(`Processing billing cycle at ${new Date().toISOString()}`);
    await chargeRunningInstances();
    await cleanupFrozenInstances();
    return { success: true };
}

// Create the billing worker
const billingWorker = new Worker(
    'billing',
    processBillingJob,
    {
        connection: redisConnection,
        concurrency: 1,
    }
);

billingWorker.on('completed', (job) => {
    console.log(`Billing cycle completed: ${job.id}`);
});

billingWorker.on('failed', (job, error) => {
    console.error(`Billing cycle failed:`, error.message);
});

billingWorker.on('error', (error) => {
    console.error('Billing worker error:', error);
});

/**
 * Start billing: set up repeatable job every 5 minutes
 */
export async function startBillingWorker() {
    // Remove any existing repeatable jobs to avoid duplicates
    const existing = await billingQueue.getRepeatableJobs();
    for (const job of existing) {
        await billingQueue.removeRepeatableByKey(job.key);
    }

    // Add repeatable billing cycle every 5 minutes
    await billingQueue.add('billing-cycle', {}, {
        repeat: { every: 300000 }, // 5 minutes
    });

    console.log('Billing worker started (5-min cycle)');
}

export { billingWorker, billingQueue };
