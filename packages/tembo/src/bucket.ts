import { createReadStream } from "node:fs"
import { readdir, stat } from "node:fs/promises"
import { join, relative, sep } from "node:path"
import { Readable } from "node:stream"
import type { ReadableStream as WebStream } from "node:stream/web"
import {
  AbortMultipartUploadCommand,
  CopyObjectCommand,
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
  GetObjectAttributesCommand,
  GetObjectCommand,
  GetObjectLockConfigurationCommand,
  GetObjectTaggingCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  ListMultipartUploadsCommand,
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
  PutObjectAclCommand,
  PutObjectCommand,
  PutObjectLegalHoldCommand,
  PutObjectRetentionCommand,
  PutObjectTaggingCommand,
  RenameObjectCommand,
  RestoreObjectCommand,
  SelectObjectContentCommand,
  type Event,
  type InputSerialization,
  type LifecycleRule,
  type StorageClass as S3StorageClass,
  type TransitionStorageClass,
  type PutObjectCommandInput,
} from "@aws-sdk/client-s3"
import { Upload } from "@aws-sdk/lib-storage"
import { createPresignedPost } from "@aws-sdk/s3-presigned-post"
import { getSignedUrl } from "@aws-sdk/s3-request-presigner"
import { lookup } from "mrmime"
import type { Tembo } from "./client.js"
import { TemboError } from "./errors.js"
import { DownloadedFile, infoOf, type FileInfo } from "./file.js"
import {
  sendTransaction,
  type Change,
  type TransactionResult,
} from "./transaction.js"

const MB = 1024 * 1024
const WEEK = 7 * 24 * 60 * 60
/** S3 takes an upload in at most this many parts. */
const MAX_PARTS = 10_000
const FILES_RULE = "tembo-files"
const VERSIONS_RULE = "tembo-versions"
const PUBLIC = "TemboPublicRead"
const MOVE_RULE = "tembo-move"
const REMOTE_ARN = "arn:tembo:replication::"

/** A string is a path. For text, pass `Buffer.from(text)` or use `{ text }`. */
export type Source =
  | string
  | { text: string }
  | Uint8Array
  | Blob
  | Readable
  | ReadableStream
  | WebStream

/** Seconds, or a text such as "15m", "1h" or "7d". */
export type Duration = number | `${number}${"s" | "m" | "h" | "d"}`

/** From warm to cold. The colder, the cheaper to keep; GLACIER and DEEP_ARCHIVE have to be unarchived to be read. */
export type StorageClass =
  | "STANDARD"
  | "INTELLIGENT_TIERING"
  | "STANDARD_IA"
  | "ONEZONE_IA"
  | "GLACIER_IR"
  | "GLACIER"
  | "DEEP_ARCHIVE"

/**
 * How a file is encrypted on the server's disk: with the server's own key, with one of its KMS keys, or with a key of
 * yours (32 bytes) that the server never keeps. Lose that one and the file is lost: it has to be given again to read it.
 */
export type Encryption =
  | "server"
  | { kmsKeyId: string }
  | { customerKey: Uint8Array }

/** Which browser pages may call the bucket, and how. */
export interface CorsRule {
  /** Such as "https://example.com", or "*" for any. */
  origins: string[]
  /** Such as ["GET", "PUT"]. */
  methods: ("GET" | "PUT" | "POST" | "DELETE" | "HEAD")[]
  /** Request headers the page may send; "*" for any. */
  headers?: string[]
  /** Response headers the page may read, such as "ETag". */
  exposeHeaders?: string[]
  /** How long a browser may remember the answer. */
  maxAgeSeconds?: number
}

/** A web address told about what happens to files. See `verifyEvents` to check what arrives. */
export interface Notification {
  url: string
  /** Such as "s3:ObjectCreated:*" or "s3:ObjectRemoved:Delete". */
  events: string[]
  /** Only files whose names start with this. */
  prefix?: string
  /** Only files whose names end with this, such as ".jpg". */
  suffix?: string
}

/** A statement of a bucket policy, as S3 writes it. */
export interface PolicyStatement {
  Sid?: string
  Effect: "Allow" | "Deny"
  Principal: "*" | { AWS: string | string[] }
  Action: string | string[]
  Resource: string | string[]
  Condition?: Record<string, Record<string, string | string[]>>
}
export interface BucketPolicy {
  Version?: string
  Statement: PolicyStatement[]
}

export interface FileDetails {
  key: string
  size: number
  etag: string
  storageClass: string
  modifiedAt: Date | undefined
  versionId: string | undefined
  /** For a file uploaded in parts: how many. */
  parts: number | undefined
  /** Checksums the uploader sent, such as { SHA256: "..." }. */
  checksums: Record<string, string>
}

export interface UnfinishedUpload {
  key: string
  uploadId: string
  startedAt: Date | undefined
  storageClass: string
}

export interface QueryOptions {
  /** What the file holds. Worked out from its name when left out (.csv, .json, .jsonl or .ndjson, and .gz). */
  format?: "csv" | "json" | "jsonLines"
  /** CSV: whether the first line names the columns. True unless said. */
  header?: boolean
  /** CSV: the character between fields. A comma unless said. */
  delimiter?: string
  /** Whether the file is gzipped. */
  gzip?: boolean
  customerKey?: Uint8Array
  signal?: AbortSignal
}

export interface UploadOptions {
  /** Worked out from the name when left out. */
  contentType?: string
  /** Anything of your own to keep with the file. */
  metadata?: Record<string, string>
  tags?: Record<string, string>
  /** Let anyone open it, at `publicUrl(key)`. */
  public?: boolean
  /** How long browsers may keep it, such as "public, max-age=31536000". */
  cacheControl?: string
  /** The name browsers save it under. */
  downloadAs?: string
  /** Fail when there already is a file with this name, instead of replacing it. */
  onlyIfNew?: boolean
  /** STANDARD unless said. */
  storageClass?: StorageClass
  /** The bucket's default unless said. */
  encryption?: Encryption
  onProgress?: (progress: { loaded: number; total: number | undefined }) => void
  signal?: AbortSignal
}
export interface ListedFile {
  key: string
  size: number
  etag: string
  modifiedAt: Date | undefined
}
export interface FileVersion {
  key: string
  versionId: string
  size: number
  modifiedAt: Date | undefined
  /** The one you get when you ask for the file. */
  latest: boolean
  /** Not a version, but the note that the file was deleted. */
  deleted: boolean
}
/** Everything a browser needs to send one file. Give it to `upload` of `@intellisirn/tembo/browser`. */
export interface UploadTarget {
  key: string
  url: string
  method: "PUT" | "POST"
  /** Headers to send along with a PUT. */
  headers?: Record<string, string>
  /** Fields to send along with a POST. */
  fields?: Record<string, string>
  expiresAt: string
}
export interface BucketSettings {
  /** Keep what is replaced or deleted. */
  versioning: boolean
  /** Let anyone open every file, at `publicUrl(key)`. */
  public: boolean
  /** Delete files this many days after their upload. Null is never. */
  deleteFilesAfterDays: number | null
  /** Delete older versions this many days after they were replaced. Null is never. */
  deleteVersionsAfterDays: number | null
  /**
   * Copy every new file to this bucket too. Both have to keep versions. A bucket on another server is written
   * "server:bucket", with a server the administrator added under that name.
   */
  copyTo: string | null
  /** Move files to a colder storage class this many days after their upload. */
  moveAfter: { days: number; storageClass: StorageClass } | null
  /** Which browser pages may call the bucket. Null: the server's own rule. */
  cors: CorsRule[] | null
  /** Serve the bucket as a web site: the page for a folder, and the one for a missing page. */
  website: { index: string; error?: string } | null
  /** Web addresses told about what happens to files. */
  notifications: Notification[]
  /** How new files are encrypted unless their upload says otherwise. Null: as the server does by default. */
  encryption: "server" | { kmsKeyId: string } | null
  /** Read only: whether files can be locked. Chosen when the bucket is created. */
  lock: boolean
  /** Read only: whether new files are encrypted on the server's disk. */
  encrypted: boolean
}

