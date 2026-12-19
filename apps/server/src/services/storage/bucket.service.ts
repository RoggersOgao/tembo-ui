// services/storage/bucket.service.ts
//
// Buckets. The engine knows a bucket's name and its files; who owns it, its limits and its usage figures are here.

import { db, Prisma } from '@repo/database';
import { logger } from '@intellisirn/logger';

import cacheService from '../../cache/cache.service';
import { recountBucket } from '../../queues/storage/storage-queue';
import { emitToUser } from '../../sockets/ws-server';
import { badRequest, conflict, notFound } from '../../utils/http-error';
import { engine, type CorsRule, type DefaultEncryption, type Notification } from './engine';

export interface SettingsChange {
    versioning?: boolean;
    publicRead?: boolean;
    deleteFilesAfter?: number;
    deleteVersionsAfter?: number;
    moveAfter?: { days: number; storageClass: string } | null;
    cors?: CorsRule[] | null;
    website?: { index: string; error: string | null } | null;
    notifications?: Notification[];
    defaultEncryption?: DefaultEncryption;
    copyTo?: string | null;
}

const GB = 1024 ** 3;
const MAX_BUCKETS = 100;
const NAME = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;

const FIELDS = {
    id: true, name: true, userId: true, max_size_gb: true, object_limit: true,
    object_count: true, total_size: true, created_at: true, updated_at: true,
} satisfies Prisma.BucketSelect;
type Row = Prisma.BucketGetPayload<{ select: typeof FIELDS }>;

/** A bucket as the API shows it. Sizes are plain numbers of bytes: JSON has no BigInt. */
const view = (b: Row) => ({
    id: b.id,
    name: b.name,
    objectCount: b.object_count,
    sizeBytes: Number(b.total_size),
    maxSizeGb: b.max_size_gb,
    objectLimit: b.object_limit,
    createdAt: b.created_at,
    updatedAt: b.updated_at,
});

const overviewKey = (userId: string) => `overview:${userId}`;

/** The bucket backups are kept in: this server's own, never anybody's to create or see. */
export const BACKUPS_BUCKET = 'tembo-dashboard-backups';

export class BucketService {
    static async list(userId: string) {
        return (await db.bucket.findMany({ where: { userId }, select: FIELDS, orderBy: { created_at: 'desc' } })).map(view);
    }

    /** The bucket, if it is this person's. Somebody else's is "not found": its existence is not their business. */
    static async own(userId: string, id: string): Promise<Row> {
        const bucket = await db.bucket.findFirst({ where: { id, userId }, select: FIELDS });
        if (!bucket) throw notFound('Bucket');
        return bucket;
    }

    static get = async (userId: string, id: string) => view(await this.own(userId, id));

