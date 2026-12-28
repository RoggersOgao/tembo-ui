// services/account/erase.service.ts
//
// What happens here when somebody deletes their account on Intellisirn: everything they had on this server goes. Every
// file of every bucket (older versions too), the buckets, their backups, the servers and KMS keys that were theirs,
// then their row, which takes their access keys, uploads and notifications with it. The activity log keeps its
// entries without naming them.
//
// Files under an object lock cannot be deleted until the lock runs out: those buckets stay in the engine, and are
// named in the log for whoever runs the server. Running it again is safe: what is already gone is skipped.

import { db } from "@repo/database"
import { logger } from "@intellisirn/logger"

import { BACKUPS_BUCKET } from "../storage/bucket.service"
import { asSystem } from "../storage/acting"
import { engine, type VersionMarker } from "../storage/engine"
import { SnapshotService } from "../storage/snapshots"

export interface EraseResult {
  buckets: number
  /** Buckets left in the engine because some of their files are locked. */
  lockedBuckets: string[]
}

/** Deletes every file and version in a bucket. Returns how many were refused (locked). */
async function emptyEverything(bucket: string): Promise<number> {
  let refused = 0
  let after: VersionMarker | null = null
  do {
    const page: Awaited<ReturnType<typeof engine.versions>> = await engine
      .versions(bucket, { after: after ?? undefined })
      .catch((error) => {
        if (engine.isMissingBucket(error)) return { versions: [], next: null }
        throw error
      })
    if (!page.versions.length) break
    refused += (await engine.remove(bucket, page.versions)).length
    after = page.next
  } while (after)
  return refused
}

/** Runs as this server's own work (services/storage/acting.ts): nothing of it is held to the person's limits. */
export const eraseAccount = (userId: string): Promise<EraseResult> =>
  asSystem(() => erase(userId))

async function erase(userId: string): Promise<EraseResult> {
  const buckets = await db.bucket.findMany({
    where: { userId },
    select: { id: true, name: true },
  })
  const lockedBuckets: string[] = []
  for (const bucket of buckets) {
    // Snapshots keep old files of their own, and the engine will not delete a bucket that has any
    await SnapshotService.dropAll(bucket.name)
    if ((await emptyEverything(bucket.name)) > 0) {
      lockedBuckets.push(bucket.name)
      continue
    }
    await engine.deleteBucket(bucket.name)
  }

  // Backups: everything under the person's folder in the backups bucket
  let after: string | undefined
  for (;;) {
    const page = await engine
      .list(BACKUPS_BUCKET, { prefix: `${userId}/`, after, limit: 1000 })
      .catch((error) => {
        if (engine.isMissingBucket(error))
          return { objects: [], folders: [], next: null }
        throw error
      })
    if (page.objects.length)
      await engine.remove(
        BACKUPS_BUCKET,
        page.objects.map((o) => o.key)
      )
    if (!page.next) break
    after = page.next
  }

  // Servers they could copy to are forgotten. Their KMS keys are switched off, not destroyed: a locked file that
  // stays behind may still need its key to be read once its lock runs out.
  for (const remote of await engine.remotes()) {
    if (remote.owner === userId) await engine.removeRemote(remote.name)
  }
  for (const key of await engine.kmsKeys()) {
    if (key.owner === userId && key.enabled)
      await engine.enableKmsKey(key.id, false)
  }

  await db.user.deleteMany({ where: { id: userId } })

  if (lockedBuckets.length) {
    logger.error(
      "[erase] Account deleted, but some buckets keep locked files until their locks run out",
      { userId, lockedBuckets }
    )
  }
  logger.info("[erase] Account erased", { userId, buckets: buckets.length })
  return { buckets: buckets.length, lockedBuckets }
}