/** The headers of an encryption: on an upload, a copy's destination, or (for your own key) a read. */
function sealing(encryption: Encryption | undefined) {
  if (!encryption) return {}
  if (encryption === "server")
    return { ServerSideEncryption: "AES256" as const }
  if ("kmsKeyId" in encryption)
    return {
      ServerSideEncryption: "aws:kms" as const,
      SSEKMSKeyId: encryption.kmsKeyId,
    }
  return customer(encryption.customerKey)
}
function customer(key: Uint8Array | undefined) {
  if (!key) return {}
  if (key.byteLength !== 32)
    throw new TemboError(
      `Your own key has to be 32 bytes, not ${key.byteLength}. Make one with crypto.randomBytes(32).`,
      "InvalidArgument"
    )
  // The AWS client takes it in base64, and adds its MD5 itself
  return {
    SSECustomerAlgorithm: "AES256",
    SSECustomerKey: Buffer.from(key).toString("base64"),
  }
}
function sourceCustomer(key: Uint8Array | undefined) {
  const c = customer(key)
  return "SSECustomerKey" in c
    ? {
        CopySourceSSECustomerAlgorithm: c.SSECustomerAlgorithm,
        CopySourceSSECustomerKey: c.SSECustomerKey,
      }
    : {}
}

const unquote = (etag?: string) => (etag ?? "").replaceAll('"', "")
const encodeKey = (key: string) =>
  key.split("/").map(encodeURIComponent).join("/")
export const disposition = (name: string) =>
  `attachment; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`

export function typeOf(name: string): string {
  const type = lookup(name)
  if (!type) return "application/octet-stream"
  return type.startsWith("text/") || type === "application/json"
    ? `${type}; charset=utf-8`
    : type
}

export function seconds(duration: Duration): number {
  const [, count, unit] =
    /^(\d+(?:\.\d+)?)([smhd]?)$/.exec(String(duration)) ?? []
  const total = Math.round(
    Number(count) *
      { "": 1, s: 1, m: 60, h: 3600, d: 86_400 }[(unit ?? "") as "s"]
  )
  if (!(total >= 1 && total <= WEEK))
    throw new TemboError(
      `A link can last from 1 second to 7 days, not "${duration}".`,
      "InvalidArgument"
    )
  return total
}

function checkKey(key: string): void {
  if (!key) throw new TemboError("A file needs a name.", "InvalidArgument")
  if (Buffer.byteLength(key) > 1024)
    throw new TemboError(
      "File names can be up to 1,024 bytes long, folders included.",
      "InvalidArgument"
    )
}

/** A picture's Deep Zoom tiles, as `bucket.zoom()` gives them. */
export interface PictureZoom {
  /** The DZI descriptor, for OpenSeadragon's `tileSources` */
  dzi: string
  expiresAt: string
}

/** What a picture, video or sound is, as `bucket.media()` tells it: what a list needs to show a video's length. */
export interface MediaInfo {
  kind: "image" | "video" | "audio"
  /** As shown: after a phone's rotation or a photo's orientation */
  width?: number
  height?: number
  /** How long a video or sound plays, in milliseconds */
  durationMs?: number
  fps?: number
  /** Whether a video has sound */
  hasAudio?: boolean
  videoCodec?: string
  audioCodec?: string
  hasAlpha?: boolean
}

/** A video's adaptive stream, as `bucket.stream()` tells it. */
export interface VideoStream {
  state: "queued" | "encoding" | "ready" | "failed"
  /** 0 to 1 while encoding */
  progress: number
  error: string | null
  /** The quality levels made, such as h264_1080p */
  rungs: string[]
  /**
   * The HLS master playlist, as soon as the stream can be played: its first size (360p) is made before the rest, so
   * this is there while `state` is still "encoding". Larger sizes join it as they're made, each time under a new
   * address: play the new one to have them.
   */
  master: string | null
  /** The DASH manifest, as `master` */
  dash: string | null
  /** Whether it can be played already: ready, or encoding with its first sizes made */
  playable: boolean
  poster: string | null
  /** A WebVTT storyboard of seek-bar pictures */
  thumbnails: string | null
  expiresAt: string | null
}

/** A GET of a file with Tembo's own query names, signed: they are added before signing, so the signature covers them. */
function signedGet(
  s3: Parameters<typeof getSignedUrl>[0],
  bucket: string,
  key: string,
  query: Record<string, string>,
  options: { expiresIn: number; versionId?: string }
): Promise<string> {
  const command = new GetObjectCommand({
    Bucket: bucket,
    Key: key,
    VersionId: options.versionId,
  })
  command.middlewareStack.add(
    (next) => (args) => {
      const request = args.request as { query?: Record<string, string> }
      request.query = { ...request.query, ...query }
      return next(args)
    },
    { step: "build", name: "temboQuery" }
  )
  return getSignedUrl(s3, command, { expiresIn: options.expiresIn })
}

/** A refusal the engine answered as S3 XML, as a TemboError. */
async function refusalOf(answer: Response, key: string): Promise<TemboError> {
  const text = await answer.text().catch(() => "")
  const code = /<Code>([^<]+)<\/Code>/.exec(text)?.[1] ?? `HTTP${answer.status}`
  const message =
    /<Message>([^<]+)<\/Message>/.exec(text)?.[1] ?? text.slice(0, 200)
  return new TemboError(
    message || `The engine answered ${answer.status}`,
    code,
    { status: answer.status, key }
  )
}

export class Bucket {
  /** @internal */
  constructor(
    private readonly tembo: Tembo,
    readonly name: string
  ) {}

  private run<T>(call: () => Promise<T>, key?: string): Promise<T> {
    return this.tembo.run({ bucket: this.name, key }, call)
  }
  private get s3() {
    return this.tembo.s3
  }

  // ── Files ──────────────────────────────────────────────────────────────────

