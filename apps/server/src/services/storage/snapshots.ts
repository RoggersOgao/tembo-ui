// services/storage/snapshots.ts
//
// Bucket snapshots: a bucket as it was at one moment, kept by the engine without copying a byte. Take one, list and
// delete them, read the bucket as one has it, put files back from one (as a job the engine runs in the background), and
// take them on a schedule. Everything here is asked of the engine under /_tembo/snapshots with the control token; the
// browser only ever sees the plain values below.

import { ErrorCode } from "@intellisirn/api-utils"

import {
  badRequest,
  conflict,
  HttpError,
  notFound,
} from "../../utils/http-error"
import { BucketService } from "./bucket.service"
import { control, engine, type ObjectPage } from "./engine"
import { watchRestore } from "../../queues/storage/storage-queue"

/** How long a restore is followed before its target is counted anyway: a week. */
const RESTORE_FOLLOWED_FOR = 7 * 24 * 60 * 60 * 1000

/** The most snapshots a bucket may have, for engines that do not say: TEMBO_SNAPSHOT_MAX_PER_BUCKET's default. */
export const SNAPSHOT_LIMIT = 64
/** Far above any sensible keep; the engine refuses one above its own limit, with the reason. */
export const SNAPSHOT_KEEP_MAX = 10_000
/** The engine's own limit (TEMBO_SNAPSHOT_MAX_PER_BUCKET), as its list says it. */
const limitOf = (listing: EngineListing) => listing.limit ?? SNAPSHOT_LIMIT
const PAGE = 1000
/** Restores shown for a bucket: the newest ones. */
const RESTORES_SHOWN = 10

// ── What the engine answers (crates/tembo-s3-api/src/snapshot) ──────────────

interface EngineSnapshot {
  id: string
  bucket: string
  prefix: string
  name: string | null
  created: string
  createdMs: number
  expiresMs: number | null
  scheduled: boolean
}
interface EngineSchedule {
  everySecs: number
  keep: number
  prefix?: string
  expiresSecs?: number
}
interface EngineListing {
  bucket: string
  snapshots: EngineSnapshot[]
  schedule: EngineSchedule | null
  held: { bytes: number; versions: number; countedMs: number }
  /** TEMBO_SNAPSHOT_MAX_PER_BUCKET; engines before it was reported leave it out. */
  limit?: number
}
interface EngineJob {
  id: string
  bucket: string
  snapshot: string
  prefix: string
  target: string
  deleteExtra: boolean
  createdMs: number
  finishedMs: number | null
  cancelled: boolean
}
interface EngineRestore {
  id: string
  bucket: string
  snapshot: string
  prefix: string
  target: string
  deleteExtra: boolean
  createdMs: number
  finishedMs: number | null
  state: "running" | "done" | "cancelled"
  rangesDone: number
  ranges: number
  restored: number
  unchanged: number
  failed: number
  deleted: number
  bytes: number
  errors: string[]
}

// ── What the browser gets ───────────────────────────────────────────────────

export interface Snapshot {
  id: string
  name: string | null
  /** Only files under this folder are in it; empty for the whole bucket. */
  prefix: string
  createdAt: string
  /** Deleted by the engine then; null when it is kept until someone deletes it. */
  expiresAt: string | null
  /** Taken by the bucket's schedule, which also deletes it once it is past `keep`. */
  scheduled: boolean
}
export interface SnapshotSchedule {
  everySecs: number
  keep: number
  prefix: string
  /** Each one is also deleted this long after it was taken; null for never. */
  expiresSecs: number | null
}
export interface SnapshotOverview {
  snapshots: Snapshot[]
  limit: number
  schedule: SnapshotSchedule | null
  /** Bytes only snapshots keep: versions the bucket itself no longer has. They count toward the owner's quota. */
  heldBytes: number
  heldVersions: number
  /** When the engine last counted them; null when it has not yet. */
  countedAt: string | null
}
export interface SnapshotRestore {
  id: string
  snapshotId: string
  prefix: string
  /** The bucket files were put back into. */
  into: { id: string | null; name: string }
  from: string
  deleteExtra: boolean
  state: "running" | "done" | "cancelled"
  createdAt: string
  finishedAt: string | null
  rangesDone: number
  ranges: number
  restored: number
  unchanged: number
  failed: number
  deleted: number
  bytes: number
  errors: string[]
}

