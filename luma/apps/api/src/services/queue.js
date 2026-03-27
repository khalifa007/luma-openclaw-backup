import { Queue, QueueEvents } from 'bullmq';
import IORedis from 'ioredis';

const REDIS_URL = process.env.REDIS_URL || 'redis://localhost:6379';

let connection;

export function getRedisConnection() {
    if (!connection) {
        connection = new IORedis(REDIS_URL, {
            maxRetriesPerRequest: null, // BullMQ requirement
        });
    }
    return connection;
}

let queue;

export function getQueue() {
    if (!queue) {
        queue = new Queue('container-lifecycle', {
            connection: getRedisConnection(),
            defaultJobOptions: {
                attempts: 3,
                backoff: { type: 'exponential', delay: 2000 },
                removeOnComplete: { age: 3600 },   // 1 hour
                removeOnFail: { age: 86400 },       // 24 hours
            },
        });
    }
    return queue;
}

let queueEvents;

export function getQueueEvents() {
    if (!queueEvents) {
        queueEvents = new QueueEvents('container-lifecycle', {
            connection: getRedisConnection(),
        });
    }
    return queueEvents;
}