  /**
   * Stores a file of any kind and any size. Large ones go up in parts, several at a time, and leave nothing behind when
   * they fail.
   */
  async upload(
    key: string,
    source: Source,
    options: UploadOptions = {}
  ): Promise<{ key: string; etag: string; versionId: string | undefined }> {
    checkKey(key)
    let body: PutObjectCommandInput["Body"]
    let size: number | undefined
    let opened: Readable | undefined
    if (typeof source === "string") {
      const found = await stat(source)
      if (!found.isFile())
        throw new TemboError(
          `${source} is not a file. Use uploadFolder for folders.`,
          "InvalidArgument"
        )
      size = found.size
      body = opened = createReadStream(source)
    } else if (source instanceof Uint8Array) {
      size = source.byteLength
      body = source
    } else if (source instanceof Blob) {
      size = source.size
      body = source
    } else if ("text" in source && typeof source.text === "string") {
      body = Buffer.from(source.text)
      size = body.byteLength
    } else {
      body = source as Readable
    }

    const blobType = source instanceof Blob ? source.type : ""
    // Parts grow with the file, so that 10,000 of them are always enough
    const partSize =
      size === undefined
        ? 16 * MB
        : Math.max(8 * MB, Math.ceil(size / MAX_PARTS / MB) * MB)
    const upload = new Upload({
      client: this.s3,
      partSize,
      queueSize: 4,
      params: {
        Bucket: this.name,
        Key: key,
        Body: body,
        ContentType:
          options.contentType ??
          (blobType ||
            typeOf(
              typeof source === "string" &&
                typeOf(key).startsWith("application/octet-stream")
                ? source
                : key
            )),
        CacheControl: options.cacheControl,
        ContentDisposition: options.downloadAs
          ? disposition(options.downloadAs)
          : undefined,
        Metadata: options.metadata,
        Tagging: options.tags && new URLSearchParams(options.tags).toString(),
        ACL: options.public ? "public-read" : undefined,
        IfNoneMatch: options.onlyIfNew ? "*" : undefined,
        StorageClass: options.storageClass as S3StorageClass | undefined,
        ...sealing(options.encryption),
      },
    })
    if (options.onProgress)
      upload.on("httpUploadProgress", ({ loaded }) =>
        options.onProgress!({ loaded: loaded ?? 0, total: size })
      )
    const stop = () => void upload.abort()
    options.signal?.throwIfAborted()
    options.signal?.addEventListener("abort", stop, { once: true })
    try {
      const done = await this.run(() => upload.done(), key)
      return { key, etag: unquote(done.ETag), versionId: done.VersionId }
    } catch (error) {
      if (options.signal?.aborted) await this.forget(upload, key)
      throw error
    } finally {
      options.signal?.removeEventListener("abort", stop)
      opened?.destroy()
    }
  }

  /**
   * Cancels on the server an upload in parts that was stopped. `Upload` from `@aws-sdk/lib-storage` does this after an
   * error but not after `abort()`: it returns, and the parts it sent stay, taking up room, until a lifecycle rule
   * removes them. The upload may still be in the middle of being started, so its start is waited for.
   */
  private async forget(upload: Upload, key: string): Promise<void> {
    const started = (
      upload as unknown as {
        createMultiPartPromise?: Promise<{ UploadId?: string }>
      }
    ).createMultiPartPromise
    const uploadId =
      upload.uploadId ??
      (await started?.then(
        (r) => r.UploadId,
        () => undefined
      ))
    if (!uploadId) return
    await this.s3
      .send(
        new AbortMultipartUploadCommand({
          Bucket: this.name,
          Key: key,
          UploadId: uploadId,
        })
      )
      .catch(() => {
        // Already gone, or the server cannot be reached: the stop itself is what the caller asked about
      })
  }

  /** Stores everything in a folder of this computer, four files at a time. Returns how many there were. */
  async uploadFolder(
    folder: string,
    to = "",
    options: Omit<
      UploadOptions,
      "onProgress" | "contentType" | "downloadAs"
    > & { onFile?: (key: string) => void } = {}
  ): Promise<number> {
    const { onFile, ...rest } = options
    const entries = await readdir(folder, {
      recursive: true,
      withFileTypes: true,
    })
    const paths = entries
      .filter((e) => e.isFile())
      .map((e) => join(e.parentPath, e.name))
    const prefix = to && !to.endsWith("/") ? `${to}/` : to
    const waiting = paths.values()
    const work = async () => {
      for (const path of waiting) {
        const key = prefix + relative(folder, path).split(sep).join("/")
        await this.upload(key, path, rest)
        onFile?.(key)
      }
    }
    await Promise.all(Array.from({ length: 4 }, work))
    return paths.length
  }

  /** Gets a file: `await (await bucket.download(key)).toFile("copy.jpg")`, or `.text()`, `.json()`, `.bytes()`, `.stream`. */
  async download(
    key: string,
    options: {
      versionId?: string
      customerKey?: Uint8Array
      signal?: AbortSignal
    } = {}
  ): Promise<DownloadedFile> {
    checkKey(key)
    const read = (range?: string, etag?: string) =>
      this.run(
        () =>
          this.s3.send(
            new GetObjectCommand({
              Bucket: this.name,
              Key: key,
              VersionId: options.versionId,
              Range: range,
              IfMatch: etag,
              ...customer(options.customerKey),
            }),
            {
              abortSignal: options.signal,
            }
          ),
        key
      )
    const file = await read()
    const info = infoOf(key, file)
    // If-Match: never finish one file with the end of another that replaced it
    return new DownloadedFile(
      info,
      file.Body as Readable,
      async (byte) => (await read(`bytes=${byte}-`, file.ETag)).Body as Readable
    )
  }

  /** What is known about a file, without the file. */
  async info(
    key: string,
    options: { versionId?: string; customerKey?: Uint8Array } = {}
  ): Promise<FileInfo> {
    checkKey(key)
    try {
      const head = await this.run(
        () =>
          this.s3.send(
            new HeadObjectCommand({
              Bucket: this.name,
              Key: key,
              VersionId: options.versionId,
              ...customer(options.customerKey),
            })
          ),
        key
      )
      return infoOf(key, head)
    } catch (error) {
      // An answer to HEAD has no body, so a missing bucket looks like a missing file: ask which (this throws NoSuchBucket)
      if (error instanceof TemboError && error.code === "NoSuchKey")
        await this.run(() =>
          this.s3.send(new HeadBucketCommand({ Bucket: this.name }))
        )
      throw error
    }
  }

