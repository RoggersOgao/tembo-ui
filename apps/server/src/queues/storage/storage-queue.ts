// queues/storage/storage-queue.ts
//
// Work on buckets that should not keep a request waiting. Done by workers/storage.worker.ts.

import { Queue } from 'bullmq';
import { queueConnection } from '../redis-connection';

export interface StorageJobs {
    /** Count a bucket again, after its files changed. */
    usage: { bucketId: string };
    /** Delete every file in a bucket, older versions too. */
    empty: { bucketId: string };
    /** Count every bucket, and clear away uploads nobody finished. */
    sweep: Record<string, never>;
}

export const storageQueue = new Queue('storage', {
    connection: queueConnection,
    defaultJobOptions: {
        attempts: 5,
        backoff: { type: 'exponential', delay: 1000 },
        removeOnComplete: 200,
        removeOnFail: 1000,
    },
});

/** Asks for a recount. Many changes close together (a folder being uploaded) end in one count, a second after the last. */
export const recountBucket = (bucketId: string) =>
    storageQueue.add('usage', { bucketId } satisfies StorageJobs['usage'], {
        delay: 1000,
        deduplication: { id: `usage-${bucketId}`, ttl: 1000, extend: true, replace: true },
    });

export const emptyBucket = (bucketId: string) =>
    storageQueue.add('empty', { bucketId } satisfies StorageJobs['empty'], { deduplication: { id: `empty-${bucketId}` } });

export const scheduleSweep = () => storageQueue.upsertJobScheduler('sweep', { every: 6 * 60 * 60 * 1000 }, { name: 'sweep', data: {} });