const iso = (ms: number | null | undefined) =>
  ms ? new Date(ms).toISOString() : null

const viewSnapshot = (s: EngineSnapshot): Snapshot => ({
  id: s.id,
  name: s.name ?? null,
  prefix: s.prefix ?? "",
  createdAt: s.created || new Date(s.createdMs).toISOString(),
  expiresAt: iso(s.expiresMs),
  scheduled: !!s.scheduled,
})

const viewSchedule = (s: EngineSchedule | null): SnapshotSchedule | null =>
  s
    ? {
        everySecs: s.everySecs,
        keep: s.keep,
        prefix: s.prefix ?? "",
        expiresSecs: s.expiresSecs ?? null,
      }
    : null

/** Snapshot and restore ids are hex numbers the engine makes; anything else is not one. */
const ID = /^[0-9a-f]{8,64}$/
const checkId = (id: string, what: string) => {
  if (!ID.test(id)) throw notFound(what)
  return id
}

const path = (bucket: string, ...rest: string[]) =>
  ["snapshots", bucket, ...rest].map(encodeURIComponent).join("/")

/** The engine's "no" for a bucket's snapshots, in words for this dashboard. */
const httpStatusOf = (error: unknown) =>
  (error as { $metadata?: { httpStatusCode?: number } })?.$metadata
    ?.httpStatusCode

export class SnapshotService {
  /** The bucket's snapshots, newest first, its schedule, and what they keep. */
  static async overview(
    userId: string,
    bucketId: string
  ): Promise<SnapshotOverview> {
    const bucket = await BucketService.own(userId, bucketId)
    const listing = await control<EngineListing>(
      "list snapshots",
      path(bucket.name)
    )
    return {
      snapshots: listing.snapshots
        .map(viewSnapshot)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      limit: limitOf(listing),
      schedule: viewSchedule(listing.schedule),
      heldBytes: listing.held?.bytes ?? 0,
      heldVersions: listing.held?.versions ?? 0,
      countedAt: iso(listing.held?.countedMs),
    }
  }

  static async create(
    userId: string,
    bucketId: string,
    input: { name?: string; prefix?: string; expiresInSecs?: number }
  ) {
    const bucket = await BucketService.own(userId, bucketId)
    const listing = await control<EngineListing>(
      "list snapshots",
      path(bucket.name)
    )
    if (listing.snapshots.length >= limitOf(listing))
      throw conflict(
        `This bucket has ${listing.snapshots.length} snapshots, the most it can have. Delete one first.`
      )
    const taken = await control<EngineSnapshot>(
      "take a snapshot",
      "snapshots",
      {
        method: "POST",
        body: {
          bucket: bucket.name,
          ...(input.prefix && { prefix: input.prefix }),
          ...(input.name && { name: input.name }),
          ...(input.expiresInSecs && { expiresInSecs: input.expiresInSecs }),
        },
        // It waits for changes under way, up to the engine's own limit (30 seconds unless changed)
        timeoutMs: 60_000,
      }
    )
    return { bucket, snapshot: viewSnapshot(taken) }
  }

  /** Throws "not found" unless the bucket has this snapshot. */
  static async find(userId: string, bucketId: string, snapshotId: string) {
    const bucket = await BucketService.own(userId, bucketId)
    const snapshot = await control<EngineSnapshot>(
      "find a snapshot",
      path(bucket.name, checkId(snapshotId, "Snapshot"))
    ).catch((error: unknown) => {
      if (error instanceof HttpError && error.code === ErrorCode.NOT_FOUND)
        throw notFound("Snapshot")
      throw error
    })
    return { bucket, snapshot: viewSnapshot(snapshot) }
  }

  static async remove(userId: string, bucketId: string, snapshotId: string) {
    const { bucket } = await this.find(userId, bucketId, snapshotId)
    const gone = await control<EngineSnapshot>(
      "delete a snapshot",
      path(bucket.name, snapshotId),
      { method: "DELETE" }
    )
    return { bucket, snapshot: viewSnapshot(gone) }
  }

