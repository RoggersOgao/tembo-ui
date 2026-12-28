// The engine's limits and storage quotas per person. Lists and changes are for the people who run the server; anyone
// may read their own.
import { api, query } from "./client"

export const RATE_CLASSES = [
  "read",
  "write",
  "list",
  "upload",
  "download",
] as const
export type RateClass = (typeof RATE_CLASSES)[number]

export interface Rate {
  /** Per second: requests, or bytes for upload and download. 0: no limit. */
  perSec: number
  burst: number
}

/** What applies to someone: the defaults, with their own settings over them. 0: no limit. */
export interface Effective {
  rates: Record<RateClass, Rate>
  /** The part of the person's request rates one access key may use. 1: no limit of its own. */
  keyShare: number
  /** Requests at once, per server. */
  inflight: number
  maxBytes: number
  maxObjects: number
}

export type SettingField =
  | "readPerSec"
  | "readBurst"
  | "writePerSec"
  | "writeBurst"
  | "listPerSec"
  | "listBurst"
  | "uploadBytesPerSec"
  | "uploadBurstBytes"
  | "downloadBytesPerSec"
  | "downloadBurstBytes"
  | "keyShare"
  | "inflight"
  | "maxBytes"
  | "maxObjects"
/** Someone's own settings. What is left out is the default. */
export type Settings = Partial<Record<SettingField, number>>

export type Who =
  | { kind: "user"; name: string | null; email: string | null }
  | { kind: "visitors"; bucket: string; bucketId: string | null }
  | { kind: "unknown-visitors" }
  | { kind: "unknown" }

export interface LimitsList {
  /** False when the engine runs without limits (TEMBO_LIMITS=off). */
  enabled: boolean
  reason: string | null
  defaults: Effective | null
  tenants: { tenant: string; who: Who; settings: Settings }[]
  total: number
  page: number
  limit: number
}

export interface Usage {
  bytes: number
  objects: number
  maxBytes: number
  maxObjects: number
}

export interface TenantLimits {
  tenant: string
  who: Who
  settings: Settings
  effective: Effective
  usage: Usage
  /** What the dashboard counted in the person's buckets. */
  inBuckets: { bytes: number; objects: number } | null
}

export type MyLimits =
  | { enabled: false }
  | {
      enabled: true
      effective: Effective
      /** Whether someone set limits of their own for this person. */
      own: boolean
      usage: Usage
      inBuckets: { bytes: number; objects: number }
    }

export interface Person {
  id: string
  name: string | null
  email: string | null
}

const tenantPath = (tenant: string) =>
  `/limits/tenants/${encodeURIComponent(tenant)}`

export const limitsApi = {
  list: (
    params: { page?: number; limit?: number; search?: string },
    signal?: AbortSignal
  ) => api.get<LimitsList>(`/limits${query(params)}`, signal),
  people: (search: string, signal?: AbortSignal) =>
    api.get<Person[]>(`/limits/people${query({ search })}`, signal),
  tenant: (tenant: string, signal?: AbortSignal) =>
    api.get<TenantLimits>(tenantPath(tenant), signal),
  /** A number sets a field, null puts it back to the default, a field left out stays. */
  change: (
    tenant: string,
    changes: Partial<Record<SettingField, number | null>>
  ) =>
    api.patch<{ tenant: string; settings: Settings }>(
      tenantPath(tenant),
      changes
    ),
  reset: (tenant: string) => api.delete<{ tenant: string }>(tenantPath(tenant)),
  mine: (signal?: AbortSignal) => api.get<MyLimits>("/limits/mine", signal),
}
