import { api, apiUrl, query } from "./client"

export interface Bucket {
  id: string
  name: string
  objectCount: number
  sizeBytes: number
  maxSizeGb: number
  objectLimit: number
  createdAt: string
  updatedAt: string
}
export interface StoredObject {
  key: string
  size: number
  etag: string
  modifiedAt: string | null
  storageClass: string
}
export interface ObjectPage {
  folders: string[]
  objects: StoredObject[]
  next: string | null
}
export interface ObjectDetails {
  key: string
  size: number
  contentType: string
  etag: string
}
/** A large picture as Deep Zoom: its descriptor, with every tile beside it under one short-lived token. */
export interface ZoomImage {
  dzi: string
  expiresAt: string
}
/** A video's adaptive stream (HLS, from its own size down to 144p), made by the engine in the background. */
/** What a picture, video or sound is, as the engine reads it: a video's length for its tile */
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
  rungs: string[]
  /** The HLS master playlist, as soon as it can be played (360p first, larger sizes later under a new address), until `expiresAt` */
  master: string | null
  dash: string | null
  poster: string | null
  /** A WebVTT storyboard for the seek bar */
  thumbnails: string | null
  expiresAt: string | null
}

export interface FileDetails extends ObjectDetails {
  storageClass: string
  /** An archived file can be read until then; null when it cannot be read now. */
  readableUntil: string | null
  encryption: "none" | "server" | "kms" | "customer"
  tags: Record<string, string>
  /** Where anyone can open it, when the file is public. */
  publicUrl: string | null
  /** Set when a check found its bytes changed on the disk since it was written. */
  damaged: { foundAt: string; reason: string } | null
}
export interface ObjectVersion {
  key: string
  versionId: string
  size: number
  modifiedAt: string | null
  latest: boolean
  /** The note that the file was deleted, not a version of it. */
  deleted: boolean
}
export interface DeletedFile {
  key: string
  deletedAt: string | null
  /** The version to bring back. */
  versionId: string
  size: number
}
export interface BucketSettings {
  versioning: "off" | "on" | "paused"
  access: "private" | "public" | "custom"
  /** In days; 0 is never. */
  deleteFilesAfter: number
  deleteVersionsAfter: number
  /** Files move to a colder class this many days after their upload. */
  moveAfter: { days: number; storageClass: string } | null
  /** Rules set over S3, by name. */
  otherRules: string[]
  /** Which web pages may call the bucket from a browser. Null: the server's own rule. */
  cors: CorsRule[] | null
  website: { index: string; error: string | null } | null
  notifications: Notification[]
  defaultEncryption: DefaultEncryption
  /** A bucket of yours, or "server:bucket". */
  copyTo: string | null
  objectLock: boolean
  encrypted: boolean
  /** What the last check for damaged files found. Null until one has finished, or when files are not checked. */
  health: BucketHealth | null
}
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
export type DefaultEncryption =
  | { kind: "none" }
  | { kind: "server" }
  | { kind: "kms"; keyId: string }
export type SettingsChange = Partial<{
  versioning: boolean
  publicRead: boolean
  deleteFilesAfter: number
  deleteVersionsAfter: number
  moveAfter: { days: number; storageClass: string } | null
  cors: CorsRule[] | null
  website: { index: string; error: string | null } | null
  notifications: Notification[]
  defaultEncryption: DefaultEncryption
  copyTo: string | null
}>
/** From warm to cold. The last two are archives: a file in them has to be unarchived to be read. */
export const STORAGE_CLASSES = [
  { id: "STANDARD", name: "Standard", text: "Read often" },
  {
    id: "INTELLIGENT_TIERING",
    name: "Intelligent tiering",
    text: "Not sure how often",
  },
  { id: "STANDARD_IA", name: "Infrequent access", text: "Read now and then" },
  {
    id: "ONEZONE_IA",
    name: "One zone, infrequent",
    text: "Read now and then, easy to make again",
  },
  {
    id: "GLACIER_IR",
    name: "Glacier, instant",
    text: "Read rarely, at once when it is",
  },
  { id: "GLACIER", name: "Glacier", text: "Archive: unarchive to read" },
  {
    id: "DEEP_ARCHIVE",
    name: "Deep archive",
    text: "Archive kept for years: unarchive to read",
  },
] as const
export const ARCHIVES = ["GLACIER", "DEEP_ARCHIVE"]
export const className = (id: string) =>
  STORAGE_CLASSES.find((c) => c.id === id)?.name ?? id