  /** More than `info`: the parts of a file uploaded in parts, and the checksums its uploader sent. */
  async details(
    key: string,
    options: { versionId?: string; customerKey?: Uint8Array } = {}
  ): Promise<FileDetails> {
    checkKey(key)
    const got = await this.run(
      () =>
        this.s3.send(
          new GetObjectAttributesCommand({
            Bucket: this.name,
            Key: key,
            VersionId: options.versionId,
            ObjectAttributes: [
              "ETag",
              "Checksum",
              "ObjectParts",
              "StorageClass",
              "ObjectSize",
            ],
            ...customer(options.customerKey),
          })
        ),
      key
    )
    const checksums = Object.fromEntries(
      Object.entries(got.Checksum ?? {}).flatMap(([name, value]) =>
        name.startsWith("Checksum") && typeof value === "string"
          ? [[name.slice("Checksum".length), value]]
          : []
      )
    )
    return {
      key,
      size: got.ObjectSize ?? 0,
      etag: unquote(got.ETag),
      storageClass: got.StorageClass ?? "STANDARD",
      modifiedAt: got.LastModified,
      versionId: got.VersionId,
      parts: got.ObjectParts?.TotalPartsCount,
      checksums,
    }
  }

  async exists(key: string): Promise<boolean> {
    try {
      await this.info(key)
      return true
    } catch (error) {
      // info has already told a missing bucket (NoSuchBucket, thrown on) from a missing file
      if (
        error instanceof TemboError &&
        error.notFound &&
        error.code !== "NoSuchBucket"
      )
        return false
      throw error
    }
  }

  /** Every file, or those under a prefix, however many there are: `for await (const file of bucket.list("photos/"))`. */
  async *list(prefix = ""): AsyncGenerator<ListedFile, void, undefined> {
    let token: string | undefined
    do {
      const page = await this.run(() =>
        this.s3.send(
          new ListObjectsV2Command({
            Bucket: this.name,
            Prefix: prefix || undefined,
            ContinuationToken: token,
          })
        )
      )
      for (const f of page.Contents ?? [])
        yield {
          key: f.Key ?? "",
          size: f.Size ?? 0,
          etag: unquote(f.ETag),
          modifiedAt: f.LastModified,
        }
      token = page.IsTruncated ? page.NextContinuationToken : undefined
    } while (token)
  }

  /** What is directly in one folder: its files, and the folders in it. */
  async folder(path = ""): Promise<{ folders: string[]; files: ListedFile[] }> {
    const prefix = path && !path.endsWith("/") ? `${path}/` : path
    const folders: string[] = []
    const files: ListedFile[] = []
    let token: string | undefined
    do {
      const page = await this.run(() =>
        this.s3.send(
          new ListObjectsV2Command({
            Bucket: this.name,
            Prefix: prefix || undefined,
            Delimiter: "/",
            ContinuationToken: token,
          })
        )
      )
      folders.push(
        ...(page.CommonPrefixes ?? []).flatMap((p) => p.Prefix ?? [])
      )
      for (const f of page.Contents ?? [])
        if (f.Key !== prefix)
          files.push({
            key: f.Key ?? "",
            size: f.Size ?? 0,
            etag: unquote(f.ETag),
            modifiedAt: f.LastModified,
          })
      token = page.IsTruncated ? page.NextContinuationToken : undefined
    } while (token)
    return { folders, files }
  }

  /**
   * Copies a file without it passing through here, with its type, metadata and tags. A file under your own key needs
   * it, and the copy is sealed with it too unless `encryption` says otherwise.
   */
  async copy(
    from: string,
    to: string,
    options: {
      toBucket?: string
      versionId?: string
      storageClass?: StorageClass
      customerKey?: Uint8Array
      encryption?: Encryption
    } = {}
  ): Promise<void> {
    checkKey(from)
    checkKey(to)
    const source = `${this.name}/${encodeKey(from)}${options.versionId ? `?versionId=${encodeURIComponent(options.versionId)}` : ""}`
    const encryption =
      options.encryption ??
      (options.customerKey ? { customerKey: options.customerKey } : undefined)
    await this.run(
      () =>
        this.s3.send(
          new CopyObjectCommand({
            Bucket: options.toBucket ?? this.name,
            Key: to,
            CopySource: source,
            StorageClass: options.storageClass as S3StorageClass | undefined,
            ...sourceCustomer(options.customerKey),
            ...sealing(encryption),
          })
        ),
      from
    )
  }

  /** Gives a file a new name in its bucket, at once whatever its size: nothing is copied. */
  async rename(
    from: string,
    to: string,
    options: { onlyIfUnchanged?: string } = {}
  ): Promise<void> {
    checkKey(from)
    checkKey(to)
    if (from === to) return
    await this.run(
      () =>
        this.s3.send(
          new RenameObjectCommand({
            Bucket: this.name,
            Key: to,
            RenameSource: `${this.name}/${encodeKey(from)}`,
            SourceIfMatch: options.onlyIfUnchanged,
          })
        ),
      from
    )
  }

  /**
   * Makes several changes to files of this bucket as one: every one of them, or none. If one fails, or the server stops
   * halfway, the files are as they were, and the error's `details.operation` says which change it was.
   *
   * ```ts
   * await bucket.transaction([
   *   { put: "index.html", body: { text: html }, onlyIfUnchanged: etag },
   *   { copy: "uploads/app.js", to: "app.js" }, // uploaded first, of any size: nothing moves on disk
   *   { delete: "uploads/app.js" },
   * ])
   * ```
   *
   * At most 1,000 changes, each to a different file. The whole of it is one request, so put large files with `upload`
   * first and copy them into place. It is never sent again by itself after a broken connection: check, then retry.
   */
  async transaction(changes: readonly Change[]): Promise<TransactionResult> {
    for (const change of changes) {
      checkKey(
        "put" in change
          ? change.put
          : "copy" in change
            ? change.to
            : change.delete
      )
      if ("copy" in change) checkKey(change.copy)
    }
    return sendTransaction(this.tembo, this.name, changes)
  }

  /** Renames within the bucket; to another bucket, copies and then deletes. */
  async move(
    from: string,
    to: string,
    options: { toBucket?: string } = {}
  ): Promise<void> {
    if ((options.toBucket ?? this.name) === this.name)
      return this.rename(from, to)
    await this.copy(from, to, options)
    await this.delete(from)
  }

  /**
   * Deletes one file or any number of them. Throws if even one could not be deleted, with the ones that are left in
   * `error.details.failed`. Where versions are kept the files are hidden, and `restore` brings them back.
   */
  async delete(
    keys: string | readonly (string | { key: string; versionId?: string })[],
    options: { versionId?: string; evenIfLocked?: boolean } = {}
  ): Promise<void> {
    const all = (
      typeof keys === "string"
        ? [{ key: keys, versionId: options.versionId }]
        : keys
    ).map((k) => (typeof k === "string" ? { key: k, versionId: undefined } : k))
    all.forEach((k) => checkKey(k.key))
    const failed: NonNullable<TemboError["details"]["failed"]> = []
    for (let at = 0; at < all.length; at += 1000) {
      const Objects = all
        .slice(at, at + 1000)
        .map((k) => ({ Key: k.key, VersionId: k.versionId }))
      const { Errors } = await this.run(() =>
        this.s3.send(
          new DeleteObjectsCommand({
            Bucket: this.name,
            Delete: { Objects, Quiet: true },
            BypassGovernanceRetention: options.evenIfLocked || undefined,
          })
        )
      )
      for (const e of Errors ?? [])
        failed.push({
          key: e.Key ?? "",
          code: e.Code ?? "Unknown",
          message: e.Message ?? "",
        })
    }
    const [first] = failed
    if (first) {
      const what =
        failed.length === 1
          ? `"${first.key}" could not be deleted`
          : `${failed.length} of ${all.length} files could not be deleted. The first is "${first.key}"`
      throw new TemboError(
        `${what}: ${first.message || first.code}`,
        first.code,
        { bucket: this.name, key: first.key, failed }
      )
    }
  }

