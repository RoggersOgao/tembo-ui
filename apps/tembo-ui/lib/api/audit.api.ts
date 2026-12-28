// The engine's audit log, live events and counters, as the Tembo API passes them on. Only for the people who run
// the server. Shapes from the engine: crates/tembo-s3-api/src/audit.rs, audit/proof.rs, live.rs, live_cluster.rs.
import { api, apiUrl, query } from "./client"

export interface AuditKeys {
  node: string
  scheme: string
  publicKey: string
  /** TEMBO_AUDIT_SIGNING_KEY, TEMBO_AUDIT_SIGNING_KEY_FILE or "data folder" */
  source: string
  published: { node: string; publicKey: string }[]
}
export interface AuditRetention {
  defaultDays: number
  /** Days, by tenant, where not the default */
  tenants: Record<string, number>
}
export type AuditStatus =
  | { enabled: false; message: string }
  | {
      enabled: true
      node: string
      reads: boolean
      writers: number
      capacity: number
      queueDepth: number
      dropped: number
      written: number
      batches: number
      gapsRecorded: number
      flushErrors: number
      deliveryFailures: number
      retentionDays: number
      retentionOverrides: number
      webhook: boolean
      bucket: string | null
      signingKeySource: string
      publicKey: string
      /** The start of the oldest hour the log holds; null while empty, missing from older engines. */
      oldestMs?: number | null
      retention: AuditRetention
      keys: AuditKeys | null
    }

export interface AuditRecord {
  seq: number
  prev: string
  hash: string
  node: string
  tenant: string
  /** ms since 1970 */
  time: number
  duration_us: number
  principal?: string
  /** "operator": made by the dashboard for `principal` */
  via?: string
  principalName?: string
  member?: string
  access_key_id?: string
  source_ip?: string
  user_agent?: string
  action: string
  bucket?: string
  key?: string
  version_id?: string
  status: number
  error_code?: string
  request_id: string
  bytes_in: number
  bytes_out: number
  gap?: { dropped: number; from: number; to: number; reason: string }
}

export interface AuditVerdict {
  ok: boolean
  complete: boolean
  records: number
  batches: number
  checkpoints: number
  segments: number
  units: number
  uncheckedSignatures: number
  hours: { tenant: string; hour: string; schemes: string[] }[]
  firstBreak: {
    tenant: string
    node: string
    hour: string
    seq: number | null
    batch: string | null
    reason: string
  } | null
  next: string | null
}

/** What to look for. Times are ISO strings or ms; without `from`, the engine takes the last 24 hours. */
export interface AuditFilter {
  from?: string
  to?: string
  tenant?: string
  principal?: string
  action?: string
  bucket?: string
  prefix?: string
  result?: string
}

export type LiveStatus =
  | { enabled: false; message: string }
  | {
      enabled: true
      node: string
      connections: number
      watchedBuckets: number
      queued: number
      dropped: number
      written: number
      writeFailures: number
      staleHome: number
      overflows: number
      refused: number
      superseded: number
      deduplicated: number
      stalled: number
      cluster?: Record<string, number | string>
      stalledWrites: number | null
    }

export interface Metric {
  name: string
  help: string
  type: string
  value: number
  series: number
}

const filterQuery = (filter: AuditFilter, more: object = {}) =>
  query({ ...filter, ...more } as Record<string, string | undefined>)

export const auditApi = {
  status: (signal?: AbortSignal) =>
    api.get<AuditStatus>("/server/audit", signal),
  records: (filter: AuditFilter, cursor?: string, signal?: AbortSignal) =>
    api.get<{ items: AuditRecord[]; next: string | null }>(
      `/server/audit/records${filterQuery(filter, { cursor, limit: 50 })}`,
      signal
    ),
  verify: (
    filter: Pick<AuditFilter, "from" | "to" | "tenant">,
    cursor?: string,
    publicKey?: string
  ) =>
    api.get<AuditVerdict>(
      `/server/audit/verify${filterQuery(filter, { cursor, publicKey })}`
    ),
  setRetention: (input: { tenant: string; days: number | null }) =>
    api.patch<AuditRetention>("/server/audit/retention", input),
  /** Downloads, streamed by the server: opened as links, never read into the page. */
  exportUrl: (filter: AuditFilter) =>
    apiUrl(`/server/audit/export${filterQuery(filter)}`),
  bundleUrl: (filter: Pick<AuditFilter, "from" | "to" | "tenant">) =>
    apiUrl(`/server/audit/bundle${filterQuery(filter)}`),
  keyUrl: () => apiUrl("/server/audit/key"),

  live: (signal?: AbortSignal) => api.get<LiveStatus>("/server/live", signal),
  metrics: (signal?: AbortSignal) =>
    api.get<Metric[]>("/server/metrics", signal),
}
