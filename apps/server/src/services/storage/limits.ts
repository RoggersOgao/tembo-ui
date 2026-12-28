// services/storage/limits.ts
//
// The engine's limits and quotas per tenant (GET/PUT/DELETE /_tembo/limits/{tenant}, GET /_tembo/usage/{tenant}).
//
// A tenant is the person behind an access key: the user id this server gives the engine for each key
// (`controllers/internal/s3.controller.ts`), so a tenant here is a row in `users`. Storage counts against the owner
// of the bucket, whoever writes; requests count against whoever signed them. Requests that nobody signed (public
// buckets) count against the bucket's owner, or `anonymous:{bucket}` while the engine does not know the owner, and
// `anonymous:unknown` for buckets that do not exist.
//
// This server signs its requests with the engine's own credential, and says for whom with `x-tembo-tenant`
// (services/storage/acting.ts): the engine holds them to that person's request rates and to the bucket owner's quota,
// and counts them in the owner's usage. The engine is the authority; `LimitsService.assertRoom` only says early, and
// in this server's words, what the engine would refuse anyway. Work of this server's own (backups, erasing an
// account) is sent without the header: it is not limited, and still counted for the bucket's owner.

import { db } from "@repo/database"
import { ErrorCode } from "@intellisirn/api-utils"
import { logger } from "@intellisirn/logger"

import cacheService from "../../cache/cache.service"
import { badRequest, HttpError } from "../../utils/http-error"
import { control } from "./engine"

/** How requests are counted: reads, writes, listings (and other costly calls), bytes up, bytes down. */
export const CLASSES = ["read", "write", "list", "upload", "download"] as const
export type RateClass = (typeof CLASSES)[number]

export interface Rate {
  /** Sustained, per second (requests, or bytes for upload and download). 0: no limit. */
  perSec: number
  burst: number
}

/** The limits that apply to a tenant: the defaults, with its own settings over them. */
export interface Effective {
  rates: Record<RateClass, Rate>
  /** The part of the tenant's request rates one access key may use. 1: no limit of its own. */
  keyShare: number
  /** Requests at once, per node. 0: no limit. */
  inflight: number
  /** 0: no limit. */
  maxBytes: number
  maxObjects: number
}

/** A tenant's own settings, as the engine takes them. What is left out is the default. */
export const SETTING_FIELDS = [
  "readPerSec",
  "readBurst",
  "writePerSec",
  "writeBurst",
  "listPerSec",
  "listBurst",
  "uploadBytesPerSec",
  "uploadBurstBytes",
  "downloadBytesPerSec",
  "downloadBurstBytes",
  "keyShare",
  "inflight",
  "maxBytes",
  "maxObjects",
] as const
export type SettingField = (typeof SETTING_FIELDS)[number]
export type Settings = Partial<Record<SettingField, number>>

const WHOLE: SettingField[] = ["inflight", "maxBytes", "maxObjects"]

export interface EngineUsage {
  tenant: string
  bytes: number
  objects: number
  writtenDown: { bytes: number; objects: number }
  pendingHere: { bytes: number; objects: number }
  maxBytes: number
  maxObjects: number
}

/** Who a tenant is, in this server's words. */
export type Who =
  | { kind: "user"; name: string | null; email: string | null }
  | { kind: "visitors"; bucket: string; bucketId: string | null }
  | { kind: "unknown-visitors" }
  | { kind: "unknown" }

const TENANT = /^[^\u0000-\u001f\u007f]{1,256}$/

/** A tenant id from the address: what the engine accepts as one name. */
export function checkTenant(tenant: string): string {
  if (!TENANT.test(tenant)) throw badRequest("That is not a tenant", "tenant")
  return tenant
}

/**
 * Settings from a form: each field a number, or null for the default. Checked as the engine checks them, and more:
 * counts are whole numbers, and nothing is beyond what a number can hold exactly.
 */
export function checkSettings(
  body: unknown
): Partial<Record<SettingField, number | null>> {
  if (!body || typeof body !== "object" || Array.isArray(body))
    throw badRequest("Send the settings")
  const out: Partial<Record<SettingField, number | null>> = {}
  for (const [field, value] of Object.entries(body)) {
    if (!(SETTING_FIELDS as readonly string[]).includes(field))
      throw badRequest(`"${field}" is not a setting`, field)
    const name = field as SettingField
    if (value === null) {
      out[name] = null
      continue
    }
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0)
      throw badRequest("Use a number of at least 0", name)
    if (value > Number.MAX_SAFE_INTEGER)
      throw badRequest("That number is too large", name)
    if (WHOLE.includes(name) && !Number.isInteger(value))
      throw badRequest("Use a whole number", name)
    if (name === "keyShare" && !(value > 0 && value <= 1))
      throw badRequest("Use more than 0 and at most 1", name)
    if (name === "inflight" && value > 1_000_000)
      throw badRequest("At most 1,000,000 at once", name)
    out[name] = value
  }
  return out
}

const path = (what: string, tenant: string) =>
  `${what}/${encodeURIComponent(tenant)}`

/** Whether the answer was "limits are off" (TEMBO_LIMITS=off), or there is no control token to ask with. */
export const limitsOff = (error: unknown) =>
  error instanceof HttpError &&
  (error.code === ErrorCode.CONFLICT ||
    error.code === ErrorCode.SERVICE_UNAVAILABLE) &&
  /limits are off|control token/i.test(error.message)

const USAGE_FRESH_SECONDS = 5