  /** Deletes a folder with everything in it. Returns how many files that were. */
  async deleteFolder(path: string): Promise<number> {
    if (!path.replaceAll("/", ""))
      throw new TemboError(
        "Which folder? Use empty() for the whole bucket.",
        "InvalidArgument"
      )
    const keys: string[] = []
    for await (const file of this.list(path.endsWith("/") ? path : `${path}/`))
      keys.push(file.key)
    await this.delete(keys)
    return keys.length
  }

  /** Deletes everything in the bucket for good, older versions included. */
  async empty(): Promise<void> {
    let batch: FileVersion[] = []
    for await (const version of this.versions()) {
      batch.push(version)
      if (batch.length === 1000) {
        await this.delete(batch)
        batch = []
      }
    }
    await this.delete(batch)
  }

  // ── Links ──────────────────────────────────────────────────────────────────

  /** An address where anyone can get a private file, until it expires. */
  async link(
    key: string,
    options: {
      expiresIn?: Duration
      downloadAs?: string
      versionId?: string
    } = {}
  ): Promise<string> {
    checkKey(key)
    const command = new GetObjectCommand({
      Bucket: this.name,
      Key: key,
      VersionId: options.versionId,
      ResponseContentDisposition: options.downloadAs
        ? disposition(options.downloadAs)
        : undefined,
    })
    return this.run(
      () =>
        getSignedUrl(this.s3, command, {
          expiresIn: seconds(options.expiresIn ?? "1h"),
        }),
      key
    )
  }

  /**
   * An address of a picture made from a file, until it expires: a `thumbnail` that fits a square of that many pixels
   * (for a video, its most typical frame near the start), or a `variant` such as `w_800,h_600,fit_cover,f_auto`. The
   * engine makes and keeps it, in the best format the browser asks for. Fine for an `<img src>`.
   */
  async pictureLink(
    key: string,
    options: ({ thumbnail: number } | { variant: string }) & {
      expiresIn?: Duration
      versionId?: string
    }
  ): Promise<string> {
    checkKey(key)
    const query: Record<string, string> =
      "thumbnail" in options
        ? { "tembo-thumbnail": String(options.thumbnail) }
        : { "tembo-variant": options.variant }
    return this.run(
      () =>
        signedGet(this.s3, this.name, key, query, {
          expiresIn: seconds(options.expiresIn ?? "1h"),
          versionId: options.versionId,
        }),
      key
    )
  }

  /**
   * A video's adaptive stream (HLS and DASH, from its own size down to 144p). Asking for it queues one that was never
   * made. Once `state` is "ready", give `master` to a player (hls.js, Safari, or any HLS player): its segments open
   * under the same address until `expiresAt`, so the player signs nothing. Null when the file is not a video, or the
   * engine makes no streams.
   */
  async stream(key: string): Promise<VideoStream | null> {
    checkKey(key)
    return this.run(async () => {
      const url = await signedGet(
        this.s3,
        this.name,
        key,
        { "tembo-stream": "" },
        { expiresIn: 60 }
      )
      const answer = await fetch(url)
      if ([400, 415, 501].includes(answer.status)) return null
      if (!answer.ok) throw await refusalOf(answer, key)
      const body = (await answer.json()) as VideoStream
      const at = (path: string | null) =>
        path ? this.tembo.endpoint + path : null
      return {
        state: body.state,
        progress: body.progress ?? 0,
        error: body.error ?? null,
        rungs: body.rungs ?? [],
        playable: body.playable ?? (body.state === "ready" && !!body.master),
        master: at(body.master),
        dash: at(body.dash),
        poster: at(body.poster),
        thumbnails: at(body.thumbnails),
        expiresAt: body.expiresAt ?? null,
      }
    }, key)
  }

  /**
   * A large picture as Deep Zoom tiles, for a viewer such as OpenSeadragon: `dzi` is the descriptor's address, and
   * its tiles open under the same address until `expiresAt`, so the viewer loads only what it shows and signs nothing.
   * Null when the file is not a picture, or the engine makes no pictures.
   */
  async zoom(key: string): Promise<PictureZoom | null> {
    checkKey(key)
    return this.run(async () => {
      const url = await signedGet(
        this.s3,
        this.name,
        key,
        { "tembo-zoom": "" },
        { expiresIn: 60 }
      )
      const answer = await fetch(url)
      if ([400, 415, 501].includes(answer.status)) return null
      if (!answer.ok) throw await refusalOf(answer, key)
      const body = (await answer.json()) as { dzi: string; expiresAt: string }
      return { dzi: this.tembo.endpoint + body.dzi, expiresAt: body.expiresAt }
    }, key)
  }

  /**
   * What a picture, video or sound is: its kind, size as shown and, for a video or sound, how long it plays. Read once
   * per version of the file and kept by the engine, so a list may ask for each video it shows. Null when the file is
   * none of these, or the engine reads no media.
   */
  async media(key: string): Promise<MediaInfo | null> {
    checkKey(key)
    return this.run(async () => {
      const url = await signedGet(
        this.s3,
        this.name,
        key,
        { "tembo-info": "" },
        { expiresIn: 60 }
      )
      const answer = await fetch(url)
      if ([400, 413, 415, 422, 501].includes(answer.status)) return null
      if (!answer.ok) throw await refusalOf(answer, key)
      return (await answer.json()) as MediaInfo
    }, key)
  }

  /**
   * Lets a browser send one file straight here, up to 64 MB, without knowing your key. The content type is part of the
   * link, and so is the exact size if you give it: anything else is refused.
   */
  async uploadLink(
    key: string,
    options: { expiresIn?: Duration; contentType?: string; size?: number } = {}
  ): Promise<UploadTarget> {
    checkKey(key)
    const expiresIn = seconds(options.expiresIn ?? "15m")
    const type = options.contentType ?? typeOf(key)
    const command = new PutObjectCommand({
      Bucket: this.name,
      Key: key,
      ContentType: type,
      ContentLength: options.size,
    })
    const url = await this.run(
      // Not signed unless asked, and then anything could be sent
      () =>
        getSignedUrl(this.s3, command, {
          expiresIn,
          signableHeaders: new Set([
            "host",
            "content-type",
            ...(options.size === undefined ? [] : ["content-length"]),
          ]),
        }),
      key
    )
    return {
      key,
      url,
      method: "PUT",
      headers: { "Content-Type": type },
      expiresAt: new Date(Date.now() + expiresIn * 1000).toISOString(),
    }
  }