    static async create(userId: string, input: { name: string; maxSizeGb?: number }) {
        const name = input.name.trim();
        // The dashboard's own: where backups are kept
        if (name === BACKUPS_BUCKET) throw conflict('This bucket name is already taken', 'name');
        if (!NAME.test(name) || name.includes('..')) {
            throw badRequest('Use 3 to 63 lowercase letters, numbers, dots and hyphens, starting and ending with a letter or number', 'name');
        }
        if ((await db.bucket.count({ where: { userId } })) >= MAX_BUCKETS) throw badRequest(`You can have up to ${MAX_BUCKETS} buckets`);

        // Our row first: its unique name settles two people asking for the same one at once
        let bucket: Row;
        try {
            bucket = await db.bucket.create({ data: { name, userId, max_size_gb: input.maxSizeGb }, select: FIELDS });
        } catch (error) {
            if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
                throw conflict('This bucket name is already taken', 'name');
            }
            throw error;
        }
        try {
            await engine.createBucket(name);
        } catch (error) {
            await db.bucket.delete({ where: { id: bucket.id } });
            throw error;
        }
        await this.changed(userId, bucket.id);
        return view(bucket);
    }

    static async update(userId: string, id: string, input: { maxSizeGb?: number; objectLimit?: number }) {
        const before = await this.own(userId, id);
        if (input.maxSizeGb !== undefined && input.maxSizeGb * GB < Number(before.total_size)) {
            throw badRequest('This bucket already holds more than that', 'maxSizeGb');
        }
        if (input.objectLimit !== undefined && input.objectLimit < before.object_count) {
            throw badRequest('This bucket already holds more files than that', 'objectLimit');
        }
        const bucket = await db.bucket.update({
            where: { id },
            data: { max_size_gb: input.maxSizeGb, object_limit: input.objectLimit },
            select: FIELDS,
        });
        await this.changed(userId, id);
        return view(bucket);
    }

    static async remove(userId: string, id: string) {
        const bucket = await this.own(userId, id);
        await engine.deleteBucket(bucket.name);
        await db.bucket.delete({ where: { id } });
        await this.changed(userId, id);
        return view(bucket);
    }

    static async settings(userId: string, id: string) {
        const bucket = await this.own(userId, id);
        return this.inEngine(bucket, () => this.withHealth(bucket.name));
    }

    private static async withHealth(name: string) {
        const [settings, health] = await Promise.all([engine.settings(name), engine.health(name)]);
        return { ...settings, health };
    }

    static async changeSettings(userId: string, id: string, input: SettingsChange) {
        const bucket = await this.own(userId, id);
        if (input.copyTo) await this.mayCopyTo(userId, bucket.name, input.copyTo);
        if (input.defaultEncryption?.kind === 'kms') await this.mayEncryptWith(userId, input.defaultEncryption.keyId);
        await this.inEngine(bucket, async () => {
            if (input.versioning !== undefined) await engine.setVersioning(bucket.name, input.versioning);
            if (input.publicRead !== undefined) await engine.setPublic(bucket.name, input.publicRead);
            if (input.deleteFilesAfter !== undefined || input.deleteVersionsAfter !== undefined || input.moveAfter !== undefined) {
                await engine.setExpiry(bucket.name, { files: input.deleteFilesAfter, versions: input.deleteVersionsAfter, move: input.moveAfter });
            }
            if (input.cors !== undefined) await engine.setCors(bucket.name, input.cors);
            if (input.website !== undefined) await engine.setWebsite(bucket.name, input.website);
            if (input.notifications !== undefined) await engine.setNotifications(bucket.name, input.notifications);
            if (input.defaultEncryption !== undefined) await engine.setDefaultEncryption(bucket.name, input.defaultEncryption);
            if (input.copyTo !== undefined) await engine.setCopyTo(bucket.name, input.copyTo);
        });
        await this.changed(userId, id);
        return { name: bucket.name, settings: await this.withHealth(bucket.name) };
    }

    /**
     * Files may only be copied to a bucket of the same person, or to a server they added (or one added for everybody).
     * The engine is reached with its own key here, so it cannot tell who asks: this is where that is checked.
     */
    private static async mayCopyTo(userId: string, from: string, target: string) {
        const [server, name] = target.includes(':') ? target.split(':', 2) : [null, target];
        if (!server) {
            const other = await this.byName(name!);
            if (!other || other.userId !== userId) throw badRequest('Copy to one of your own buckets', 'copyTo');
            if (other.name === from) throw badRequest('A bucket cannot be copied to itself', 'copyTo');
            return;
        }
        const remote = (await engine.remotes()).find((r) => r.name === server);
        if (!remote || (remote.owner && remote.owner !== userId)) throw badRequest(`There is no server named "${server}" that you may copy to`, 'copyTo');
    }

    /** A KMS key is for its owner, or for everybody. As with copies, the engine cannot tell who asks. */
    private static async mayEncryptWith(userId: string, keyId: string) {
        const key = (await engine.kmsKeys()).find((k) => k.id === keyId);
        if (!key || (key.owner && key.owner !== userId)) throw badRequest(`There is no KMS key "${keyId}" that you may use`, 'defaultEncryption');
    }

    /** A bucket by the name S3 clients know it by, whoever it belongs to. */
    static byName = (name: string) => db.bucket.findUnique({ where: { name }, select: FIELDS });

    /** How much more fits. Below zero when a limit was lowered, or a count was behind. */
    static room = (bucket: Row) => ({
        roomBytes: bucket.max_size_gb * GB - Number(bucket.total_size),
        roomObjects: bucket.object_limit - bucket.object_count,
    });

    /**
     * Files changed through the S3 API. The figures move by the difference at once, so limits hold during a long run of
     * uploads, and a recount puts them right when it is over.
     */
    static async filesMoved(bucket: Row, bytes: number, objects: number): Promise<void> {
        if (bytes || objects) {
            await db.$executeRaw`
                UPDATE buckets SET total_size = GREATEST(0, total_size + ${bytes}::bigint), object_count = GREATEST(0, object_count + ${objects}::int)
                WHERE id = ${bucket.id}`;
        }
        await this.filesChanged(bucket.userId, bucket.id);
    }

    /** Throws when one more file of this size would not fit. */
    static assertRoom(bucket: Row, size: number): void {
        if (Number(bucket.total_size) + size > bucket.max_size_gb * GB) {
            throw badRequest(`There is not enough room in "${bucket.name}". Its limit is ${bucket.max_size_gb} GB.`);
        }
        if (bucket.object_count + 1 > bucket.object_limit) {
            throw badRequest(`"${bucket.name}" is at its limit of ${bucket.object_limit.toLocaleString('en')} files.`);
        }
    }

    /**
     * Runs work on a bucket's files. If the engine has lost the bucket (the development engine keeps everything in
     * memory, so a restart empties it) it is made again, and the work is tried once more.
     */
    static async inEngine<T>(bucket: Row, work: () => Promise<T>): Promise<T> {
        try {
            return await work();
        } catch (error) {
            if (!engine.isMissingBucket(error)) throw error;
            logger.warn('[bucket] missing from the storage engine: making it again, empty', { bucket: bucket.name });
            await engine.createBucket(bucket.name);
            await recountBucket(bucket.id);
            return work();
        }
    }

    /** After files were added or removed: count again, and tell open pages. */
    static async filesChanged(userId: string, bucketId: string): Promise<void> {
        emitToUser(userId, 'objects:changed', { bucketId });
        await recountBucket(bucketId);
    }

    /** After figures or settings changed. */
    static async changed(userId: string, bucketId: string): Promise<void> {
        await cacheService.delete(overviewKey(userId));
        emitToUser(userId, 'bucket:changed', { bucketId });
    }

    /** The figures on the first page: totals, the largest buckets, and storage over the last 30 days. */
    static async overview(userId: string) {
        const cached = await cacheService.get(overviewKey(userId));
        if (cached) return cached;

        const DAYS = 30;
        const since = new Date(Date.now() - (DAYS - 1) * 86_400_000);
        since.setUTCHours(0, 0, 0, 0);

        const buckets = await this.list(userId);
        const ids = buckets.map((b) => b.id);
        const [samples, earlier, uploads, uploaded] = await Promise.all([
            db.metricSample.findMany({
                where: { metric_name: 'storage_bytes', bucket: { in: ids }, timestamp: { gte: since } },
                orderBy: { timestamp: 'asc' },
                select: { bucket: true, value: true, timestamp: true },
            }),
            // Where each bucket stood before the first day shown
            db.metricSample.findMany({
                where: { metric_name: 'storage_bytes', bucket: { in: ids }, timestamp: { lt: since } },
                orderBy: { timestamp: 'desc' },
                distinct: ['bucket'],
                select: { bucket: true, value: true },
            }),
            db.upload.count({ where: { userId, status: 'COMPLETED', end_time: { gte: new Date(Date.now() - 7 * 86_400_000) } } }),
            db.upload.aggregate({
                where: { userId, status: 'COMPLETED', end_time: { gte: new Date(Date.now() - 7 * 86_400_000) } },
                _sum: { size: true },
            }),
        ]);

        // A bucket keeps its last known size until the next count, so every day is the sum of what each one held then
        const current = new Map(earlier.map((s) => [s.bucket, s.value]));
        const history: { date: string; bytes: number }[] = [];
        let next = 0;
        for (let day = 0; day < DAYS; day++) {
            const start = since.getTime() + day * 86_400_000;
            while (next < samples.length && samples[next]!.timestamp.getTime() < start + 86_400_000) {
                current.set(samples[next]!.bucket, samples[next]!.value);
                next++;
            }
            history.push({ date: new Date(start).toISOString().slice(0, 10), bytes: [...current.values()].reduce((a, b) => a + b, 0) });
        }

        const result = {
            totals: {
                buckets: buckets.length,
                objects: buckets.reduce((sum, b) => sum + b.objectCount, 0),
                sizeBytes: buckets.reduce((sum, b) => sum + b.sizeBytes, 0),
                uploadsThisWeek: uploads,
                uploadedBytesThisWeek: Number(uploaded._sum.size ?? 0),
            },
            largest: [...buckets].sort((a, b) => b.sizeBytes - a.sizeBytes).slice(0, 5),
            history,
        };
        await cacheService.set(overviewKey(userId), result, 60);
        return result;
    }
}