/** How the storage engine is doing, as `GET /_tembo/health` reports it. Numbers are null where they do not apply. */
export interface ServerHealth {
  /** Null when the engine cannot say. */
  transactions: {
    inProgress: number
    heldBack: number
    /** Only for the people who run the server. */
    list: {
      id: string
      startedAtMs: number
      committed: boolean
      operations: number
      heldBack: boolean
    }[]
  } | null
  status: "ok" | "degraded"
  concerns: string[]
  /** Whether this person runs the server: only they see its folders, process and damaged files. */
  admin: boolean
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
  /** The rings files are read and written through, one per engine thread. Counts are since the engine started. */
  ioUring: {
    available: boolean
    rings?: number
    inFlight?: number
    submitted?: number
    completed?: number
    failed?: number
    calls?: number
    plain?: number
  }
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
    last: {
      startedMs: number
      finishedMs: number | null
      checked: number
      intact: number
      fingerprinted: number
      bytes: number
      damaged: {
        bucket: string | null
        key: string
        size: number
        reason: string
        foundMs: number
      }[]
    } | null
  } | null
  process: {
    rssBytes: number | null
    peakRssBytes: number | null
    /** The engine process's own threads, not the machine's. */
    threads: number | null
    openFiles: number | null
    pid: number
    /** CPUs the engine may use. Older engines leave it out. */
    cpus?: number | null
    /** The machine's memory. Older engines leave it out. */
    machineMemoryBytes?: number | null
  } | null
}

/** A copy of every file of a bucket at one time, kept by this server. */
export interface Backup {
  id: string
  bucketId: string
  bucketName: string
  label: string
  kind: "manual" | "scheduled" | "imported"
  status: "running" | "done" | "failed"
  createdAt: string
  finishedAt: string | null
  files: number
  bytes: number
  skipped: { key: string; reason: string }[]
}

export interface BackupSchedule {
  bucketId: string
  /** 0: none. */
  everyHours: number
  keep: number
  lastAt: string | null
}

export interface RestoreResult {
  restored: number
  skipped: number
  failed: { key: string; reason: string }[]
  bucketId: string
  bucketName: string
}

export interface FolderPreview {
  files: { key: string; etag: string; kind: string }[]
  /** Files in it, counted over the first thousand; `more` when there are others. */
  count: number
  bytes: number
  more: boolean
}

export interface KmsKey {
  id: string
  description: string
  createdMs: number
  enabled: boolean
  /** Who may encrypt with it; null: everybody. */
  owner: string | null
}
export interface RemoteServer {
  name: string
  endpoint: string
  region: string
  accessKeyId: string
  owner: string | null
  createdMs: number
}
export interface Overview {
  totals: {
    buckets: number
    objects: number
    sizeBytes: number
    uploadsThisWeek: number
    uploadedBytesThisWeek: number
  }
  largest: Bucket[]
  history: { date: string; bytes: number }[]
}
export interface Upload {
  id: string
  bucketId: string
  key: string
  size: number
  chunkSize: number
  totalChunks: number
  received: number[]
  status: string
}

export interface UnfinishedUpload extends Upload {
  bucketName: string
  receivedBytes: number
  startedAt: string
  lastActiveAt: string
  /** When the pieces already sent are thrown away, if no more arrive. */
  expiresAt: string
}

const bucket = (id: string) => `/buckets/${encodeURIComponent(id)}`

