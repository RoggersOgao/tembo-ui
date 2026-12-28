// services/storage/engine.ts
//
// The only file that talks to the Tembo storage engine. It speaks S3, so this is the AWS SDK pointed at our own
// server. Everything above works with plain values and never sees an S3 type.

import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CopyObjectCommand,
  CreateBucketCommand,
  CreateMultipartUploadCommand,
  DeleteBucketCommand,
  DeleteBucketCorsCommand,
  DeleteBucketEncryptionCommand,
  DeleteBucketLifecycleCommand,
  DeleteBucketPolicyCommand,
  DeleteBucketReplicationCommand,
  DeleteBucketWebsiteCommand,
  DeleteObjectsCommand,
  GetBucketCorsCommand,
  GetBucketEncryptionCommand,
  GetBucketLifecycleConfigurationCommand,
  GetBucketNotificationConfigurationCommand,
  GetBucketPolicyCommand,
  GetBucketReplicationCommand,
  GetBucketVersioningCommand,
  GetBucketWebsiteCommand,
  GetObjectCommand,
  GetObjectLockConfigurationCommand,
  GetObjectTaggingCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  ListObjectVersionsCommand,
  PutBucketCorsCommand,
  PutBucketEncryptionCommand,
  PutBucketLifecycleConfigurationCommand,
  PutBucketNotificationConfigurationCommand,
  PutBucketPolicyCommand,
  PutBucketReplicationCommand,
  PutBucketVersioningCommand,
  PutBucketWebsiteCommand,
  PutObjectCommand,
  RenameObjectCommand,
  RestoreObjectCommand,
  S3Client,
  S3ServiceException,
  UploadPartCommand,
  type Event,
  type LifecycleRule,
  type StorageClass,
  type TransitionStorageClass,
} from "@aws-sdk/client-s3"
import { getSignedUrl } from "@aws-sdk/s3-request-presigner"
import type { Readable } from "stream"
import { ErrorCode } from "@intellisirn/api-utils"
import { logger } from "@intellisirn/logger"

import { ENV } from "../../config/config"
import { actingFor, TENANT_HEADER } from "./acting"

/**
 * GET of a file with Tembo's own query names (`tembo-stream`, `tembo-thumbnail`), signed: they are added before
 * signing, so the signature covers them.
 */
async function temboGet(
  bucket: string,
  key: string,
  query: Record<string, string>,
  headers: Record<string, string> = {},
  timeoutMs = 15000
) {
  const command = withQuery(
    new GetObjectCommand({ Bucket: bucket, Key: key }),
    query
  )
  const url = await getSignedUrl(presignS3, forTenant(command), {
    expiresIn: 60,
  })
  const answer = await fetch(url, {
    headers,
    signal: AbortSignal.timeout(timeoutMs),
  })
  // The person's request rate, used up for now
  if (
    answer.status === 503 &&
    (
      await answer
        .clone()
        .text()
        .catch(() => "")
    ).includes("SlowDown")
  )
    throw tooMany(answer.headers.get("retry-after"))
  return answer
}

/** The query names each command is to carry, for the one middleware that adds them. */
const queries = new WeakMap<object, Record<string, string>>()

/** Said once: an engine that makes no pictures is a fact about its image, not about each file */
let warnedNoRenderer = false

/** When each kind of refusal of a thumbnail was last logged: once every ten minutes each, not once per file */
const refusalsLogged = new Map<number, number>()
function noteRefusal(status: number, reason: string) {
  const now = Date.now()
  if (now - (refusalsLogged.get(status) ?? 0) < 600_000) return
  refusalsLogged.set(status, now)
  logger.warn(
    "The engine did not make a thumbnail; this server makes it instead",
    { status, reason }
  )
}

/**
 * Adds query names to a command before it is signed, so the signature covers them. Called again on the same command
 * (a stream request made for a person), it adds to the same names: one middleware per command, as the SDK requires.
 */
function withQuery<C extends GetObjectCommand>(
  command: C,
  query: Record<string, string>
): C {
  const known = queries.get(command)
  if (known) {
    Object.assign(known, query)
    return command
  }
  const all = { ...query }
  queries.set(command, all)
  command.middlewareStack.add(
    (next) => (args) => {
      const request = args.request as { query?: Record<string, string> }
      request.query = { ...request.query, ...all }
      return next(args)
    },
    { step: "build", name: "temboQuery" }
  )
  return command
}

/**
 * A link signed for the person asked for now carries their id in its address (`?x-tembo-tenant=`), where the
 * signature covers it: whoever opens it is held to their limits, as the requests this server sends are.
 */
const forTenant = <C extends GetObjectCommand>(command: C): C => {
  const tenant = actingFor()
  return tenant ? withQuery(command, { [TENANT_HEADER]: tenant }) : command
}

/** A video's adaptive stream, as the engine tells it (`?tembo-stream`), with addresses a browser can open. */
/** What `engine.media` says of a file */
export interface MediaInfo {
  kind: "image" | "video" | "audio"
  width: number | null
  height: number | null
  durationMs: number | null
  hasAudio: boolean | null
}

export interface StreamStatus {
  state: "queued" | "encoding" | "ready" | "failed"
  /** 0 to 1, while encoding */
  progress: number
  error: string | null
  /** The quality levels made, such as h264_1080p */
  rungs: string[]
  /** The HLS master playlist, as soon as it can be played (its 360p is made first, larger sizes join it under a new
   * address while `state` is still "encoding"): on the public address, open to anyone holding it until `expiresAt` */
  master: string | null
  dash: string | null
  poster: string | null
  /** A WebVTT storyboard of seek-bar pictures */
  thumbnails: string | null
  expiresAt: string | null
}
import { HttpError, notFound } from "../../utils/http-error"

const clientFor = (endpoint: string) =>
  new S3Client({
    endpoint,
    region: ENV.TEMBO_S3_REGION,
    credentials: {
      accessKeyId: ENV.TEMBO_S3_ACCESS_KEY,
      secretAccessKey: ENV.TEMBO_S3_SECRET_KEY,
    },
    forcePathStyle: true, // http://host/bucket/key: works without DNS records for every bucket
    // The SDK's newer checksums wrap the body in a format the engine does not read
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
    // One retry, after the SDK's backoff: a person held back by their request rate (503 SlowDown) hears so at
    // once, instead of after attempts that only use more of the same rate
    maxAttempts: 2,
  })

const s3 = clientFor(ENV.TEMBO_S3_ENDPOINT)
// Every request sent for a person says whom it is for (services/storage/acting.ts). Added before signing, so the
// signature covers it; requests of the system carry nothing and are not limited
s3.middlewareStack.add(
  (next) => (args) => {
    const tenant = actingFor()
    if (tenant) {
      const request = args.request as { headers?: Record<string, string> }
      request.headers = { ...request.headers, [TENANT_HEADER]: tenant }
    }
    return next(args)
  },
  { step: "build", name: "temboTenant" }
)
/** Signs links for this server's own use: the person goes in the address (`forTenant`), not in a header. */
const presignS3 = clientFor(ENV.TEMBO_S3_ENDPOINT)
/** Signs links people open themselves: a signature covers the host name, so it has to be the public one. */
const publicS3 = clientFor(ENV.TEMBO_S3_PUBLIC_ENDPOINT)