export const LimitsService = {
  all: () =>
    control<{ defaults: Effective; tenants: Record<string, Settings> }>(
      "read the limits",
      "limits"
    ),

  get: (tenant: string) =>
    control<{
      tenant: string
      settings: Settings | null
      effective: Effective
    }>("read a tenant's limits", path("limits", tenant)),

  set: (tenant: string, settings: Settings) =>
    control<{ tenant: string; settings: Settings; effective: Effective }>(
      "change a tenant's limits",
      path("limits", tenant),
      { method: "PUT", body: settings }
    ),

  reset: (tenant: string) =>
    control<unknown>("reset a tenant's limits", path("limits", tenant), {
      method: "DELETE",
    }),

  usage: (tenant: string) =>
    control<EngineUsage>("read a tenant's usage", path("usage", tenant)),

  /** Changes some settings: a number sets one, null puts it back to the default, a field left out stays. */
  async change(
    tenant: string,
    changes: Partial<Record<SettingField, number | null>>
  ) {
    const current = (await LimitsService.get(tenant)).settings ?? {}
    const next: Settings = { ...current }
    for (const [field, value] of Object.entries(changes)) {
      if (value === null) delete next[field as SettingField]
      else next[field as SettingField] = value
    }
    if (Object.keys(next).length === 0) {
      await LimitsService.reset(tenant)
      return { before: current, after: {} as Settings }
    }
    await LimitsService.set(tenant, next)
    return { before: current, after: next }
  },

  /** What this server counted in the person's buckets: before the engine knew a bucket's owner, its writes were not in the engine's count. */
  async inBuckets(userId: string) {
    const sum = await db.bucket.aggregate({
      where: { userId },
      _sum: { total_size: true, object_count: true },
    })
    return {
      bytes: Number(sum._sum.total_size ?? 0),
      objects: sum._sum.object_count ?? 0,
    }
  },

  /** Who each tenant is: a person, the visitors of a bucket, or an id this server does not know. */
  async describe(tenants: string[]): Promise<Map<string, Who>> {
    const out = new Map<string, Who>()
    const buckets = new Map<string, string>()
    const users: string[] = []
    for (const t of tenants) {
      if (t === "anonymous:unknown") out.set(t, { kind: "unknown-visitors" })
      else if (t.startsWith("anonymous:"))
        buckets.set(t, t.slice("anonymous:".length))
      else users.push(t)
    }
    const [people, named] = await Promise.all([
      users.length
        ? db.user.findMany({
            where: { id: { in: users } },
            select: { id: true, name: true, email: true },
          })
        : [],
      buckets.size
        ? db.bucket.findMany({
            where: { name: { in: [...buckets.values()] } },
            select: { id: true, name: true },
          })
        : [],
    ])
    for (const p of people)
      out.set(p.id, { kind: "user", name: p.name, email: p.email })
    const ids = new Map(named.map((b) => [b.name, b.id]))
    for (const [t, bucket] of buckets)
      out.set(t, {
        kind: "visitors",
        bucket,
        bucketId: ids.get(bucket) ?? null,
      })
    for (const t of tenants) if (!out.has(t)) out.set(t, { kind: "unknown" })
    return out
  },

  /** People whose name, email or id matches: for setting limits on someone who has none of their own yet. */
  people: (search: string, take = 10) =>
    db.user.findMany({
      where: {
        OR: [
          { id: search },
          { email: { contains: search, mode: "insensitive" } },
          { name: { contains: search, mode: "insensitive" } },
        ],
      },
      select: { id: true, name: true, email: true },
      orderBy: { lastActiveAt: { sort: "desc", nulls: "last" } },
      take,
    }),

  /**
   * Throws when `bytes` more and `files` more would not fit in the person's storage quota. The engine's count, kept
   * for a few seconds, and what this server counted itself: the larger of the two. Lets the upload through when the
   * engine cannot say (limits off, an old engine, not reachable).
   *
   * Only an early, friendly answer: the engine is the authority. Every request sent for a person carries
   * `x-tembo-tenant`, so the engine reserves each write against the owner's quota before making it and refuses it
   * with QuotaExceeded over it, which `engine.ts` turns into the same plain message.
   */
  async assertRoom(userId: string, bytes: number, files: number) {
    let usage: EngineUsage | null = null
    const key = `limits:usage:${userId}`
    usage = await cacheService.get<EngineUsage>(key).catch(() => null)
    if (!usage) {
      try {
        usage = await LimitsService.usage(userId)
        await cacheService
          .set(key, usage, USAGE_FRESH_SECONDS)
          .catch(() => undefined)
      } catch (error) {
        if (!limitsOff(error))
          logger.warn("[limits] the usage could not be read", {
            userId,
            error: error instanceof Error ? error.message : error,
          })
        return
      }
    }
    if (!usage.maxBytes && !usage.maxObjects) return
    const own = await LimitsService.inBuckets(userId)
    const usedBytes = Math.max(usage.bytes, own.bytes)
    const usedFiles = Math.max(usage.objects, own.objects)
    if (usage.maxBytes && bytes > 0 && usedBytes + bytes > usage.maxBytes)
      throw new HttpError(
        ErrorCode.FORBIDDEN,
        `Your storage quota is full: ${gb(usedBytes)} of ${gb(usage.maxBytes)} used.`
      )
    if (usage.maxObjects && files > 0 && usedFiles + files > usage.maxObjects)
      throw new HttpError(
        ErrorCode.FORBIDDEN,
        `Your limit of files is reached: ${usedFiles.toLocaleString("en")} of ${usage.maxObjects.toLocaleString("en")} files.`
      )
  },
}

/** 10737418240 → "10 GB", as the dashboard writes sizes (1 GB = 1024³ bytes). */
function gb(bytes: number): string {
  const units = ["B", "KB", "MB", "GB", "TB", "PB"]
  let power = 0
  let value = bytes
  while (value >= 1024 && power < units.length - 1) {
    value /= 1024
    power++
  }
  return `${Number(value.toFixed(value < 100 && power > 0 ? 1 : 0))} ${units[power]}`
}