  /** One folder of the bucket as the snapshot has it, a thousand entries at a time. */
  static async files(
    userId: string,
    bucketId: string,
    snapshotId: string,
    query: { prefix?: string; after?: string }
  ): Promise<ObjectPage> {
    const { bucket } = await this.find(userId, bucketId, snapshotId)
    try {
      return await engine.list(bucket.name, {
        ...query,
        delimiter: true,
        limit: PAGE,
        snapshot: snapshotId,
      })
    } catch (error) {
      const status = httpStatusOf(error)
      if (status === 404) throw notFound("Snapshot")
      if (status === 400) throw badRequest("This folder cannot be listed")
      throw error
    }
  }

  /** A file as the snapshot has it. */
  static async read(
    userId: string,
    bucketId: string,
    snapshotId: string,
    key: string,
    range?: string
  ) {
    const { bucket } = await this.find(userId, bucketId, snapshotId)
    return engine.read(bucket.name, key, range, undefined, snapshotId)
  }

  /**
   * Puts files back from a snapshot: one file at once, or everything (under `prefix`) as a job. Into the snapshot's
   * own bucket, or `target`, another bucket of the same person (the caller checks they may write to it).
   */
  static async restore(
    userId: string,
    bucketId: string,
    snapshotId: string,
    input: {
      prefix?: string
      key?: string
      targetBucketId?: string
      deleteExtra?: boolean
    }
  ) {
    const { bucket, snapshot } = await this.find(userId, bucketId, snapshotId)
    const target =
      input.targetBucketId && input.targetBucketId !== bucket.id
        ? await BucketService.own(userId, input.targetBucketId)
        : bucket
    const body = {
      ...(input.key ? { key: input.key } : { prefix: input.prefix ?? "" }),
      ...(target.id !== bucket.id && { target: target.name }),
      ...(!input.key && input.deleteExtra && { deleteExtra: true }),
    }
    if (input.key) {
      const one = await control<{
        key: string
        restored: boolean
        unchanged?: boolean
        bytes?: number
      }>("restore a file", path(bucket.name, snapshotId, "restore"), {
        method: "POST",
        body,
        timeoutMs: 120_000,
      })
      await BucketService.filesChanged(userId, target.id)
      return { bucket, target, snapshot, file: one, job: null }
    }
    const job = await control<EngineRestore>(
      "start a restore",
      path(bucket.name, snapshotId, "restore"),
      { method: "POST", body }
    )
    // Followed in the background: its target is counted again once it ends, whether anyone watches or not
    await watchRestore({
      userId,
      bucketId: target.id,
      restoreId: job.id,
      until: Date.now() + RESTORE_FOLLOWED_FOR,
    })
    return {
      bucket,
      target,
      snapshot,
      file: null,
      job: this.viewRestore(job, new Map([[target.name, target.id]])),
    }
  }

  /** Restores from this bucket's snapshots, or into it, newest first, with how far each has come. */
  static async restores(
    userId: string,
    bucketId: string
  ): Promise<SnapshotRestore[]> {
    const bucket = await BucketService.own(userId, bucketId)
    const { restores } = await control<{ restores: EngineJob[] }>(
      "list restores",
      "snapshots/_restores"
    )
    const mine = restores
      .filter((j) => j.bucket === bucket.name || j.target === bucket.name)
      .sort((a, b) => b.createdMs - a.createdMs)
      .slice(0, RESTORES_SHOWN)
    if (!mine.length) return []
    const ids = new Map(
      (await BucketService.list(userId)).map((b) => [b.name, b.id] as const)
    )
    const answers = await Promise.all(
      mine.map((j) =>
        control<EngineRestore>(
          "read a restore",
          `snapshots/_restores/${encodeURIComponent(j.id)}`
        ).catch(() => null)
      )
    )
    const views: SnapshotRestore[] = []
    for (const answer of answers) {
      if (!answer) continue
      // Only restores between this person's own buckets
      if (!ids.has(answer.bucket)) continue
      views.push(this.viewRestore(answer, ids))
    }
    return views
  }