export const storageApi = {
  overview: (signal?: AbortSignal) => api.get<Overview>("/overview", signal),

  buckets: (signal?: AbortSignal) => api.get<Bucket[]>("/buckets", signal),
  bucket: (id: string, signal?: AbortSignal) =>
    api.get<Bucket>(bucket(id), signal),
  createBucket: (input: { name: string; maxSizeGb?: number }) =>
    api.post<Bucket>("/buckets", input),
  updateBucket: (
    id: string,
    input: { maxSizeGb?: number; objectLimit?: number }
  ) => api.patch<Bucket>(bucket(id), input),
  settings: (id: string, signal?: AbortSignal) =>
    api.get<BucketSettings>(`${bucket(id)}/settings`, signal),
  changeSettings: (id: string, input: SettingsChange) =>
    api.patch<BucketSettings>(`${bucket(id)}/settings`, input),
  emptyBucket: (id: string) =>
    api.post<{ started: boolean }>(`${bucket(id)}/empty`),
  deleteBucket: (id: string) => api.delete<{ id: string }>(bucket(id)),

  objects: (
    id: string,
    params: { prefix?: string; after?: string },
    signal?: AbortSignal
  ) => api.get<ObjectPage>(`${bucket(id)}/objects${query(params)}`, signal),
  /** Null when the engine makes no pictures, or the file cannot be one. */
  zoom: (id: string, key: string, signal?: AbortSignal) =>
    api.get<ZoomImage | null>(
      `${bucket(id)}/objects/zoom${query({ key })}`,
      signal
    ),
  /** Null when the file cannot be streamed, or the engine does not make streams. */
  /** By version (`etag`): the browser keeps the answer, as it never changes */
  media: (id: string, key: string, etag: string, signal?: AbortSignal) =>
    api.get<MediaInfo | null>(
      `${bucket(id)}/objects/media${query({ key, v: etag })}`,
      signal
    ),
  stream: (id: string, key: string, signal?: AbortSignal) =>
    api.get<StreamStatus | null>(
      `${bucket(id)}/objects/stream${query({ key })}`,
      signal
    ),
  details: (id: string, key: string, signal?: AbortSignal) =>
    api.get<FileDetails>(
      `${bucket(id)}/objects/details${query({ key })}`,
      signal
    ),
  /**
   * A small picture of what a file holds. `v` (its ETag) makes a new address for each version, so browsers may keep it.
   * Its number starts every address anew when what was kept may be wrong: 2, as an engine without its renderer had
   * sent whole files for thumbnails, and browsers kept them.
   */
  thumbnailUrl: (id: string, key: string, etag: string, width: number) =>
    apiUrl(
      `${bucket(id)}/objects/thumbnail${query({ key, w: width, v: `2.${etag}` })}`
    ),
  /** Every file below a folder, however deep, with its size: [key, size] pairs, 10,000 a page. */
  sizes: (id: string, prefix: string, after?: string, signal?: AbortSignal) =>
    api.get<{ files: [string, number][]; next: string | null }>(
      `${bucket(id)}/objects/sizes${query({ prefix, after })}`,
      signal
    ),
  /** What a bucket's folder, or a folder in it, shows: its newest files that have a picture, and what it holds. */
  previews: (id: string, prefix: string, signal?: AbortSignal) =>
    api.get<FolderPreview>(
      `${bucket(id)}/previews${query({ prefix: prefix || undefined })}`,
      signal
    ),
  /** An office document (Word, Excel, PowerPoint…) made into a PDF by the server, to read in the page. */
  documentUrl: (id: string, key: string, etag: string) =>
    apiUrl(`${bucket(id)}/objects/document${query({ key, v: etag })}`),
  contentUrl: (
    id: string,
    key: string,
    options: { preview?: boolean; versionId?: string } = {}
  ) => apiUrl(`${bucket(id)}/objects/content${query({ key, ...options })}`),
  versions: (id: string, key: string, signal?: AbortSignal) =>
    api.get<ObjectVersion[]>(
      `${bucket(id)}/objects/versions${query({ key })}`,
      signal
    ),
  deleted: (id: string, after?: string, signal?: AbortSignal) =>
    api.get<{ files: DeletedFile[]; next: string | null }>(
      `${bucket(id)}/objects/deleted${query({ after })}`,
      signal
    ),
  restore: (id: string, input: { key: string; versionId: string }) =>
    api.post<{ key: string }>(`${bucket(id)}/objects/restore`, input),
  /** Deletes one version for good, or without a version the file with everything kept of it. */
  /** Every deleted file of a bucket, deleted for good. */
  emptyDeleted: (id: string) =>
    api.post<{ files: number; versions: number }>(
      `${bucket(id)}/objects/deleted/empty`
    ),
  purge: (id: string, input: { key: string; versionId?: string }) =>
    api.post<{ deleted: number }>(`${bucket(id)}/objects/purge`, input),
  setStorageClass: (id: string, input: { key: string; storageClass: string }) =>
    api.post<{ key: string }>(`${bucket(id)}/objects/storage-class`, input),
  unarchive: (id: string, input: { key: string; days: number }) =>
    api.post<{ key: string; fresh: boolean }>(
      `${bucket(id)}/objects/unarchive`,
      input
    ),
  rename: (id: string, input: { key: string; to: string }) =>
    api.post<{ key: string }>(`${bucket(id)}/objects/rename`, input),
  move: (
    id: string,
    input: { keys: string[]; folders: string[]; to: string }
  ) => api.post<{ moved: number }>(`${bucket(id)}/objects/move`, input),
  renameFolder: (id: string, input: { folder: string; name: string }) =>
    api.post<{ folder: string; moved: number }>(
      `${bucket(id)}/folders/rename`,
      input
    ),
  share: (id: string, key: string, expiresIn: number) =>
    api.post<{ url: string; expiresAt: string }>(`${bucket(id)}/objects/link`, {
      key,
      expiresIn,
    }),
  deleteObjects: (id: string, input: { keys: string[]; folders: string[] }) =>
    api.post<{ deleted: number; refused: { key: string; message: string }[] }>(
      `${bucket(id)}/objects/delete`,
      input
    ),
  createFolder: (id: string, path: string) =>
    api.post<{ key: string }>(`${bucket(id)}/folders`, { path }),

  backups: (bucketId?: string, signal?: AbortSignal) =>
    api.get<Backup[]>(`/backups${query({ bucketId })}`, signal),
  backupFiles: (id: string, after?: string, signal?: AbortSignal) =>
    api.get<{
      files: { key: string; size: number; modifiedAt: string | null }[]
      next: string | null
    }>(`/backups/${encodeURIComponent(id)}/files${query({ after })}`, signal),
  createBackup: (input: { bucketId: string; label?: string }) =>
    api.post<Backup>("/backups", input),
  restoreBackup: (
    id: string,
    input: { mode: "missing" | "all"; bucketId?: string; keys?: string[] }
  ) =>
    api.post<RestoreResult>(
      `/backups/${encodeURIComponent(id)}/restore`,
      input
    ),
  deleteBackup: (id: string) =>
    api.delete<{ deleted: boolean }>(`/backups/${encodeURIComponent(id)}`),
  backupSchedule: (bucketId: string, signal?: AbortSignal) =>
    api.get<BackupSchedule>(`${bucket(bucketId)}/backup-schedule`, signal),
  setBackupSchedule: (
    bucketId: string,
    input: { everyHours: number; keep: number }
  ) => api.patch<BackupSchedule>(`${bucket(bucketId)}/backup-schedule`, input),
  serverHealth: (signal?: AbortSignal) =>
    api.get<ServerHealth>("/server/health", signal),
  startIntegrityCheck: () =>
    api.post<{ started: boolean }>("/server/integrity", {}),
  kmsKeys: (signal?: AbortSignal) => api.get<KmsKey[]>("/kms-keys", signal),
  createKmsKey: (input: {
    id?: string
    description?: string
    everyone?: boolean
  }) => api.post<KmsKey>("/kms-keys", input),
  enableKmsKey: (id: string, enabled: boolean) =>
    api.patch<KmsKey>(`/kms-keys/${encodeURIComponent(id)}`, { enabled }),
  remotes: (signal?: AbortSignal) =>
    api.get<RemoteServer[]>("/servers", signal),
  addRemote: (input: {
    name: string
    endpoint: string
    region?: string
    accessKeyId: string
    secretAccessKey: string
    everyone?: boolean
  }) => api.post<RemoteServer>("/servers", input),
  removeRemote: (name: string) =>
    api.delete<{ name: string }>(`/servers/${encodeURIComponent(name)}`),

  startUpload: (
    id: string,
    input: { key: string; size: number; contentType?: string }
  ) => api.post<Upload>(`${bucket(id)}/uploads`, input),
  upload: (uploadId: string) => api.get<Upload>(`/uploads/${uploadId}`),
  finishUpload: (uploadId: string) =>
    api.post<Upload>(`/uploads/${uploadId}/complete`),
  /** Uploads started and not finished, on any device: sending the same file to the same place carries on with one. */
  unfinishedUploads: (signal?: AbortSignal) =>
    api.get<UnfinishedUpload[]>("/uploads", signal),
  cancelUpload: (uploadId: string) =>
    api.delete<{ cancelled: boolean }>(`/uploads/${uploadId}`),
}
