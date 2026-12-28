// workers/storage.worker.ts
//
// Background work on buckets: counting what is in them, emptying them, and the six-hourly sweep.

import { Worker, type Job } from "bullmq"
import { db } from "@repo/database"
import { logger } from "@intellisirn/logger"

import { ENV } from "../config/config"
import { queueConnection } from "../queues/redis-connection"
import {
  recountBucket,
  watchRestore,
  type StorageJobs,
} from "../queues/storage/storage-queue"
import { emailTransporter } from "../services/email-transporter"
import { emailService } from "../services/email.service"
import { NotificationService } from "../services/account/notification.service"
import { BucketService } from "../services/storage/bucket.service"
import { engine, type VersionMarker } from "../services/storage/engine"
import { UploadService } from "../services/storage/upload.service"
import { SnapshotService } from "../services/storage/snapshots"
import { eraseAccount } from "../services/account/erase.service"
import { emitToUser } from "../sockets/ws-server"

const GB = 1024 ** 3
const WARN_AT = 0.8

const find = (id: string) =>
  db.bucket.findUnique({
    where: { id },
    include: { user: { select: { email: true, name: true } } },
  })
type BucketWithOwner = NonNullable<Awaited<ReturnType<typeof find>>>

async function countBucket({ bucketId }: { bucketId: string }): Promise<void> {
  const bucket = await find(bucketId)
  if (!bucket) return // deleted since

  let count = 0
  let bytes = 0
  let after: VersionMarker | null = null
  try {
    do {
      // Older versions take up space too. Only what is there now counts as a file.
      const page: Awaited<ReturnType<typeof engine.versions>> =
        await engine.versions(bucket.name, { after: after ?? undefined })
      count += page.versions.filter(
        (v) => v.latest && !v.deleted && !v.key.endsWith("/")
      ).length
      bytes += page.versions.reduce((sum, v) => sum + v.size, 0)
      after = page.next
    } while (after)
  } catch (error) {
    if (!engine.isMissingBucket(error)) throw error
    // Gone from the engine: nothing is in it
  }

  // updateMany, so a bucket deleted while we counted is not an error
  await db.bucket.updateMany({
    where: { id: bucketId },
    data: { object_count: count, total_size: bytes },
  })

  // One sample a day per bucket is what the chart needs: today's is replaced
  const today = new Date()
  today.setUTCHours(0, 0, 0, 0)
  await db.$transaction([
    db.metricSample.deleteMany({
      where: {
        metric_name: "storage_bytes",
        bucket: bucketId,
        timestamp: { gte: today },
      },
    }),
    db.metricSample.create({
      data: { metric_name: "storage_bytes", bucket: bucketId, value: bytes },
    }),
  ])

  await BucketService.changed(bucket.userId, bucketId)
  await warnWhenNearlyFull(bucket, bytes)
}

/** Once a week at most, so a bucket that stays at 85% does not send a message with every upload. */
async function warnWhenNearlyFull(
  bucket: BucketWithOwner,
  bytes: number
): Promise<void> {
  const share = bytes / (bucket.max_size_gb * GB)
  if (share < WARN_AT) return
  const told = await db.notification.findFirst({
    where: {
      userId: bucket.userId,
      type: "STORAGE_QUOTA_WARNING",
      data: { path: ["bucketId"], equals: bucket.id },
      createdAt: { gte: new Date(Date.now() - 7 * 86_400_000) },
    },
    select: { id: true },
  })
  if (told) return

  const message = `"${bucket.name}" is ${Math.floor(share * 100)}% full (limit ${bucket.max_size_gb} GB). Uploads stop when it is full.`
  const actionUrl = `/buckets/${bucket.id}?tab=settings`
  await NotificationService.create(bucket.userId, {
    type: "STORAGE_QUOTA_WARNING",
    title: "A bucket is almost full",
    message,
    actionUrl,
    data: { bucketId: bucket.id },
  })
  if (bucket.user.email && emailTransporter.isInitialized()) {
    await emailService.sendEmail({
      to: bucket.user.email,
      template: "notice",
      subject: `"${bucket.name}" is almost full`,
      templateData: {
        name: bucket.user.name,
        message,
        action: "Open the bucket",
        url: ENV.FRONTEND_URL + actionUrl,
      },
    })
  }
}

async function empty({ bucketId }: { bucketId: string }): Promise<void> {
  const bucket = await find(bucketId)
  if (!bucket) return
  let deleted = 0
  let locked = 0
  let after: VersionMarker | null = null
  do {
    const page: Awaited<ReturnType<typeof engine.versions>> = await engine
      .versions(bucket.name, { after: after ?? undefined })
      .catch((error) => {
        if (engine.isMissingBucket(error)) return { versions: [], next: null } // gone from the engine: already empty
        throw error
      })
    if (!page.versions.length) break
    const refused = await engine.remove(bucket.name, page.versions)
    locked += refused.length
    deleted += page.versions.filter((v) => !v.deleted).length - refused.length
    emitToUser(bucket.userId, "bucket:emptying", {
      bucketId,
      deleted,
      done: false,
    })
    after = page.next
  } while (after)
  emitToUser(bucket.userId, "bucket:emptying", {
    bucketId,
    deleted: Math.max(0, deleted),
    locked,
    done: true,
  })
  await BucketService.filesChanged(bucket.userId, bucketId)
}

async function sweep(): Promise<void> {
  const discarded = await UploadService.discardAbandoned()
  const buckets = await db.bucket.findMany({ select: { id: true } })
  for (const { id } of buckets) await recountBucket(id)
  logger.info("[storage-worker] sweep", {
    buckets: buckets.length,
    discardedUploads: discarded,
  })
}

/** A restore still running is looked at again later; one that ended (or is gone) has its target counted again. */
async function followRestore(
  data: StorageJobs["restore-watch"]
): Promise<void> {
  const running = await SnapshotService.restoreRunning(data.restoreId)
  if (running && Date.now() < data.until) {
    await watchRestore(data, 5000)
    return
  }
  await BucketService.filesChanged(data.userId, data.bucketId)
}

const worker = new Worker(
  "storage",
  async (job: Job) => {
    switch (job.name) {
      case "usage":
        return countBucket(job.data)
      case "empty":
        return empty(job.data)
      case "erase-account":
        return eraseAccount(job.data.userId)
      case "sweep":
        return sweep()
      case "restore-watch":
        return followRestore(job.data)
      default:
        logger.warn("[storage-worker] Unknown job name, skipping", {
          name: job.name,
        })
    }
  },
  { connection: queueConnection, concurrency: 5 }
)

worker.on("failed", async (job, err) => {
  const final = !!job && job.attemptsMade >= (job.opts.attempts ?? 1)
  logger[final ? "error" : "warn"]("[storage-worker] Job failed", {
    id: job?.id,
    name: job?.name,
    attemptsMade: job?.attemptsMade,
    error: err.message,
  })
  if (final && job.name === "empty") {
    const bucket = await find(job.data.bucketId).catch(() => null)
    if (bucket)
      emitToUser(bucket.userId, "bucket:emptying", {
        bucketId: bucket.id,
        deleted: 0,
        done: true,
        failed: true,
      })
  }
})
worker.on("error", (err) =>
  logger.error("[storage-worker] Worker error", { error: err.message })
)

export default worker
