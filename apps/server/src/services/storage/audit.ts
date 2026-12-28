// services/storage/audit.ts
//
// What the engine says about its audit log, its live event streams and its counters, under /_tembo/. Shapes come from
// the engine's own code: crates/tembo-s3-api/src/audit.rs, audit/proof.rs, live.rs, live_cluster.rs, admin.rs.
// The control token and the engine's address stay here: the browser only ever sees what these return.

import { ErrorCode } from "@intellisirn/api-utils"
import { logger } from "@intellisirn/logger"

import { ENV } from "../../config/config"
import { HttpError } from "../../utils/http-error"
import { db } from "@repo/database"

import { control } from "./engine"

/** GET /_tembo/audit/status: counted since the engine started, on this node. */
export interface AuditStatus {
  enabled: true
  node: string
  /** Reads (GET, HEAD) are written down too (TEMBO_AUDIT_READS). */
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
  /** TEMBO_AUDIT_SIGNING_KEY, TEMBO_AUDIT_SIGNING_KEY_FILE or "data folder" */
  signingKeySource: string
  /** Ed25519, as hex */
  publicKey: string
  /** The start of the oldest hour the log holds, null while empty; engines before it was reported leave it out. */
  oldestMs?: number | null
}

/** GET /_tembo/audit/key */
export interface AuditKeys {
  node: string
  scheme: string
  publicKey: string
  source: string
  /** Every key any node signed with, as kept beside the log. */
  published: { node: string; publicKey: string }[]
}

/** GET /_tembo/audit/retention: days, by tenant where not the default. */
export interface AuditRetention {
  defaultDays: number
  tenants: Record<string, number>
}

/** One record of the log, as GET /_tembo/audit gives it (`Record::item`). */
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
  member?: string
  /** "operator": made by this server's credential for `principal` (a person signed in here) */
  via?: string
  /** The name of the person `principal` names, when it is someone of this server's */
  principalName?: string
  access_key_id?: string
  source_ip?: string
  user_agent?: string
  /** PutObject, DeleteObjects… AuditGap for records that were lost */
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

/** GET /_tembo/audit/verify (`proof::Verdict`) */
export interface AuditVerdict {
  ok: boolean
  /** Everything asked was checked; else `next` goes on */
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

/** What a query of the log asks for: the names GET /_tembo/audit reads (`Filter::from_pairs`). */
export interface AuditFilter {
  from?: number
  to?: number
  tenant?: string
  principal?: string
  /** A comma list */
  action?: string
  bucket?: string
  prefix?: string
  result?: string
}

/** GET /_tembo/live (`Live::status`), and from /_tembo/live/metrics what the JSON lacks. */
export interface LiveStatus {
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
  /** In a cluster: events between nodes (`live_cluster::Net::status`) */
  cluster?: Record<string, number | string>
  /** tembo_http_stalled_writes_total: connections closed as the client read nothing */
  stalledWrites: number | null
}

/** A metric of GET /_tembo/metrics: its series added up. */
export interface Metric {
  name: string
  help: string
  type: string
  value: number
  series: number
}

const query = (pairs: Record<string, string | number | undefined>) => {
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(pairs))
    if (v !== undefined && v !== "") q.set(k, String(v))
  const s = q.toString()
  return s ? `?${s}` : ""
}

/**
 * A GET under /_tembo/ whose answer is not JSON: text, or a stream that may last long. The time limit is only for
 * the engine to start answering; after that, `signal` (the person leaving) is what ends it.
 */
async function controlRaw(
  what: string,
  path: string,
  signal?: AbortSignal
): Promise<globalThis.Response> {
  if (!ENV.TEMBO_CONTROL_TOKEN)
    throw new HttpError(
      ErrorCode.SERVICE_UNAVAILABLE,
      "The storage engine has no control token (TEMBO_CONTROL_TOKEN), so this cannot be read from here."
    )
  const abort = new AbortController()
  const timer = setTimeout(() => abort.abort(), 15_000)
  const stop = () => abort.abort()
  signal?.addEventListener("abort", stop, { once: true })
  let res: globalThis.Response
  try {
    res = await fetch(
      `${ENV.TEMBO_S3_ENDPOINT.replace(/\/+$/, "")}/_tembo/${path}`,
      {
        headers: { "x-tembo-control-token": ENV.TEMBO_CONTROL_TOKEN },
        signal: abort.signal,
      }
    )
  } catch (error) {
    logger.error(
      `[engine] ${what} failed: the storage engine could not be reached`,
      { error: (error as Error).message }
    )
    throw new HttpError(
      ErrorCode.SERVICE_UNAVAILABLE,
      "The storage engine is not responding. Please try again in a moment."
    )
  } finally {
    clearTimeout(timer)
  }
  if (!res.ok) {
    signal?.removeEventListener("abort", stop)
    const answer = (await res.json().catch(() => ({}))) as { error?: string }
    const message = answer.error ?? `The storage engine said ${res.status}`
    if (res.status === 404) throw new HttpError(ErrorCode.NOT_FOUND, message)
    if (res.status === 409 || res.status === 412)
      throw new HttpError(ErrorCode.CONFLICT, message)
    if (res.status < 500) throw new HttpError(ErrorCode.BAD_REQUEST, message)
    throw new Error(`${what}: ${message}`)
  }
  return res
}