const codeOf = (error: unknown) =>
  error instanceof S3ServiceException
    ? error.name
    : (error as { name?: string })?.name
const statusOf = (error: unknown) =>
  (error as { $metadata?: { httpStatusCode?: number } })?.$metadata
    ?.httpStatusCode

/** The engine's `QuotaExceeded` (403) and `SlowDown` (503, with Retry-After), as answers a person can act on. */
function limitRefusal(error: unknown): HttpError | null {
  const code = codeOf(error)
  if (code === "QuotaExceeded") {
    const message = (error as Error).message || ""
    return new HttpError(
      ErrorCode.FORBIDDEN,
      // The engine's own words: "This bucket has reached its size limit.", "This account has reached its limit of files."
      message.includes("bucket")
        ? message
        : message.includes("files")
          ? "Your limit of files is reached. Delete some files to make room."
          : "Your storage quota is full. Delete some files to make room."
    )
  }
  if (code === "SlowDown") {
    const headers = (
      error as { $response?: { headers?: Record<string, string> } }
    )?.$response?.headers
    return tooMany(headers?.["retry-after"] ?? null)
  }
  return null
}

/** The engine's `SlowDown`: the person's request rate is used up for now. */
function tooMany(retryAfter: string | null): HttpError {
  const seconds = Number(retryAfter)
  return new HttpError(
    ErrorCode.TOO_MANY_REQUESTS,
    Number.isFinite(seconds) && seconds > 1
      ? `Too many requests, try again in ${Math.ceil(seconds)} seconds.`
      : "Too many requests, try again in a moment."
  )
}

/** Runs an engine call, and turns "cannot be reached" into an answer instead of a crash. */
async function call<T>(what: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    // A storage quota or a request rate the engine holds this account to: said plainly, whatever was asked
    const limited = limitRefusal(error)
    if (limited) throw limited
    if (statusOf(error)) throw error // the engine answered: the caller knows what its "no" means
    logger.error(
      `[engine] ${what} failed: the storage engine could not be reached`,
      {
        endpoint: ENV.TEMBO_S3_ENDPOINT,
        error: error instanceof Error ? error.message : error,
      }
    )
    throw new HttpError(
      ErrorCode.SERVICE_UNAVAILABLE,
      "The storage engine is not responding. Please try again in a moment."
    )
  }
}

export interface StoredObject {
  key: string
  size: number
  etag: string
  modifiedAt: string | null
  storageClass: string
}

export interface ObjectVersion {
  key: string
  versionId: string
  size: number
  modifiedAt: string | null
  latest: boolean
  /** Not a version but the note that the file was deleted. */
  deleted: boolean
}

/** Where a page of versions ended. */
export interface VersionMarker {
  key: string
  versionId?: string
}

/** From warm to cold. GLACIER and DEEP_ARCHIVE are archives: a file in them has to be unarchived to be read. */
export const STORAGE_CLASSES = [
  "STANDARD",
  "INTELLIGENT_TIERING",
  "STANDARD_IA",
  "ONEZONE_IA",
  "GLACIER_IR",
  "GLACIER",
  "DEEP_ARCHIVE",
] as const
export const ARCHIVES = ["GLACIER", "DEEP_ARCHIVE"]

export interface CorsRule {
  origins: string[]
  methods: string[]
  headers: string[]
  exposeHeaders: string[]
  maxAgeSeconds: number | null
}

export interface Notification {
  url: string
  events: string[]
  prefix: string
  suffix: string
}

/** How new files are encrypted unless their upload says: as the server does, with its key, or with one of its KMS keys. */
export type DefaultEncryption =
  | { kind: "none" }
  | { kind: "server" }
  | { kind: "kms"; keyId: string }

export interface BucketSettings {
  versioning: "off" | "on" | "paused"
  /** Who can read files without a key: nobody, everybody, or what a policy written over S3 says. */
  access: "private" | "public" | "custom"
  /** Days after which files, and older versions of them, are deleted. 0 is never. */
  deleteFilesAfter: number
  deleteVersionsAfter: number
  /** Files move to a colder class this many days after their upload. */
  moveAfter: { days: number; storageClass: string } | null
  /** Rules set over S3. They are listed by name only, and kept when the ones above change. */
  otherRules: string[]
  /** Which web pages may call the bucket from a browser. Null: the server's own rule. */
  cors: CorsRule[] | null
  /** Served as a web site: the page for a folder, and the one for a missing page. */
  website: { index: string; error: string | null } | null
  notifications: Notification[]
  defaultEncryption: DefaultEncryption
  /** Where every new file is copied: a bucket here, or "server:bucket" on another server. */
  copyTo: string | null
  objectLock: boolean
  encrypted: boolean
}

/** What the last check for damaged files found in one bucket. */
export interface BucketHealth {
  checkedAt: string
  /** Files read back and compared, older versions included. */
  checked: number
  damaged: {
    key: string
    versionId: string | null
    size: number
    reason: string
    foundAt: string
  }[]
}

interface IntegrityReport {
  finishedMs: number | null
  buckets: Record<string, { checked: number; damaged: number }>
  damaged: {
    bucket: string | null
    key: string
    versionId: string | null
    size: number
    reason: string
    foundMs: number
  }[]
}

export interface ObjectPage {
  folders: string[]
  objects: StoredObject[]
  /** Pass it back as `after` for the next page; null on the last one. */
  next: string | null
}

/** Reads a bucket as one of its snapshots has it (`?tembo-snapshot=`): added before signing, so it is signed. */
const asOf = <C extends { middlewareStack: unknown }>(
  command: C,
  snapshot?: string
): C => {
  if (snapshot)
    (command.middlewareStack as GetObjectCommand["middlewareStack"]).add(
      (next) => (args) => {
        const request = args.request as { query?: Record<string, string> }
        request.query = { ...request.query, "tembo-snapshot": snapshot }
        return next(args)
      },
      { step: "build", name: "temboSnapshot" }
    )
  return command
}

