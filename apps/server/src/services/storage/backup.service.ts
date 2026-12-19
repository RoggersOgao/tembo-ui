// Backups of buckets: copies of every file, made by the engine, kept in a bucket of this server's own that nobody's
// dashboard lists. Each backup is a folder there:
//
//   <user id>/<backup id>/manifest.json    what it is: whose, of which bucket, when, how many files
//   <user id>/<backup id>/files/<key>      the files, under the keys they had
//
// and a bucket's schedule is `<user id>/schedules/<bucket id>.json`. Nothing is kept in the database: a backup is
// whole with its files, and goes away with them.
//
// Restoring copies the files back: only those the bucket no longer has, or all of them, replacing what is there (a
// bucket that keeps versions keeps the replaced ones as versions).

import { randomUUID } from 'crypto';
import { logger } from '@intellisirn/logger';

import { badRequest, notFound } from '../../utils/http-error';
import { BACKUPS_BUCKET, BucketService } from './bucket.service';
import { engine } from './engine';

/** The bucket backups are kept in; nobody may create a bucket of their own by that name. */
const BACKUPS = BACKUPS_BUCKET;
const PAGE = 1000;

export interface Backup {
    id: string;
    bucketId: string;
    bucketName: string;
    label: string;
    /** Made by a person, by the bucket's schedule, or brought in from a copy made outside the dashboard. */
    kind: 'manual' | 'scheduled' | 'imported';
    status: 'running' | 'done' | 'failed';
    createdAt: string;
    finishedAt: string | null;
    files: number;
    bytes: number;
    /** Files that could not be copied, and why: the backup is still kept, without them. */
    skipped: { key: string; reason: string }[];
}

export interface Schedule {
    bucketId: string;
    /** 0: no backups by schedule. */
    everyHours: number;
    /** How many scheduled backups to keep; the oldest go first. Backups made by hand are never removed by this. */
    keep: number;
    lastAt: string | null;
}

const manifestKey = (userId: string, id: string) => `${userId}/${id}/manifest.json`;
const fileKey = (userId: string, id: string, key: string) => `${userId}/${id}/files/${key}`;
const scheduleKey = (userId: string, bucketId: string) => `${userId}/schedules/${bucketId}.json`;

async function readJson<T>(key: string): Promise<T | null> {
    try {
        const file = await engine.read(BACKUPS, key);
        const chunks: Buffer[] = [];
        for await (const chunk of file.body) chunks.push(chunk as Buffer);
        return JSON.parse(Buffer.concat(chunks).toString('utf8')) as T;
    } catch (error) {
        if ((error as { statusCode?: number }).statusCode === 404 || /not found/i.test((error as Error).message)) return null;
        throw error;
    }
}
const writeJson = (key: string, value: unknown) => engine.put(BACKUPS, key, Buffer.from(JSON.stringify(value, null, 2)), 'application/json');

let ready: Promise<void> | null = null;
/** Makes the backups bucket the first time it is needed. */
function ensureBucket(): Promise<void> {
    ready ??= engine.createBucket(BACKUPS).catch((error: unknown) => {
        // Already there: that is the usual case
        if ((error as { status?: number; statusCode?: number }).statusCode === 409 || /taken/i.test((error as Error).message)) return;
        ready = null;
        throw error;
    });
    return ready;
}

/** Every key under a prefix, a thousand at a time. */
async function* everyFile(bucket: string, prefix: string) {
    let after: string | undefined;
    for (;;) {
        const page = await engine.list(bucket, { prefix, after, limit: PAGE });
        for (const o of page.objects) yield o;
        if (!page.next) return;
        after = page.next;
    }
}