  static async cancelRestore(
    userId: string,
    bucketId: string,
    restoreId: string
  ) {
    const bucket = await BucketService.own(userId, bucketId)
    const id = checkId(restoreId, "Restore")
    const job = await control<EngineRestore>(
      "read a restore",
      `snapshots/_restores/${id}`
    )
    if (job.bucket !== bucket.name && job.target !== bucket.name)
      throw notFound("Restore")
    const stopped = await control<EngineRestore>(
      "stop a restore",
      `snapshots/_restores/${id}`,
      { method: "DELETE" }
    )
    const ids = new Map(
      (await BucketService.list(userId)).map((b) => [b.name, b.id] as const)
    )
    return { bucket, restore: this.viewRestore(stopped, ids) }
  }

  static async setSchedule(
    userId: string,
    bucketId: string,
    input: {
      everySecs: number
      keep: number
      prefix?: string
      expiresSecs?: number | null
    }
  ) {
    const bucket = await BucketService.own(userId, bucketId)
    const answer = await control<{ schedule: EngineSchedule | null }>(
      "set the snapshot schedule",
      path(bucket.name, "schedule"),
      {
        method: "PUT",
        body: {
          everySecs: input.everySecs,
          keep: input.keep,
          ...(input.prefix && { prefix: input.prefix }),
          ...(input.expiresSecs && { expiresSecs: input.expiresSecs }),
        },
      }
    )
    return { bucket, schedule: viewSchedule(answer.schedule) }
  }

  static async removeSchedule(userId: string, bucketId: string) {
    const bucket = await BucketService.own(userId, bucketId)
    await control<unknown>(
      "turn off the snapshot schedule",
      path(bucket.name, "schedule"),
      { method: "DELETE" }
    )
    return { bucket }
  }

  /**
   * Every snapshot of an engine bucket, and its schedule, deleted: for erasing an account, whose buckets must go
   * with all they kept. The engine frees what only the snapshots held in the background.
   */
  static async dropAll(bucketName: string): Promise<void> {
    const missing = (error: unknown) =>
      error instanceof HttpError && error.code === ErrorCode.NOT_FOUND
    const listing = await control<EngineListing>(
      "list snapshots",
      path(bucketName)
    ).catch((error) => {
      if (missing(error)) return null
      throw error
    })
    if (!listing) return
    if (listing.schedule)
      await control<unknown>(
        "turn off the snapshot schedule",
        path(bucketName, "schedule"),
        { method: "DELETE" }
      ).catch((error) => {
        if (!missing(error)) throw error
      })
    for (const snapshot of listing.snapshots)
      await control<unknown>(
        "delete a snapshot",
        path(bucketName, snapshot.id),
        {
          method: "DELETE",
        }
      ).catch((error) => {
        if (!missing(error)) throw error
      })
  }

  /** Whether a restore is still going; one the engine no longer knows counts as ended. */
  static async restoreRunning(restoreId: string): Promise<boolean> {
    const job = await control<EngineRestore>(
      "read a restore",
      `snapshots/_restores/${encodeURIComponent(restoreId)}`
    ).catch((error) => {
      if (error instanceof HttpError && error.code === ErrorCode.NOT_FOUND)
        return null
      throw error
    })
    return job?.state === "running"
  }

  private static viewRestore(
    r: EngineRestore,
    ids: Map<string, string>
  ): SnapshotRestore {
    return {
      id: r.id,
      snapshotId: r.snapshot,
      prefix: r.prefix ?? "",
      into: { id: ids.get(r.target) ?? null, name: r.target },
      from: r.bucket,
      deleteExtra: !!r.deleteExtra,
      state: r.state,
      createdAt: new Date(r.createdMs).toISOString(),
      finishedAt: iso(r.finishedMs),
      rangesDone: r.rangesDone ?? 0,
      ranges: r.ranges ?? 0,
      restored: r.restored ?? 0,
      unchanged: r.unchanged ?? 0,
      failed: r.failed ?? 0,
      deleted: r.deleted ?? 0,
      bytes: r.bytes ?? 0,
      errors: (r.errors ?? []).slice(0, 5),
    }
  }
}