  /** Like `uploadLink`, for when the size is not known before: with the largest size you accept, up to 64 MB. */
  async uploadForm(
    key: string,
    options: {
      maxSize: number
      minSize?: number
      expiresIn?: Duration
      contentType?: string
    }
  ): Promise<UploadTarget> {
    checkKey(key)
    const expiresIn = seconds(options.expiresIn ?? "15m")
    const type = options.contentType ?? typeOf(key)
    const { url, fields } = await this.run(
      () =>
        createPresignedPost(this.s3, {
          Bucket: this.name,
          Key: key,
          Expires: expiresIn,
          Fields: { "Content-Type": type },
          Conditions: [
            ["content-length-range", options.minSize ?? 0, options.maxSize],
          ],
        }),
      key
    )
    return {
      key,
      url,
      method: "POST",
      fields,
      expiresAt: new Date(Date.now() + expiresIn * 1000).toISOString(),
    }
  }

  /** The lasting address of a public file. It only opens when the file or its bucket is public. */
  publicUrl(key: string): string {
    return `${this.tembo.endpoint}/${this.name}/${encodeKey(key)}`
  }

  // ── More about a file ──────────────────────────────────────────────────────

  async setPublic(key: string, on: boolean): Promise<void> {
    await this.run(
      () =>
        this.s3.send(
          new PutObjectAclCommand({
            Bucket: this.name,
            Key: key,
            ACL: on ? "public-read" : "private",
          })
        ),
      key
    )
  }

  async tags(key: string): Promise<Record<string, string>> {
    const { TagSet } = await this.run(
      () =>
        this.s3.send(
          new GetObjectTaggingCommand({ Bucket: this.name, Key: key })
        ),
      key
    )
    return Object.fromEntries(
      (TagSet ?? []).map((t) => [t.Key ?? "", t.Value ?? ""])
    )
  }
  /** Replaces all tags of a file. */
  async setTags(key: string, tags: Record<string, string>): Promise<void> {
    const TagSet = Object.entries(tags).map(([Key, Value]) => ({ Key, Value }))
    await this.run(
      () =>
        this.s3.send(
          new PutObjectTaggingCommand({
            Bucket: this.name,
            Key: key,
            Tagging: { TagSet },
          })
        ),
      key
    )
  }