/** The engine says 409 when a part of it is turned off: then that is the answer, not a failure. */
async function unlessOff<T>(
  run: () => Promise<T>
): Promise<T | { enabled: false; message: string }> {
  try {
    return await run()
  } catch (error) {
    if (error instanceof HttpError && error.code === ErrorCode.CONFLICT)
      return { enabled: false, message: error.message }
    throw error
  }
}

/** Prometheus' text format, each metric's series added up. */
export function parseMetrics(text: string): Metric[] {
  const found = new Map<string, Metric>()
  const of = (name: string) => {
    let m = found.get(name)
    if (!m) {
      m = { name, help: "", type: "untyped", value: 0, series: 0 }
      found.set(name, m)
    }
    return m
  }
  for (const raw of text.split("\n")) {
    const line = raw.trim()
    if (!line) continue
    const meta = /^# (HELP|TYPE) (\S+) ?(.*)$/.exec(line)
    if (meta) {
      const m = of(meta[2]!)
      if (meta[1] === "HELP") m.help = meta[3] ?? ""
      else m.type = meta[3] || "untyped"
      continue
    }
    if (line.startsWith("#")) continue
    const sample = /^([a-zA-Z_:][a-zA-Z0-9_:]*)(\{.*\})?\s+(\S+)/.exec(line)
    if (!sample) continue
    const value = Number(sample[3])
    if (!Number.isFinite(value)) continue
    const m = of(sample[1]!)
    m.value += value
    m.series += 1
  }
  return [...found.values()].filter((m) => m.series > 0)
}

export const audit = {
  status: () =>
    unlessOff(() =>
      control<AuditStatus>("read the audit log's status", "audit/status")
    ),
  keys: () => control<AuditKeys>("read the audit log's keys", "audit/key"),
  retention: () =>
    control<AuditRetention>(
      "read the audit log's retention",
      "audit/retention"
    ),
  /** Days to keep a tenant's records; null: back to the default. */
  setRetention: (tenant: string, days: number | null) =>
    control<AuditRetention>(
      "change the audit log's retention",
      "audit/retention",
      {
        method: "POST",
        body: { tenant, days },
      }
    ),
  page: async (filter: AuditFilter, cursor?: string, limit?: number) => {
    const page = await control<{ items: AuditRecord[]; next: string | null }>(
      "read the audit log",
      `audit${query({ ...filter, cursor, limit })}`,
      { timeoutMs: 60_000 }
    )
    return { ...page, items: await withNames(page.items) }
  },
  verify: (
    filter: Pick<AuditFilter, "from" | "to" | "tenant">,
    cursor?: string,
    publicKey?: string
  ) =>
    control<AuditVerdict>(
      "verify the audit log",
      `audit/verify${query({ ...filter, cursor, publicKey })}`,
      // A call reads at most its budget of objects, then answers with where to go on
      { timeoutMs: 120_000 }
    ),
  /** Every record that matches, as JSON lines, streamed. */
  export: (filter: AuditFilter, signal?: AbortSignal) =>
    controlRaw(
      "export the audit log",
      `audit/export${query({ ...filter })}`,
      signal
    ),
  /** The hours asked with their markers and checkpoints: what an auditor checks with nothing but a public key. */
  bundle: (
    filter: Pick<AuditFilter, "from" | "to" | "tenant">,
    signal?: AbortSignal
  ) =>
    controlRaw(
      "make a bundle of the audit log",
      `audit/bundle${query({ ...filter })}`,
      signal
    ),

  live: () =>
    unlessOff(async () => {
      const status = await control<
        Omit<LiveStatus, "enabled" | "stalledWrites">
      >("read the live events", "live")
      // The one number only the Prometheus text has
      let stalledWrites: number | null = null
      try {
        const text = await (
          await controlRaw("read the live events' metrics", "live/metrics")
        ).text()
        stalledWrites =
          parseMetrics(text).find(
            (m) => m.name === "tembo_http_stalled_writes_total"
          )?.value ?? null
      } catch {
        // Not knowing one counter is no reason to fail the card
      }
      return { ...status, enabled: true as const, stalledWrites }
    }),

  metrics: async () =>
    parseMetrics(
      await (await controlRaw("read the engine's metrics", "metrics")).text()
    ),
}

/** The names of the people the records name: one look-up per page. */
async function withNames(items: AuditRecord[]): Promise<AuditRecord[]> {
  const ids = [
    ...new Set(items.flatMap((r) => [r.principal, r.member]).filter(Boolean)),
  ] as string[]
  if (!ids.length) return items
  const people = await db.user
    .findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true, email: true },
    })
    .catch(() => [])
  const names = new Map(people.map((p) => [p.id, p.name || p.email]))
  return items.map((r) => {
    const name = r.principal ? names.get(r.principal) : undefined
    return name ? { ...r, principalName: name } : r
  })
}