export class BackupService {
    /** This person's backups, newest first; of one bucket when `bucketId` is given. */
    static async list(userId: string, bucketId?: string): Promise<Backup[]> {
        await ensureBucket();
        const page = await engine.list(BACKUPS, { prefix: `${userId}/`, delimiter: true, limit: PAGE });
        const ids = page.folders.map((f) => f.slice(userId.length + 1).replace(/\/$/, '')).filter((id) => id !== 'schedules');
        const all = (await Promise.all(ids.map((id) => readJson<Backup>(manifestKey(userId, id))))).filter((b): b is Backup => b !== null);
        return all.filter((b) => !bucketId || b.bucketId === bucketId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }

    static async get(userId: string, id: string): Promise<Backup> {
        await ensureBucket();
        const backup = await readJson<Backup>(manifestKey(userId, id));
        if (!backup) throw notFound('Backup');
        return backup;
    }

    /** Starts a backup of a bucket and returns it at once; its files are copied in the background. */
    static async start(userId: string, bucketId: string, label: string, kind: Backup['kind'] = 'manual'): Promise<Backup> {
        await ensureBucket();
        const bucket = await BucketService.own(userId, bucketId);
        const backup: Backup = {
            id: `${new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '')}-${randomUUID().slice(0, 8)}`,
            bucketId,
            bucketName: bucket.name,
            label: label.trim() || `Backup of ${bucket.name}`,
            kind,
            status: 'running',
            createdAt: new Date().toISOString(),
            finishedAt: null,
            files: 0,
            bytes: 0,
            skipped: [],
        };
        await writeJson(manifestKey(userId, backup.id), backup);
        void this.copyAll(userId, bucket.name, backup);
        return backup;
    }

    private static async copyAll(userId: string, bucketName: string, backup: Backup) {
        let lastSaved = Date.now();
        try {
            for await (const o of everyFile(bucketName, '')) {
                if (o.key.endsWith('/') && o.size === 0) continue; // a folder's own marker: folders come back with their files
                try {
                    await engine.copy({ bucket: bucketName, key: o.key }, { bucket: BACKUPS, key: fileKey(userId, backup.id, o.key) });
                    backup.files++;
                    backup.bytes += o.size;
                } catch (error) {
                    // An archived file cannot be read until it is restored; one deleted meanwhile is simply gone
                    backup.skipped.push({ key: o.key, reason: (error as Error).message.slice(0, 200) });
                }
                // Progress, now and then, for the page that shows it
                if (Date.now() - lastSaved > 2_000) {
                    await writeJson(manifestKey(userId, backup.id), backup);
                    lastSaved = Date.now();
                }
            }
            backup.status = 'done';
        } catch (error) {
            logger.error('A backup failed', { bucket: bucketName, error: (error as Error).message });
            backup.status = 'failed';
            backup.skipped.push({ key: '', reason: (error as Error).message.slice(0, 200) });
        }
        backup.finishedAt = new Date().toISOString();
        await writeJson(manifestKey(userId, backup.id), backup).catch(() => undefined);
    }

    /**
     * Copies a backup's files back into a bucket of this person's: its own, or another. `missing`: only the files the
     * bucket does not have now; `all`: every one, replacing what is there.
     */
    static async restore(userId: string, id: string, options: { mode: 'missing' | 'all'; bucketId?: string; keys?: string[] }) {
        const backup = await this.get(userId, id);
        if (backup.status === 'running') throw badRequest('This backup is still being made');
        const target = await BucketService.own(userId, options.bucketId ?? backup.bucketId);
        const there = new Set<string>();
        if (options.mode === 'missing') for await (const o of everyFile(target.name, '')) there.add(o.key);
        const only = options.keys ? new Set(options.keys) : null;
        const prefix = `${userId}/${id}/files/`;
        let restored = 0;
        let skipped = 0;
        const failed: { key: string; reason: string }[] = [];
        for await (const o of everyFile(BACKUPS, prefix)) {
            const key = o.key.slice(prefix.length);
            if (only && !only.has(key)) continue;
            if (there.has(key)) {
                skipped++;
                continue;
            }
            try {
                await engine.copy({ bucket: BACKUPS, key: o.key }, { bucket: target.name, key });
                restored++;
            } catch (error) {
                failed.push({ key, reason: (error as Error).message.slice(0, 200) });
            }
        }
        await BucketService.filesChanged(userId, target.id);
        return { restored, skipped, failed, bucketId: target.id, bucketName: target.name };
    }

    /** The files in a backup, a page at a time, under the keys they had. */
    static async files(userId: string, id: string, after?: string) {
        await this.get(userId, id);
        const prefix = `${userId}/${id}/files/`;
        const page = await engine.list(BACKUPS, { prefix, after: after ? prefix + after : undefined, limit: 200 });
        return {
            files: page.objects.map((o) => ({ key: o.key.slice(prefix.length), size: o.size, modifiedAt: o.modifiedAt })),
            next: page.next ? page.next.slice(prefix.length) : null,
        };
    }

    static async remove(userId: string, id: string) {
        const backup = await this.get(userId, id);
        if (backup.status === 'running') throw badRequest('This backup is still being made');
        const keys: string[] = [];
        for await (const o of everyFile(BACKUPS, `${userId}/${id}/`)) keys.push(o.key);
        // The manifest last, so a backup half removed still shows, and can be removed again
        const manifest = manifestKey(userId, id);
        await engine.remove(BACKUPS, keys.filter((k) => k !== manifest));
        await engine.remove(BACKUPS, [manifest]);
    }

    static async schedule(userId: string, bucketId: string): Promise<Schedule> {
        await ensureBucket();
        await BucketService.own(userId, bucketId);
        return (await readJson<Schedule>(scheduleKey(userId, bucketId))) ?? { bucketId, everyHours: 0, keep: 7, lastAt: null };
    }

    static async setSchedule(userId: string, bucketId: string, input: { everyHours: number; keep: number }): Promise<Schedule> {
        const before = await this.schedule(userId, bucketId);
        const next = { ...before, everyHours: input.everyHours, keep: input.keep };
        await writeJson(scheduleKey(userId, bucketId), next);
        return next;
    }

    /** Makes the backups that are due, and removes scheduled ones past what a bucket keeps. Run every few minutes. */
    static async runDue() {
        await ensureBucket();
        for await (const o of everyFile(BACKUPS, '')) {
            const match = /^([^/]+)\/schedules\/([^/]+)\.json$/.exec(o.key);
            if (!match) continue;
            const [, userId, bucketId] = match as unknown as [string, string, string];
            const schedule = await readJson<Schedule>(o.key);
            if (!schedule || schedule.everyHours <= 0) continue;
            const due = !schedule.lastAt || Date.now() - Date.parse(schedule.lastAt) >= schedule.everyHours * 3_600_000;
            if (!due) continue;
            try {
                await this.start(userId, bucketId, `Every ${schedule.everyHours === 24 ? 'day' : `${schedule.everyHours} hours`}`, 'scheduled');
                await writeJson(o.key, { ...schedule, lastAt: new Date().toISOString() });
                const scheduled = (await this.list(userId, bucketId)).filter((b) => b.kind === 'scheduled' && b.status !== 'running');
                for (const old of scheduled.slice(Math.max(0, schedule.keep - 1))) await this.remove(userId, old.id);
            } catch (error) {
                // The bucket was deleted: its schedule goes with it
                if ((error as { statusCode?: number }).statusCode === 404) await engine.remove(BACKUPS, [o.key]);
                else logger.warn('A scheduled backup could not start', { bucketId, error: (error as Error).message });
            }
        }
    }

    /** Checks for due backups now and every five minutes. */
    static startScheduler() {
        const tick = () => void this.runDue().catch((error: unknown) => logger.warn('Scheduled backups could not be checked', { error: (error as Error).message }));
        setTimeout(tick, 30_000);
        setInterval(tick, 5 * 60_000).unref();
    }
}
