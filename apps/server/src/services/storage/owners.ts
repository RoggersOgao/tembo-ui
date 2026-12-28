// services/storage/owners.ts
//
// Whose each bucket is, as the engine knows it (GET/PUT /_tembo/buckets/{bucket}/owner). The engine counts a bucket's
// usage, and holds writes in it to a quota, for its owner. Buckets made here since the engine learned `x-tembo-tenant`
// are recorded with their owner when they are made; older ones, and any the engine has a different owner for, are
// put right here, once at start: the engine moves what the bucket counts from the old owner to the new one.
//
// Safe to run any number of times and on any number of servers at once: a bucket whose owner is right is left alone.

import { db } from "@repo/database"
import { logger } from "@intellisirn/logger"

import cacheService from "../../cache/cache.service"
import { ENV } from "../../config/config"
import { HttpError } from "../../utils/http-error"
import { control } from "./engine"

const PAGE = 500
const AT_ONCE = 8
/** Once every server has been through every bucket, a restart does not need to ask again for a while. */
const DONE_KEY = "engine:owners:synced"
const DONE_SECONDS = 24 * 60 * 60

const ownerPath = (bucket: string) =>
  `buckets/${encodeURIComponent(bucket)}/owner`

export const OwnersService = {
  get: (bucket: string) =>
    control<{ bucket: string; owner: string | null }>(
      "read whose a bucket is",
      ownerPath(bucket)
    ),

  set: (bucket: string, owner: string) =>
    control<{
      bucket: string
      owner: string
      previous: string | null
      moved: { bytes: number; objects: number }
    }>("set whose a bucket is", ownerPath(bucket), {
      method: "PUT",
      body: { owner },
    }),

  /**
   * Tells the engine the owner of every bucket whose owner it does not have right. Returns what it did; null when
   * there was nothing to ask (no control token, done recently, an engine without owners).
   */
  async sync(options: { force?: boolean } = {}) {
    if (!ENV.TEMBO_CONTROL_TOKEN) return null
    if (
      !options.force &&
      (await cacheService.get<boolean>(DONE_KEY).catch(() => null))
    )
      return null
    const summary = { checked: 0, changed: 0, missing: 0, failed: 0 }
    let cursor: string | undefined
    for (;;) {
      const page = await db.bucket.findMany({
        select: { id: true, name: true, userId: true },
        orderBy: { id: "asc" },
        take: PAGE,
        ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
      })
      for (let i = 0; i < page.length; i += AT_ONCE) {
        const outcomes = await Promise.all(
          page.slice(i, i + AT_ONCE).map((b) => one(b.name, b.userId))
        )
        for (const outcome of outcomes) {
          if (outcome === "old-engine") {
            logger.info(
              "[owners] the engine does not keep bucket owners yet: nothing to set"
            )
            return null
          }
          summary.checked++
          if (outcome !== "same") summary[outcome]++
        }
      }
      if (page.length < PAGE) break
      cursor = page[page.length - 1].id
    }
    if (summary.failed === 0)
      await cacheService
        .set(DONE_KEY, true, DONE_SECONDS)
        .catch(() => undefined)
    logger.info("[owners] bucket owners checked with the engine", summary)
    return summary
  },
}

async function one(
  bucket: string,
  owner: string
): Promise<"same" | "changed" | "missing" | "failed" | "old-engine"> {
  try {
    const known = await OwnersService.get(bucket)
    if (known.owner === owner) return "same"
    const set = await OwnersService.set(bucket, owner)
    logger.debug("[owners] the engine has the bucket's owner now", {
      bucket,
      owner,
      previous: set.previous,
      moved: set.moved,
    })
    return "changed"
  } catch (error) {
    // What an engine that has no such route says, against what one says of a bucket it does not have
    if (error instanceof HttpError && error.message === "not found")
      return "old-engine"
    if (
      error instanceof HttpError &&
      /bucket does not exist/i.test(error.message)
    )
      return "missing"
    logger.warn("[owners] could not set whose a bucket is", {
      bucket,
      error: error instanceof Error ? error.message : error,
    })
    return "failed"
  }
}