const clean = (etag?: string) => (etag ?? "").replace(/"/g, "")
/** Sorts after every key inside a folder, so a listing can step over a folder it has already seen. */
const END = "\u{10FFFF}"
const time = (date?: Date) =>
  date && !Number.isNaN(date.getTime()) ? date.toISOString() : null

/** The rules this dashboard and the @intellisirn/tembo package write. Any other is not ours to change. */
const FILES_RULE = "tembo-files"
const VERSIONS_RULE = "tembo-versions"
const MOVE_RULE = "tembo-move"
const OURS = [FILES_RULE, VERSIONS_RULE, MOVE_RULE]
const REMOTE_ARN = "arn:tembo:replication::"
const publicPolicy = (bucket: string) =>
  JSON.stringify({
    Version: "2012-10-17",
    Statement: [
      {
        Sid: "TemboPublicRead",
        Effect: "Allow",
        Principal: "*",
        Action: "s3:GetObject",
        Resource: `arn:aws:s3:::${bucket}/*`,
      },
    ],
  })

/** Asks for a setting. Null when the bucket has none. */
async function setting<T>(
  what: string,
  run: () => Promise<T>
): Promise<T | null> {
  try {
    return await call(what, run)
  } catch (error) {
    if (statusOf(error) === 404 && codeOf(error) !== "NoSuchBucket") return null
    throw error
  }
}

const lifecycleOf = async (bucket: string): Promise<LifecycleRule[]> =>
  (
    await setting("read lifecycle", () =>
      s3.send(new GetBucketLifecycleConfigurationCommand({ Bucket: bucket }))
    )
  )?.Rules ?? []

// The engine checks every file now and then; its report is read at most every half minute.
let integrity: { at: number; report: IntegrityReport | null } | null = null
const INTEGRITY_FRESH_MS = 30_000

async function integrityReport(): Promise<IntegrityReport | null> {
  if (!ENV.TEMBO_CONTROL_TOKEN) return null
  if (integrity && Date.now() - integrity.at < INTEGRITY_FRESH_MS)
    return integrity.report
  let report: IntegrityReport | null = null
  try {
    const res = await fetch(
      `${ENV.TEMBO_S3_ENDPOINT.replace(/\/+$/, "")}/_tembo/integrity`,
      {
        headers: { "x-tembo-control-token": ENV.TEMBO_CONTROL_TOKEN },
        signal: AbortSignal.timeout(5_000),
      }
    )
    // 409: the engine does not check its files (in memory, or turned off)
    if (res.ok)
      report = ((await res.json()) as { last: IntegrityReport | null }).last
    else if (res.status !== 409)
      logger.warn("Could not read the integrity report of the engine", {
        status: res.status,
      })
  } catch (error) {
    logger.warn("Could not read the integrity report of the engine", {
      error: (error as Error).message,
    })
  }
  integrity = { at: Date.now(), report }
  return report
}

/** What the engine runs with and how it is doing: GET /_tembo/health. Numbers are null where they do not apply. */
export interface ServerHealth {
  status: "ok" | "degraded"
  concerns: string[]
  version: string
  region: string
  uptimeSecs: number | null
  startedAtMs: number | null
  settings: {
    storage: "zero-copy" | "files" | "memory" | null
    dataDir: string | null
    coldDir: string | null
    encryptedAtRest: boolean
    sigv4: boolean | null
    port: number | null
    integrityEveryHours: number | null
    maxBodyBytes: number | null
    webhooksSigned: boolean
    webhooksToPrivateNetworks: boolean
    controlServer: boolean
  }
  ioUring: { available: boolean }
  zeroCopy: {
    health: string
    concerns: string[]
    ioUringActive: boolean
    rings: {
      total: number
      inFlight: number
      completed: number
      errors: number
      avgLatencyNs: number
    }
    operations: {
      iops: number
      bandwidthMbps: number
      latencyP50Us: number
      latencyP99Us: number
      latencyP999Us: number
      errorRate: number
    }
    scheduler: { queued: number; active: number; executed: number }
    backpressure: { available: number; waiting: number; capacity: number }
    cache: {
      entries: number
      sizeBytes: number
      hits: number
      misses: number
      hitRate: number
      evictions: number
    }
    memory: {
      liveBytes: number
      allocatedBytes: number
      freedBytes: number
      pressure: number
      smallBuffersFree: number
      registeredBuffers: number
    }
    openFiles: number
  } | null
  integrity: {
    running: boolean
    last:
      | (IntegrityReport & {
          checked: number
          intact: number
          fingerprinted: number
          bytes: number
          startedMs: number
        })
      | null
  } | null
  process: {
    rssBytes: number | null
    peakRssBytes: number | null
    /** The engine process's own threads, not the machine's. */
    threads: number | null
    openFiles: number | null
    pid: number
    /** CPUs the process may use. Older engines leave it out. */
    cpus?: number | null
    /** The machine's memory. Older engines leave it out. */
    machineMemoryBytes?: number | null
  } | null
}

export interface KmsKey {
  id: string
  description: string
  createdMs: number
  enabled: boolean
  /** The person who may encrypt with it; null: anyone. */
  owner: string | null
}

/** Another S3 server buckets can be copied to. Its secret never comes back. */
export interface RemoteServer {
  name: string
  endpoint: string
  region: string
  accessKeyId: string
  /** The person who may copy to it; null: anyone. */
  owner: string | null
  createdMs: number
}

/** Asks the engine about itself, under /_tembo/, with the control token. */
export async function control<T>(
  what: string,
  path: string,
  init: {
    method?: string
    body?: unknown
    timeoutMs?: number
    /** For whom it is asked (`x-tembo-tenant`), where the engine holds it to their quota: transactions */
    tenant?: string | null
  } = {}
): Promise<T> {
  if (!ENV.TEMBO_CONTROL_TOKEN)
    throw new HttpError(
      ErrorCode.SERVICE_UNAVAILABLE,
      "The storage engine has no control token (TEMBO_CONTROL_TOKEN), so this cannot be changed from here."
    )
  let res: globalThis.Response
  try {
    res = await fetch(
      `${ENV.TEMBO_S3_ENDPOINT.replace(/\/+$/, "")}/_tembo/${path}`,
      {
        method: init.method ?? "GET",
        headers: {
          "x-tembo-control-token": ENV.TEMBO_CONTROL_TOKEN,
          ...(init.body ? { "content-type": "application/json" } : {}),
          ...(init.tenant ? { [TENANT_HEADER]: init.tenant } : {}),
        },
        body: init.body ? JSON.stringify(init.body) : undefined,
        signal: AbortSignal.timeout(init.timeoutMs ?? 15_000),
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
  }
  const answer = (await res.json().catch(() => ({}))) as T & {
    error?: string
    code?: string
  }
  if (!res.ok) {
    const message = answer.error ?? `The storage engine said ${res.status}`
    // A transaction made for a person, over their quota: said as every other refusal of the quota
    const limited =
      answer.code === "QuotaExceeded"
        ? limitRefusal(Object.assign(new Error(message), { name: answer.code }))
        : null
    if (limited) throw limited
    if (res.status === 404) throw new HttpError(ErrorCode.NOT_FOUND, message)
    if (res.status === 409 || res.status === 412)
      throw new HttpError(ErrorCode.CONFLICT, message)
    // The engine cannot do it now (in a cluster: too few nodes answer), and says why
    if (res.status === 503)
      throw new HttpError(ErrorCode.SERVICE_UNAVAILABLE, message)
    if (res.status < 500) throw new HttpError(ErrorCode.BAD_REQUEST, message)
    throw new Error(`${what}: ${message}`)
  }
  return answer
}

export interface PendingTransaction {
  id: string
  startedAtMs: number
  /** Every change is made; only what follows (copies to other servers, events) is left. */
  committed: boolean
  operations: number
  /** Taking it back failed, so its files refuse changes until it is repaired, which is tried every 30 seconds. */
  heldBack: boolean
}

/** One change of a transaction, as the engine reads it. */
export type TransactionOperation =
  | { op: "copy"; key: string; from: { key: string }; ifNoneMatch?: "*" }
  | { op: "delete"; key: string }

export const engine = {
  /** Changes to files of one bucket that all happen or none do. At most 1,000. */
  transaction: (bucket: string, operations: TransactionOperation[]) =>
    control<{ id: string }>("make several changes at once", "transactions", {
      method: "POST",
      body: { bucket, operations },
      // Held to the quota of the bucket's owner when made for a person
      tenant: actingFor(),
      // Copies are names given to the same bytes, so even 1,000 are quick; this is for a busy disk
      timeoutMs: 120_000,
    }),

  /** Transactions not yet finished: being made, or being taken back after a failure. */
  transactions: () =>
    control<PendingTransaction[]>(
      "list the transactions in progress",
      "transactions"
    ),

  serverHealth: () =>
    control<ServerHealth>("read the health of the engine", "health"),
  startIntegrityCheck: () =>
    control<{ started: boolean }>(
      "start a check for damaged files",
      "integrity",
      { method: "POST" }
    ),

  kmsKeys: () => control<KmsKey[]>("list KMS keys", "kms"),
  createKmsKey: (input: {
    id?: string
    description?: string
    owner: string | null
  }) =>
    control<KmsKey>("make a KMS key", "kms", { method: "POST", body: input }),
  enableKmsKey: (id: string, enabled: boolean) =>
    control<KmsKey>("change a KMS key", `kms/${encodeURIComponent(id)}`, {
      method: "POST",
      body: { enabled },
    }),

  remotes: () => control<RemoteServer[]>("list servers", "remotes"),
  saveRemote: (input: {
    name: string
    endpoint: string
    region?: string
    accessKeyId: string
    secretAccessKey: string
    owner: string | null
  }) =>
    control<RemoteServer>("add a server", "remotes", {
      method: "POST",
      body: { ...input, owner: input.owner ?? undefined },
    }),
  removeRemote: (name: string) =>
    control<unknown>("forget a server", `remotes/${encodeURIComponent(name)}`, {
      method: "DELETE",
    }),

  /** What the last check for damaged files found in this bucket. Null when files are not checked, or not yet. */
  async health(bucket: string): Promise<BucketHealth | null> {
    const report = await integrityReport()
    if (!report?.finishedMs) return null
    return {
      checkedAt: new Date(report.finishedMs).toISOString(),
      checked: report.buckets[bucket]?.checked ?? 0,
      damaged: report.damaged
        .filter((d) => d.bucket === bucket)
        .map((d) => ({
          key: d.key,
          versionId: d.versionId,
          size: d.size,
          reason: d.reason,
          foundAt: new Date(d.foundMs).toISOString(),
        })),
    }
  },

  async createBucket(bucket: string): Promise<void> {
    try {
      await call("create bucket", () =>
        s3.send(new CreateBucketCommand({ Bucket: bucket }))
      )
    } catch (error) {
      if (
        ["BucketAlreadyExists", "BucketAlreadyOwnedByYou"].includes(
          codeOf(error) ?? ""
        )
      ) {
        throw new HttpError(
          ErrorCode.CONFLICT,
          "This bucket name is already taken",
          "name"
        )
      }
      throw error
    }
  },

  async deleteBucket(bucket: string): Promise<void> {
    try {
      await call("delete bucket", () =>
        s3.send(new DeleteBucketCommand({ Bucket: bucket }))
      )
    } catch (error) {
      if (codeOf(error) === "BucketNotEmpty") {
        throw new HttpError(
          ErrorCode.CONFLICT,
          "This bucket still has files or older versions in it. Empty it first."
        )
      }
      if (codeOf(error) === "BucketHasSnapshots") {
        throw new HttpError(
          ErrorCode.CONFLICT,
          "This bucket has snapshots or a snapshot schedule. Delete them in its Snapshots tab first."
        )
      }
      if (codeOf(error) !== "NoSuchBucket") throw error // already gone is what we wanted
    }
  },

  /**
   * One page of a bucket. With `delimiter`, what lies deeper than the prefix is folded into folders.
   *
   * Pages are followed with StartAfter, so a page can end between two keys of our choosing and `next` is a plain key.
   */
  async list(
    bucket: string,
    options: {
      prefix?: string
      delimiter?: boolean
      after?: string
      limit: number
      /** As this snapshot of the bucket has it. */
      snapshot?: string
    }
  ): Promise<ObjectPage> {
    const { prefix = "", delimiter = false, limit } = options
    const folders = new Set<string>()
    const objects: StoredObject[] = []
    let after = options.after

    for (;;) {
      const page = await call("list", () =>
        s3.send(
          asOf(
            new ListObjectsV2Command({
              Bucket: bucket,
              Prefix: prefix || undefined,
              Delimiter: delimiter ? "/" : undefined,
              StartAfter: after,
              MaxKeys: Math.min(
                1000,
                Math.max(1, limit - folders.size - objects.length)
              ),
            }),
            options.snapshot
          )
        )
      )
      const pageFolders = (page.CommonPrefixes ?? []).flatMap(
        (p) => p.Prefix ?? []
      )
      const pageObjects = page.Contents ?? []
      pageFolders.forEach((f) => folders.add(f))
      for (const o of pageObjects) {
        if (!o.Key || o.Key === prefix) continue // the empty object that stands for the folder itself
        objects.push({
          key: o.Key,
          size: Number(o.Size ?? 0),
          etag: clean(o.ETag),
          modifiedAt: time(o.LastModified),
          storageClass: o.StorageClass ?? "STANDARD",
        })
      }
      if (!page.IsTruncated)
        return { folders: [...folders], objects, next: null }

      // Where this page ended. A folder is stepped over as a whole, or its every file would be read.
      const candidates = [
        pageObjects.at(-1)?.Key,
        pageFolders.length ? pageFolders.at(-1)! + END : undefined,
      ]
      const ended = candidates
        .filter((c): c is string => !!c)
        .sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)))
        .at(-1)
      if (!ended || ended === after)
        return { folders: [...folders], objects, next: null }
      after = ended
      if (folders.size + objects.length >= limit)
        return { folders: [...folders], objects, next: after }
    }
  },

  async settings(bucket: string): Promise<BucketSettings> {
    const Bucket = bucket
    const [
      versioning,
      policy,
      rules,
      lock,
      encryption,
      cors,
      website,
      notifications,
      replication,
    ] = await Promise.all([
      call("read versioning", () =>
        s3.send(new GetBucketVersioningCommand({ Bucket }))
      ),
      setting("read policy", () =>
        s3.send(new GetBucketPolicyCommand({ Bucket }))
      ),
      lifecycleOf(bucket),
      setting("read object lock", () =>
        s3.send(new GetObjectLockConfigurationCommand({ Bucket }))
      ),
      setting("read encryption", () =>
        s3.send(new GetBucketEncryptionCommand({ Bucket }))
      ),
      setting("read cors", () => s3.send(new GetBucketCorsCommand({ Bucket }))),
      setting("read website", () =>
        s3.send(new GetBucketWebsiteCommand({ Bucket }))
      ),
      call("read notifications", () =>
        s3.send(new GetBucketNotificationConfigurationCommand({ Bucket }))
      ),
      setting("read replication", () =>
        s3.send(new GetBucketReplicationCommand({ Bucket }))
      ),
    ])
    const ours = (id: string) =>
      rules.find((r) => r.ID === id && r.Status === "Enabled")
    const move = ours(MOVE_RULE)?.Transitions?.[0]
    const sse =
      encryption?.ServerSideEncryptionConfiguration?.Rules?.[0]
        ?.ApplyServerSideEncryptionByDefault
    const destination = replication?.ReplicationConfiguration?.Rules?.find(
      (r) => r.Status === "Enabled"
    )?.Destination?.Bucket
    return {
      versioning:
        versioning.Status === "Enabled"
          ? "on"
          : versioning.Status === "Suspended"
            ? "paused"
            : "off",
      access: !policy?.Policy
        ? "private"
        : policy.Policy.includes("TemboPublicRead")
          ? "public"
          : "custom",
      deleteFilesAfter: ours(FILES_RULE)?.Expiration?.Days ?? 0,
      deleteVersionsAfter:
        ours(VERSIONS_RULE)?.NoncurrentVersionExpiration?.NoncurrentDays ?? 0,
      moveAfter:
        move?.Days && move.StorageClass
          ? { days: move.Days, storageClass: move.StorageClass }
          : null,
      otherRules: rules
        .filter((r) => !OURS.includes(r.ID ?? ""))
        .map((r) => r.ID || "Unnamed rule"),
      cors: cors?.CORSRules?.length
        ? cors.CORSRules.map((r) => ({
            origins: r.AllowedOrigins ?? [],
            methods: r.AllowedMethods ?? [],
            headers: r.AllowedHeaders ?? [],
            exposeHeaders: r.ExposeHeaders ?? [],
            maxAgeSeconds: r.MaxAgeSeconds ?? null,
          }))
        : null,
      website: website?.IndexDocument?.Suffix
        ? {
            index: website.IndexDocument.Suffix,
            error: website.ErrorDocument?.Key ?? null,
          }
        : null,
      notifications: (notifications.TopicConfigurations ?? []).map((t) => {
        const rule = (name: string) =>
          t.Filter?.Key?.FilterRules?.find(
            (r) => r.Name?.toLowerCase() === name
          )?.Value ?? ""
        return {
          url: t.TopicArn ?? "",
          events: (t.Events ?? []) as string[],
          prefix: rule("prefix"),
          suffix: rule("suffix"),
        }
      }),
      defaultEncryption: !sse
        ? { kind: "none" }
        : sse.SSEAlgorithm === "aws:kms"
          ? { kind: "kms", keyId: sse.KMSMasterKeyID ?? "" }
          : { kind: "server" },
      copyTo: !destination
        ? null
        : destination.startsWith(REMOTE_ARN)
          ? destination.slice(REMOTE_ARN.length)
          : (destination.split(":").pop() ?? null),
      objectLock:
        lock?.ObjectLockConfiguration?.ObjectLockEnabled === "Enabled",
      encrypted: !!encryption,
    }
  },

  async setVersioning(bucket: string, on: boolean): Promise<void> {
    try {
      await call("change versioning", () =>
        s3.send(
          new PutBucketVersioningCommand({
            Bucket: bucket,
            VersioningConfiguration: { Status: on ? "Enabled" : "Suspended" },
          })
        )
      )
    } catch (error) {
      if (codeOf(error) === "InvalidBucketState")
        throw new HttpError(
          ErrorCode.CONFLICT,
          "A bucket with object lock, or one that is replicated, always keeps versions",
          "versioning"
        )
      throw error
    }
  },

  async setPublic(bucket: string, on: boolean): Promise<void> {
    try {
      await call("change policy", () =>
        on
          ? s3.send(
              new PutBucketPolicyCommand({
                Bucket: bucket,
                Policy: publicPolicy(bucket),
              })
            )
          : s3.send(new DeleteBucketPolicyCommand({ Bucket: bucket }))
      )
    } catch (error) {
      if (codeOf(error) === "AccessDenied")
        throw new HttpError(
          ErrorCode.CONFLICT,
          "Public access is blocked on this bucket (its public access block, set over S3)",
          "publicRead"
        )
      throw error
    }
  },

  async setExpiry(
    bucket: string,
    days: {
      files?: number
      versions?: number
      move?: { days: number; storageClass: string } | null
    }
  ): Promise<void> {
    let rules = await lifecycleOf(bucket)
    const replace = (id: string, rule: LifecycleRule | null) => {
      rules = [...rules.filter((r) => r.ID !== id), ...(rule ? [rule] : [])]
    }
    const all = { Status: "Enabled", Filter: { Prefix: "" } } as const
    if (days.files !== undefined)
      replace(
        FILES_RULE,
        days.files
          ? { ...all, ID: FILES_RULE, Expiration: { Days: days.files } }
          : null
      )
    if (days.versions !== undefined) {
      replace(
        VERSIONS_RULE,
        days.versions
          ? {
              ...all,
              ID: VERSIONS_RULE,
              NoncurrentVersionExpiration: { NoncurrentDays: days.versions },
              Expiration: { ExpiredObjectDeleteMarker: true },
            }
          : null
      )
    }
    if (days.move !== undefined) {
      const move = days.move
      replace(
        MOVE_RULE,
        move
          ? {
              ...all,
              ID: MOVE_RULE,
              Transitions: [
                {
                  Days: move.days,
                  StorageClass: move.storageClass as TransitionStorageClass,
                },
              ],
            }
          : null
      )
    }
    await call("change lifecycle", () =>
      rules.length
        ? s3.send(
            new PutBucketLifecycleConfigurationCommand({
              Bucket: bucket,
              LifecycleConfiguration: { Rules: rules },
            })
          )
        : s3.send(new DeleteBucketLifecycleCommand({ Bucket: bucket }))
    )
  },

  async setCors(bucket: string, rules: CorsRule[] | null): Promise<void> {
    const CORSRules = (rules ?? []).map((r) => ({
      AllowedOrigins: r.origins,
      AllowedMethods: r.methods,
      AllowedHeaders: r.headers.length ? r.headers : undefined,
      ExposeHeaders: r.exposeHeaders.length ? r.exposeHeaders : undefined,
      MaxAgeSeconds: r.maxAgeSeconds ?? undefined,
    }))
    await call("change cors", () =>
      CORSRules.length
        ? s3.send(
            new PutBucketCorsCommand({
              Bucket: bucket,
              CORSConfiguration: { CORSRules },
            })
          )
        : s3.send(new DeleteBucketCorsCommand({ Bucket: bucket }))
    )
  },

  async setWebsite(
    bucket: string,
    site: { index: string; error: string | null } | null
  ): Promise<void> {
    await call("change website", () =>
      site
        ? s3.send(
            new PutBucketWebsiteCommand({
              Bucket: bucket,
              WebsiteConfiguration: {
                IndexDocument: { Suffix: site.index },
                ErrorDocument: site.error ? { Key: site.error } : undefined,
              },
            })
          )
        : s3.send(new DeleteBucketWebsiteCommand({ Bucket: bucket }))
    )
  },

  /** The engine sends each address a test delivery once saved. */
  async setNotifications(bucket: string, list: Notification[]): Promise<void> {
    const TopicConfigurations = list.map((n, i) => {
      const FilterRules = [
        ...(n.prefix ? [{ Name: "prefix" as const, Value: n.prefix }] : []),
        ...(n.suffix ? [{ Name: "suffix" as const, Value: n.suffix }] : []),
      ]
      return {
        Id: `tembo-${i + 1}`,
        TopicArn: n.url,
        Events: n.events as Event[],
        Filter: FilterRules.length ? { Key: { FilterRules } } : undefined,
      }
    })
    await call("change notifications", () =>
      s3.send(
        new PutBucketNotificationConfigurationCommand({
          Bucket: bucket,
          NotificationConfiguration: { TopicConfigurations },
        })
      )
    )
  },

  async setDefaultEncryption(
    bucket: string,
    value: DefaultEncryption
  ): Promise<void> {
    await call("change encryption", () =>
      value.kind === "none"
        ? s3.send(new DeleteBucketEncryptionCommand({ Bucket: bucket }))
        : s3.send(
            new PutBucketEncryptionCommand({
              Bucket: bucket,
              ServerSideEncryptionConfiguration: {
                Rules: [
                  {
                    ApplyServerSideEncryptionByDefault:
                      value.kind === "kms"
                        ? {
                            SSEAlgorithm: "aws:kms",
                            KMSMasterKeyID: value.keyId,
                          }
                        : { SSEAlgorithm: "AES256" },
                  },
                ],
              },
            })
          )
    )
  },

  /** Copies every new file to a bucket here, or "server:bucket" on another server. Null stops it. */
  async setCopyTo(bucket: string, target: string | null): Promise<void> {
    const [server, other] = target?.includes(":")
      ? target.split(":", 2)
      : [undefined, target]
    const arn = server
      ? `${REMOTE_ARN}${server}:${other}`
      : `arn:aws:s3:::${other}`
    const Rules = [
      {
        ID: "tembo-copy",
        Status: "Enabled" as const,
        Priority: 1,
        Filter: { Prefix: "" },
        Destination: { Bucket: arn },
        DeleteMarkerReplication: { Status: "Disabled" as const },
      },
    ]
    await call("change replication", () =>
      target
        ? s3.send(
            new PutBucketReplicationCommand({
              Bucket: bucket,
              ReplicationConfiguration: { Role: "tembo", Rules },
            })
          )
        : s3.send(new DeleteBucketReplicationCommand({ Bucket: bucket }))
    )
  },

  /** Moves a file to another storage class, keeping everything else about it. */
  async setStorageClass(
    bucket: string,
    key: string,
    storageClass: string
  ): Promise<void> {
    const source = `${bucket}/${key.split("/").map(encodeURIComponent).join("/")}`
    try {
      await call("change storage class", () =>
        s3.send(
          new CopyObjectCommand({
            Bucket: bucket,
            Key: key,
            CopySource: source,
            StorageClass: storageClass as StorageClass,
            MetadataDirective: "COPY",
          })
        )
      )
    } catch (error) {
      if (statusOf(error) === 404) throw notFound("File")
      throw error
    }
  },

  /** Makes an archived file readable for some days. True when a copy was made, false when only its days changed. */
  async unarchive(bucket: string, key: string, days: number): Promise<boolean> {
    try {
      const out = await call("unarchive", () =>
        s3.send(
          new RestoreObjectCommand({
            Bucket: bucket,
            Key: key,
            RestoreRequest: { Days: days },
          })
        )
      )
      return out.$metadata.httpStatusCode === 202
    } catch (error) {
      if (statusOf(error) === 404) throw notFound("File")
      if (codeOf(error) === "InvalidObjectState")
        throw new HttpError(
          ErrorCode.BAD_REQUEST,
          "This file is not archived: it can be read as it is"
        )
      throw error
    }
  },

  /** A new name for a file, at once whatever its size. */
  /** A copy of a file in another bucket or under another name, made by the engine: the bytes do not pass through here. */
  async copy(
    from: { bucket: string; key: string; versionId?: string },
    to: { bucket: string; key: string }
  ): Promise<void> {
    const source = `${from.bucket}/${from.key.split("/").map(encodeURIComponent).join("/")}${from.versionId ? `?versionId=${encodeURIComponent(from.versionId)}` : ""}`
    try {
      await call("copy", () =>
        s3.send(
          new CopyObjectCommand({
            Bucket: to.bucket,
            Key: to.key,
            CopySource: source,
            MetadataDirective: "COPY",
          })
        )
      )
    } catch (error) {
      if (statusOf(error) === 404) throw notFound("File")
      throw error
    }
  },

  async rename(bucket: string, key: string, to: string): Promise<void> {
    try {
      await call("rename", () =>
        s3.send(
          new RenameObjectCommand({
            Bucket: bucket,
            Key: to,
            RenameSource: `${bucket}/${key.split("/").map(encodeURIComponent).join("/")}`,
          })
        )
      )
    } catch (error) {
      if (statusOf(error) === 404) throw notFound("File")
      if (statusOf(error) === 412)
        throw new HttpError(
          ErrorCode.CONFLICT,
          "There already is a file with that name",
          "to"
        )
      throw error
    }
  },

  /** One page of everything kept in a bucket: files, their older versions, and the notes of deleted ones. Newest first per file. */
  async versions(
    bucket: string,
    options: { prefix?: string; after?: VersionMarker; limit?: number }
  ): Promise<{ versions: ObjectVersion[]; next: VersionMarker | null }> {
    const page = await call("list versions", () =>
      s3.send(
        new ListObjectVersionsCommand({
          Bucket: bucket,
          Prefix: options.prefix || undefined,
          KeyMarker: options.after?.key,
          VersionIdMarker: options.after?.versionId,
          MaxKeys: options.limit ?? 1000,
        })
      )
    )
    const view = (
      v: {
        Key?: string
        VersionId?: string
        Size?: number
        LastModified?: Date
        IsLatest?: boolean
      },
      deleted: boolean
    ): ObjectVersion => ({
      key: v.Key ?? "",
      versionId: v.VersionId ?? "null",
      size: Number(v.Size ?? 0),
      modifiedAt: time(v.LastModified),
      latest: !!v.IsLatest,
      deleted,
    })
    return {
      versions: [
        ...(page.Versions ?? []).map((v) => view(v, false)),
        ...(page.DeleteMarkers ?? []).map((v) => view(v, true)),
      ],
      next:
        page.IsTruncated && page.NextKeyMarker
          ? { key: page.NextKeyMarker, versionId: page.NextVersionIdMarker }
          : null,
    }
  },

  /** Puts an older version back on top, as a new one. */
  async restoreVersion(
    bucket: string,
    key: string,
    versionId: string
  ): Promise<void> {
    const source = `${bucket}/${key.split("/").map(encodeURIComponent).join("/")}?versionId=${encodeURIComponent(versionId)}`
    try {
      await call("restore version", () =>
        s3.send(
          new CopyObjectCommand({
            Bucket: bucket,
            Key: key,
            CopySource: source,
          })
        )
      )
    } catch (error) {
      if (statusOf(error) === 404) throw notFound("Version")
      throw error
    }
  },

  async tags(bucket: string, key: string): Promise<Record<string, string>> {
    const found = await setting("read tags", () =>
      s3.send(new GetObjectTaggingCommand({ Bucket: bucket, Key: key }))
    )
    return Object.fromEntries(
      (found?.TagSet ?? []).map((t) => [t.Key ?? "", t.Value ?? ""])
    )
  },

  /** Where anyone can open a file without a key, or null when they cannot. Asked the way a stranger would. */
  async publicUrl(bucket: string, key: string): Promise<string | null> {
    const path = `/${bucket}/${key.split("/").map(encodeURIComponent).join("/")}`
    const answer = await fetch(
      ENV.TEMBO_S3_ENDPOINT.replace(/\/+$/, "") + path,
      { method: "HEAD", signal: AbortSignal.timeout(5000) }
    ).catch(() => null)
    return answer?.ok
      ? ENV.TEMBO_S3_PUBLIC_ENDPOINT.replace(/\/+$/, "") + path
      : null
  },

  async head(bucket: string, key: string) {
    try {
      const head = await call("head", () =>
        s3.send(new HeadObjectCommand({ Bucket: bucket, Key: key }))
      )
      const until = /expiry-date="([^"]+)"/.exec(head.Restore ?? "")?.[1]
      return {
        key,
        size: Number(head.ContentLength ?? 0),
        contentType: head.ContentType ?? "application/octet-stream",
        etag: clean(head.ETag),
        lastModified: time(head.LastModified),
        storageClass: head.StorageClass ?? "STANDARD",
        /** An archived file can be read until then; null when it cannot be read now. */
        readableUntil: until ? new Date(until).toISOString() : null,
        encryption: head.SSECustomerAlgorithm
          ? "customer"
          : head.ServerSideEncryption === "aws:kms"
            ? "kms"
            : head.ServerSideEncryption
              ? "server"
              : "none",
      }
    } catch (error) {
      if (statusOf(error) === 404) throw notFound("File")
      throw error
    }
  },

  async read(
    bucket: string,
    key: string,
    range?: string,
    versionId?: string,
    /** As this snapshot of the bucket has it. */
    snapshot?: string
  ) {
    try {
      const object = await call("read", () =>
        s3.send(
          asOf(
            new GetObjectCommand({
              Bucket: bucket,
              Key: key,
              Range: range,
              VersionId: versionId,
            }),
            snapshot
          )
        )
      )
      return {
        body: object.Body as Readable,
        size: object.ContentLength,
        range: object.ContentRange,
        contentType: object.ContentType ?? "application/octet-stream",
        etag: clean(object.ETag),
      }
    } catch (error) {
      if (statusOf(error) === 404) throw notFound("File")
      if (statusOf(error) === 416)
        throw new HttpError(
          ErrorCode.BAD_REQUEST,
          "That part of the file does not exist"
        )
      throw error
    }
  },

  /** A link for this server's own tools (the thumbnailer), to the engine's internal address. */
  internalLink: (bucket: string, key: string, expiresIn: number) =>
    getSignedUrl(
      presignS3,
      forTenant(new GetObjectCommand({ Bucket: bucket, Key: key })),
      { expiresIn }
    ),

  /**
   * The adaptive stream of a video: asking for it queues one that was never made. Null when the file cannot be
   * streamed (not a video, encrypted with the client's own key) or the engine has no renderer.
   */
  /**
   * A large picture as Deep Zoom: its descriptor's address, with every tile beside it under the same short-lived
   * token, so a viewer loads only what it shows and signs nothing. Null when the engine makes no pictures, or the
   * file cannot be one.
   */
  async zoom(
    bucket: string,
    key: string
  ): Promise<{ dzi: string; expiresAt: string } | null> {
    const answer = await temboGet(bucket, key, { "tembo-zoom": "" })
    if (answer.status === 404) throw notFound("File")
    if ([400, 415, 501].includes(answer.status)) return null
    if (!answer.ok)
      throw new Error(`The engine could not open the zoom (${answer.status})`)
    const body = (await answer.json()) as { dzi: string; expiresAt: string }
    return {
      dzi: ENV.TEMBO_S3_PUBLIC_ENDPOINT.replace(/\/+$/, "") + body.dzi,
      expiresAt: body.expiresAt,
    }
  },

  /**
   * What a picture, video or sound is (kind, size, and how long a video plays), as the engine reads it once per
   * version and keeps. Null when the file is none of these, or the engine can't say (no renderer, or an engine from
   * before `?tembo-info`, which ignores the query and answers with the file itself).
   */
  async media(bucket: string, key: string): Promise<MediaInfo | null> {
    const answer = await temboGet(bucket, key, { "tembo-info": "" })
    if (answer.status === 404) throw notFound("File")
    const json = (answer.headers.get("content-type") ?? "").startsWith(
      "application/json"
    )
    if (!answer.ok || !json) {
      await answer.body?.cancel().catch(() => {})
      // 400 SSE-C, 413/415/422 not media or too large, 501 no renderer: nothing to say. Busy or broken: an error
      if (answer.ok || [400, 413, 415, 422, 501].includes(answer.status))
        return null
      throw new Error(
        `The engine could not say what the file is (${answer.status})`
      )
    }
    const info = (await answer.json()) as MediaInfo
    return {
      kind: info.kind,
      width: info.width ?? null,
      height: info.height ?? null,
      durationMs: info.durationMs ?? null,
      hasAudio: info.hasAudio ?? null,
    }
  },

  async stream(bucket: string, key: string): Promise<StreamStatus | null> {
    const answer = await temboGet(bucket, key, { "tembo-stream": "" })
    if (answer.status === 404) throw notFound("File")
    // 415: not a video; 501: no renderer; 400: encrypted with the client's own key
    if ([400, 415, 501].includes(answer.status)) return null
    if (!answer.ok)
      throw new Error(
        `The engine could not say how the stream is going (${answer.status})`
      )
    const status = (await answer.json()) as StreamStatus
    const at = (path: string | null) =>
      path ? ENV.TEMBO_S3_PUBLIC_ENDPOINT.replace(/\/+$/, "") + path : null
    return {
      state: status.state,
      progress: status.progress ?? 0,
      error: status.error ?? null,
      rungs: status.rungs ?? [],
      master: at(status.master),
      dash: at(status.dash),
      poster: at(status.poster),
      thumbnails: at(status.thumbnails),
      expiresAt: status.expiresAt ?? null,
    }
  },

  /**
   * A thumbnail the engine makes (a picture, or a video's typical frame), `width` wide, in the best format `accept`
   * allows. Null when this file cannot have one; "unavailable" when the engine makes no pictures (no renderer).
   * `fileEtag`, the file's own, tells a thumbnail from the file sent back whole.
   */
  async thumbnail(
    bucket: string,
    key: string,
    width: number,
    accept: string | undefined,
    fileEtag?: string
  ): Promise<
    | {
        body: ReadableStream<Uint8Array>
        contentType: string
        etag: string | null
      }
    | null
    | "unavailable"
  > {
    const answer = await temboGet(
      bucket,
      key,
      { "tembo-thumbnail": String(width) },
      { accept: accept ?? "image/webp,image/jpeg" },
      30000
    )
    if (answer.status === 501) return "unavailable"
    if (answer.status === 404) throw notFound("File")
    // 400: encrypted with the client's own key, which this server does not have either: it has none
    if (answer.status === 400) {
      await answer.body?.cancel()
      return null
    }
    // 413, 415, 422 (too large, a kind it does not draw, could not be decoded) and the engine's own failures: this
    // server's tools may still read it, so they try, and the engine's reason is logged for whoever looks after it
    if (!answer.ok || !answer.body) {
      const reason = (await answer.text().catch(() => "")).slice(0, 300)
      noteRefusal(answer.status, reason)
      return "unavailable"
    }
    // An engine without its renderer (an image built before it carried one, or never rebuilt) does not know the
    // query and sends the file itself: a whole video, or the full picture, under the file's own ETag (a thumbnail has
    // its own). That is no thumbnail, so this server makes it instead
    const contentType = answer.headers.get("content-type") ?? ""
    const etag = clean(answer.headers.get("etag") ?? undefined)
    if (
      !contentType.startsWith("image/") ||
      (!!fileEtag && etag === clean(fileEtag))
    ) {
      await answer.body.cancel()
      if (!warnedNoRenderer) {
        warnedNoRenderer = true
        logger.warn(
          "The engine answered a thumbnail with the file itself: it makes no pictures (is its image built with tembo-render-worker? rebuild it from ../tembo). This server makes them meanwhile.",
          { contentType }
        )
      }
      return "unavailable"
    }
    return {
      body: answer.body,
      contentType,
      etag: etag || null,
    }
  },

  /** A link that opens one file without signing in, until it expires. */
  link: (bucket: string, key: string, expiresIn: number) =>
    getSignedUrl(
      publicS3,
      forTenant(new GetObjectCommand({ Bucket: bucket, Key: key })),
      { expiresIn }
    ),

  async put(
    bucket: string,
    key: string,
    body: Buffer,
    contentType: string
  ): Promise<string> {
    const result = await call("write", () =>
      s3.send(
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          Body: body,
          ContentType: contentType,
          ContentLength: body.length,
        })
      )
    )
    return clean(result.ETag)
  },

  /**
   * Deletes up to any number of files, a thousand at a time. Returns the ones the engine refused. With a version id that
   * version is gone for good; without one, a bucket that keeps versions only hides the file.
   */
  async remove(
    bucket: string,
    keys: (string | { key: string; versionId: string })[]
  ): Promise<{ key: string; message: string }[]> {
    const refused: { key: string; message: string }[] = []
    for (let i = 0; i < keys.length; i += 1000) {
      const batch = keys.slice(i, i + 1000)
      const result = await call("delete", () =>
        s3.send(
          new DeleteObjectsCommand({
            Bucket: bucket,
            Delete: {
              Objects: batch.map((k) =>
                typeof k === "string"
                  ? { Key: k }
                  : { Key: k.key, VersionId: k.versionId }
              ),
              Quiet: true,
            },
          })
        )
      )
      for (const e of result.Errors ?? [])
        refused.push({
          key: e.Key ?? "",
          message: e.Message ?? "Could not be deleted",
        })
    }
    return refused
  },

  async startUpload(
    bucket: string,
    key: string,
    contentType: string
  ): Promise<string> {
    const started = await call("start upload", () =>
      s3.send(
        new CreateMultipartUploadCommand({
          Bucket: bucket,
          Key: key,
          ContentType: contentType,
        })
      )
    )
    if (!started.UploadId)
      throw new Error("The engine did not return an upload id")
    return started.UploadId
  },

  async putPart(
    bucket: string,
    key: string,
    uploadId: string,
    number: number,
    body: Buffer
  ): Promise<string> {
    const part = await call("write part", () =>
      s3.send(
        new UploadPartCommand({
          Bucket: bucket,
          Key: key,
          UploadId: uploadId,
          PartNumber: number,
          Body: body,
          ContentLength: body.length,
        })
      )
    )
    return clean(part.ETag)
  },

  async finishUpload(
    bucket: string,
    key: string,
    uploadId: string,
    parts: { number: number; etag: string }[]
  ): Promise<string> {
    const done = await call("finish upload", () =>
      s3.send(
        new CompleteMultipartUploadCommand({
          Bucket: bucket,
          Key: key,
          UploadId: uploadId,
          MultipartUpload: {
            Parts: parts.map((p) => ({ PartNumber: p.number, ETag: p.etag })),
          },
        })
      )
    )
    return clean(done.ETag)
  },

  async abortUpload(
    bucket: string,
    key: string,
    uploadId: string
  ): Promise<void> {
    try {
      await call("abort upload", () =>
        s3.send(
          new AbortMultipartUploadCommand({
            Bucket: bucket,
            Key: key,
            UploadId: uploadId,
          })
        )
      )
    } catch (error) {
      if (codeOf(error) !== "NoSuchUpload") throw error
    }
  },

  /** Whether an error means the engine has no such bucket. */
  isMissingBucket: (error: unknown) => codeOf(error) === "NoSuchBucket",
}
