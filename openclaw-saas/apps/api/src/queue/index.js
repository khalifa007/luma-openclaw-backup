import { Queue } from 'bullmq';
import IORedis from 'ioredis';
import dotenv from 'dotenv';

dotenv.config();

// Redis connection for BullMQ
export const redisConnection = new IORedis({
    host: process.env.REDIS_HOST || 'redis',
    port: parseInt(process.env.REDIS_PORT || '6379'),
    password: process.env.REDIS_PASSWORD || undefined,
    maxRetriesPerRequest: null, // Required for BullMQ
});

// Provisioning queue for creating/deleting user environments
export const provisioningQueue = new Queue('provisioning', {
    connection: redisConnection,
    defaultJobOptions: {
        attempts: 3,
        backoff: {
            type: 'exponential',
            delay: 5000, // 5 seconds initial delay
        },
        removeOnComplete: {
            age: 86400, // Keep completed jobs for 24 hours
            count: 100,  // Keep last 100 completed jobs
        },
        removeOnFail: {
            age: 604800, // Keep failed jobs for 7 days
        },
    },
});

// Job types
export const JOB_TYPES = {
    CREATE_INSTANCE: 'create-instance',
    DELETE_INSTANCE: 'delete-instance',
    FREEZE_INSTANCE: 'freeze-instance',
    UNFREEZE_INSTANCE: 'unfreeze-instance',
    SUSPEND_INSTANCE: 'suspend-instance',
};

// Helper function to add a provisioning job
export async function queueProvisioningJob(type, data) {
    // Use a unique suffix so retries don't collide with previous failed jobs.
    // BullMQ silently ignores duplicate jobIds, which caused retries to be no-ops.
    const jobId = `${type}-${data.instanceId}-${Date.now()}`;
    
    const job = await provisioningQueue.add(type, data, {
        jobId,
    });
    
    console.log(`Queued ${type} job: ${job.id}`);
    return job;
}

export default provisioningQueue;