  /** Everything that is kept under a prefix, newest first for each file. */
  async *versions(prefix = ""): AsyncGenerator<FileVersion, void, undefined> {
    let KeyMarker: string | undefined
    let VersionIdMarker: string | undefined
    do {
      const page = await this.run(() =>
        this.s3.send(
          new ListObjectVersionsCommand({
            Bucket: this.name,
            Prefix: prefix || undefined,
            KeyMarker,
            VersionIdMarker,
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
      ): FileVersion => ({
        key: v.Key ?? "",
        versionId: v.VersionId ?? "null",
        size: v.Size ?? 0,
        modifiedAt: v.LastModified,
        latest: !!v.IsLatest,
        deleted,
      })
      // Versions and deletions arrive as two lists, each in order
      const rows = [
        ...(page.Versions ?? []).map((v) => view(v, false)),
        ...(page.DeleteMarkers ?? []).map((v) => view(v, true)),
      ]
      rows.sort(
        (a, b) =>
          Buffer.compare(Buffer.from(a.key), Buffer.from(b.key)) ||
          Number(b.latest) - Number(a.latest) ||
          (b.modifiedAt?.getTime() ?? 0) - (a.modifiedAt?.getTime() ?? 0) ||
          b.versionId.localeCompare(a.versionId)
      )
      yield* rows
      KeyMarker = page.IsTruncated ? page.NextKeyMarker : undefined
      VersionIdMarker = page.NextVersionIdMarker
    } while (KeyMarker)
  }

  /** Brings back a deleted file, or with `versionId` puts that version on top again. */
  async restore(
    key: string,
    options: { versionId?: string } = {}
  ): Promise<void> {
    let versionId = options.versionId
    if (!versionId) {
      for await (const v of this.versions(key)) {
        if (v.key !== key) break
        if (v.latest && !v.deleted) return // it is there
        if (!v.deleted) {
          versionId = v.versionId
          break
        }
      }
      if (!versionId)
        throw new TemboError(
          `Nothing is left of "${key}" in ${this.name}.`,
          "NoSuchKey",
          { status: 404, bucket: this.name, key }
        )
    }
    await this.copy(key, key, { versionId })
  }

  /**
   * Keeps a file from being deleted until a date. With "strict" nobody can shorten that, not even you. The bucket has to
   * be created with `lock`.
   */
  async lock(
    key: string,
    until: Date,
    options: { strict?: boolean; versionId?: string } = {}
  ): Promise<void> {
    const Retention = {
      Mode: options.strict ? ("COMPLIANCE" as const) : ("GOVERNANCE" as const),
      RetainUntilDate: until,
    }
    await this.run(
      () =>
        this.s3.send(
          new PutObjectRetentionCommand({
            Bucket: this.name,
            Key: key,
            VersionId: options.versionId,
            Retention,
          })
        ),
      key
    )
  }
  /** Keeps a file from being deleted until you turn this off again. */
  async hold(
    key: string,
    on: boolean,
    options: { versionId?: string } = {}
  ): Promise<void> {
    await this.run(
      () =>
        this.s3.send(
          new PutObjectLegalHoldCommand({
            Bucket: this.name,
            Key: key,
            VersionId: options.versionId,
            LegalHold: { Status: on ? "ON" : "OFF" },
          })
        ),
      key
    )
  }

  // ── Storage classes and archives ───────────────────────────────────────────

  /** Moves a file to another storage class, keeping everything else about it. */
  async setStorageClass(
    key: string,
    storageClass: StorageClass,
    options: { versionId?: string } = {}
  ): Promise<void> {
    checkKey(key)
    const source = `${this.name}/${encodeKey(key)}${options.versionId ? `?versionId=${encodeURIComponent(options.versionId)}` : ""}`
    await this.run(
      () =>
        this.s3.send(
          new CopyObjectCommand({
            Bucket: this.name,
            Key: key,
            CopySource: source,
            StorageClass: storageClass as S3StorageClass,
            MetadataDirective: "COPY",
          })
        ),
      key
    )
  }

  /**
   * Makes an archived file (GLACIER or DEEP_ARCHIVE) readable for some days. It stays archived: a copy is kept until
   * then. Asked again while readable, the days start over. Returns which of the two happened.
   */
  async unarchive(
    key: string,
    options: { days?: number; versionId?: string } = {}
  ): Promise<"unarchived" | "extended"> {
    checkKey(key)
    const out = await this.run(
      () =>
        this.s3.send(
          new RestoreObjectCommand({
            Bucket: this.name,
            Key: key,
            VersionId: options.versionId,
            RestoreRequest: { Days: options.days ?? 1 },
          })
        ),
      key
    )
    return out.$metadata.httpStatusCode === 202 ? "unarchived" : "extended"
  }

  // ── Asking a file ──────────────────────────────────────────────────────────

  /**
   * Runs SQL over a CSV or JSON file on the server, and returns only the rows asked for:
   * `await bucket.query("sales.csv", "SELECT s.city, s.total FROM S3Object s WHERE CAST(s.total AS INT) > 100")`.
   * Values in a CSV file are text unless cast.
   */
  async query<Row = Record<string, unknown>>(
    key: string,
    sql: string,
    options: QueryOptions = {}
  ): Promise<Row[]> {
    checkKey(key)
    const name = key.toLowerCase()
    const gzip = options.gzip ?? name.endsWith(".gz")
    const plain = gzip ? name.slice(0, -3) : name
    const format =
      options.format ??
      (plain.endsWith(".csv")
        ? "csv"
        : plain.endsWith(".jsonl") || plain.endsWith(".ndjson")
          ? "jsonLines"
          : plain.endsWith(".json")
            ? "json"
            : undefined)
    if (!format)
      throw new TemboError(
        `Is ${key} CSV or JSON? Say so with { format }.`,
        "InvalidArgument"
      )
    const input: InputSerialization = {
      CompressionType: gzip ? "GZIP" : "NONE",
      ...(format === "csv"
        ? {
            CSV: {
              FileHeaderInfo: options.header === false ? "NONE" : "USE",
              FieldDelimiter: options.delimiter ?? ",",
            },
          }
        : { JSON: { Type: format === "json" ? "DOCUMENT" : "LINES" } }),
    }
    const out = await this.run(
      () =>
        this.s3.send(
          new SelectObjectContentCommand({
            Bucket: this.name,
            Key: key,
            Expression: sql,
            ExpressionType: "SQL",
            InputSerialization: input,
            OutputSerialization: { JSON: { RecordDelimiter: "\n" } },
            ...customer(options.customerKey),
          }),
          { abortSignal: options.signal }
        ),
      key
    )
    const decoder = new TextDecoder()
    let text = ""
    for await (const event of out.Payload ?? []) {
      if (event.Records?.Payload)
        text += decoder.decode(event.Records.Payload, { stream: true })
    }
    text += decoder.decode()
    return text
      .split("\n")
      .filter((line) => line.trim())
      .map((line) => JSON.parse(line) as Row)
  }

  // ── Uploads in parts ───────────────────────────────────────────────────────

  /** Uploads in parts that were started and neither finished nor cancelled. Their parts take up room. */
  async *unfinishedUploads(
    prefix = ""
  ): AsyncGenerator<UnfinishedUpload, void, undefined> {
    let KeyMarker: string | undefined
    let UploadIdMarker: string | undefined
    do {
      const page = await this.run(() =>
        this.s3.send(
          new ListMultipartUploadsCommand({
            Bucket: this.name,
            Prefix: prefix || undefined,
            KeyMarker,
            UploadIdMarker,
          })
        )
      )
      for (const u of page.Uploads ?? [])
        yield {
          key: u.Key ?? "",
          uploadId: u.UploadId ?? "",
          startedAt: u.Initiated,
          storageClass: u.StorageClass ?? "STANDARD",
        }
      KeyMarker = page.IsTruncated ? page.NextKeyMarker : undefined
      UploadIdMarker = page.NextUploadIdMarker
    } while (KeyMarker)
  }

  /** Cancels an unfinished upload, and frees the room its parts took. */
  async cancelUpload(key: string, uploadId: string): Promise<void> {
    await this.run(
      () =>
        this.s3.send(
          new AbortMultipartUploadCommand({
            Bucket: this.name,
            Key: key,
            UploadId: uploadId,
          })
        ),
      key
    )
  }

  // ── The bucket itself ──────────────────────────────────────────────────────

  /** A setting that answers "not found" when it was never made. */
  private async optional<T>(call: () => Promise<T>): Promise<T | undefined> {
    try {
      return await this.run(call)
    } catch (error) {
      if (
        error instanceof TemboError &&
        error.notFound &&
        error.code !== "NoSuchBucket"
      )
        return undefined
      throw error
    }
  }
  private async rules(): Promise<LifecycleRule[]> {
    return (
      (
        await this.optional(() =>
          this.s3.send(
            new GetBucketLifecycleConfigurationCommand({ Bucket: this.name })
          )
        )
      )?.Rules ?? []
    )
  }

  async settings(): Promise<BucketSettings> {
    const Bucket = this.name
    const [
      versioning,
      policy,
      rules,
      replication,
      lock,
      encryption,
      cors,
      website,
      notifications,
    ] = await Promise.all([
      this.run(() => this.s3.send(new GetBucketVersioningCommand({ Bucket }))),
      this.policy(),
      this.rules(),
      this.optional(() =>
        this.s3.send(new GetBucketReplicationCommand({ Bucket }))
      ),
      this.optional(() =>
        this.s3.send(new GetObjectLockConfigurationCommand({ Bucket }))
      ),
      this.optional(() =>
        this.s3.send(new GetBucketEncryptionCommand({ Bucket }))
      ),
      this.optional(() => this.s3.send(new GetBucketCorsCommand({ Bucket }))),
      this.optional(() =>
        this.s3.send(new GetBucketWebsiteCommand({ Bucket }))
      ),
      this.run(() =>
        this.s3.send(new GetBucketNotificationConfigurationCommand({ Bucket }))
      ),
    ])
    const rule = (id: string) =>
      rules.find((r) => r.ID === id && r.Status === "Enabled")
    const destination = replication?.ReplicationConfiguration?.Rules?.find(
      (r) => r.Status === "Enabled"
    )?.Destination?.Bucket
    const move = rule(MOVE_RULE)?.Transitions?.[0]
    const sse =
      encryption?.ServerSideEncryptionConfiguration?.Rules?.[0]
        ?.ApplyServerSideEncryptionByDefault
    return {
      versioning: versioning.Status === "Enabled",
      public: !!policy?.Statement.some((s) => s.Sid === PUBLIC),
      deleteFilesAfterDays: rule(FILES_RULE)?.Expiration?.Days ?? null,
      deleteVersionsAfterDays:
        rule(VERSIONS_RULE)?.NoncurrentVersionExpiration?.NoncurrentDays ??
        null,
      copyTo: !destination
        ? null
        : destination.startsWith(REMOTE_ARN)
          ? destination.slice(REMOTE_ARN.length)
          : (destination.split(":").pop() ?? null),
      moveAfter:
        move?.Days !== undefined && move.StorageClass
          ? { days: move.Days, storageClass: move.StorageClass as StorageClass }
          : null,
      cors: cors?.CORSRules?.length
        ? cors.CORSRules.map((r) => ({
            origins: r.AllowedOrigins ?? [],
            methods: (r.AllowedMethods ?? []) as CorsRule["methods"],
            headers: r.AllowedHeaders,
            exposeHeaders: r.ExposeHeaders,
            maxAgeSeconds: r.MaxAgeSeconds,
          }))
        : null,
      website: website?.IndexDocument?.Suffix
        ? {
            index: website.IndexDocument.Suffix,
            error: website.ErrorDocument?.Key,
          }
        : null,
      notifications: [
        ...(notifications.TopicConfigurations ?? []).map((t) => ({
          url: t.TopicArn ?? "",
          events: t.Events ?? [],
          rules: t.Filter?.Key?.FilterRules,
        })),
      ].map(({ url, events, rules }) => ({
        url,
        events: events as string[],
        prefix: rules?.find((r) => r.Name?.toLowerCase() === "prefix")?.Value,
        suffix: rules?.find((r) => r.Name?.toLowerCase() === "suffix")?.Value,
      })),
      encryption: !sse
        ? null
        : sse.SSEAlgorithm === "aws:kms"
          ? { kmsKeyId: sse.KMSMasterKeyID ?? "" }
          : "server",
      lock: lock?.ObjectLockConfiguration?.ObjectLockEnabled === "Enabled",
      encrypted: !!encryption,
    }
  }

  /** The bucket policy, or null when it has none. */
  async policy(): Promise<BucketPolicy | null> {
    const got = await this.optional(() =>
      this.s3.send(new GetBucketPolicyCommand({ Bucket: this.name }))
    )
    return got?.Policy ? (JSON.parse(got.Policy) as BucketPolicy) : null
  }

  /**
   * Replaces the bucket policy; null removes it. `configure({ public })` keeps a statement of its own in it
   * ("TemboPublicRead"), and leaves the others alone.
   */
  async setPolicy(policy: BucketPolicy | null): Promise<void> {
    const Bucket = this.name
    await this.run(() =>
      policy?.Statement.length
        ? this.s3.send(
            new PutBucketPolicyCommand({
              Bucket,
              Policy: JSON.stringify({ Version: "2012-10-17", ...policy }),
            })
          )
        : this.s3.send(new DeleteBucketPolicyCommand({ Bucket }))
    )
  }

  /** Changes the settings you name, and leaves the others alone. */
  async configure(
    change: Partial<Omit<BucketSettings, "lock" | "encrypted">>
  ): Promise<void> {
    const Bucket = this.name
    const send = (call: () => Promise<unknown>) => this.run(call)
    if (change.versioning !== undefined) {
      const Status = change.versioning ? "Enabled" : "Suspended"
      await send(() =>
        this.s3.send(
          new PutBucketVersioningCommand({
            Bucket,
            VersioningConfiguration: { Status },
          })
        )
      )
    }
    if (change.public !== undefined) {
      const others = ((await this.policy())?.Statement ?? []).filter(
        (s) => s.Sid !== PUBLIC
      )
      const open: PolicyStatement = {
        Sid: PUBLIC,
        Effect: "Allow",
        Principal: "*",
        Action: "s3:GetObject",
        Resource: `arn:aws:s3:::${Bucket}/*`,
      }
      await this.setPolicy({
        Statement: change.public ? [...others, open] : others,
      })
    }
    const {
      deleteFilesAfterDays: files,
      deleteVersionsAfterDays: versions,
      moveAfter: move,
    } = change
    if (files !== undefined || versions !== undefined || move !== undefined) {
      const all = { Status: "Enabled", Filter: { Prefix: "" } } as const
      // Rules made elsewhere stay
      const mine = [
        files !== undefined && FILES_RULE,
        versions !== undefined && VERSIONS_RULE,
        move !== undefined && MOVE_RULE,
      ]
      const Rules = (await this.rules()).filter(
        (r) => !mine.includes(r.ID ?? "")
      )
      if (files)
        Rules.push({ ...all, ID: FILES_RULE, Expiration: { Days: files } })
      if (versions)
        Rules.push({
          ...all,
          ID: VERSIONS_RULE,
          NoncurrentVersionExpiration: { NoncurrentDays: versions },
          Expiration: { ExpiredObjectDeleteMarker: true },
        })
      if (move)
        Rules.push({
          ...all,
          ID: MOVE_RULE,
          Transitions: [
            {
              Days: move.days,
              StorageClass: move.storageClass as TransitionStorageClass,
            },
          ],
        })
      await send(() =>
        Rules.length
          ? this.s3.send(
              new PutBucketLifecycleConfigurationCommand({
                Bucket,
                LifecycleConfiguration: { Rules },
              })
            )
          : this.s3.send(new DeleteBucketLifecycleCommand({ Bucket }))
      )
    }
    if (change.copyTo !== undefined) {
      const [server, bucket] = change.copyTo?.includes(":")
        ? change.copyTo.split(":", 2)
        : [undefined, change.copyTo]
      const arn = server
        ? `${REMOTE_ARN}${server}:${bucket}`
        : `arn:aws:s3:::${bucket}`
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
      await send(() =>
        change.copyTo
          ? this.s3.send(
              new PutBucketReplicationCommand({
                Bucket,
                ReplicationConfiguration: { Role: "tembo", Rules },
              })
            )
          : this.s3.send(new DeleteBucketReplicationCommand({ Bucket }))
      )
    }
    if (change.cors !== undefined) {
      const CORSRules = (change.cors ?? []).map((r) => ({
        AllowedOrigins: r.origins,
        AllowedMethods: r.methods,
        AllowedHeaders: r.headers,
        ExposeHeaders: r.exposeHeaders,
        MaxAgeSeconds: r.maxAgeSeconds,
      }))
      await send(() =>
        CORSRules.length
          ? this.s3.send(
              new PutBucketCorsCommand({
                Bucket,
                CORSConfiguration: { CORSRules },
              })
            )
          : this.s3.send(new DeleteBucketCorsCommand({ Bucket }))
      )
    }
    if (change.website !== undefined) {
      const site = change.website
      await send(() =>
        site
          ? this.s3.send(
              new PutBucketWebsiteCommand({
                Bucket,
                WebsiteConfiguration: {
                  IndexDocument: { Suffix: site.index },
                  ErrorDocument: site.error ? { Key: site.error } : undefined,
                },
              })
            )
          : this.s3.send(new DeleteBucketWebsiteCommand({ Bucket }))
      )
    }
    if (change.notifications !== undefined) {
      const TopicConfigurations = change.notifications.map((n, i) => {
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
      // The server sends each address a test delivery once saved
      await send(() =>
        this.s3.send(
          new PutBucketNotificationConfigurationCommand({
            Bucket,
            NotificationConfiguration: { TopicConfigurations },
          })
        )
      )
    }
    if (change.encryption !== undefined) {
      const e = change.encryption
      await send(() =>
        e
          ? this.s3.send(
              new PutBucketEncryptionCommand({
                Bucket,
                ServerSideEncryptionConfiguration: {
                  Rules: [
                    {
                      ApplyServerSideEncryptionByDefault:
                        e === "server"
                          ? { SSEAlgorithm: "AES256" }
                          : {
                              SSEAlgorithm: "aws:kms",
                              KMSMasterKeyID: e.kmsKeyId,
                            },
                    },
                  ],
                },
              })
            )
          : this.s3.send(new DeleteBucketEncryptionCommand({ Bucket }))
      )
    }
  }
}
