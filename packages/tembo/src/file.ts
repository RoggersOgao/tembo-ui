import { randomUUID } from "node:crypto"
import { createWriteStream } from "node:fs"
import { mkdir, rename, rm, stat } from "node:fs/promises"
import { dirname } from "node:path"
import type { Readable } from "node:stream"
import { pipeline } from "node:stream/promises"
import { TemboError } from "./errors.js"

export interface FileInfo {
  key: string
  size: number
  contentType: string
  etag: string
  modifiedAt: Date | undefined
  /** Only in a bucket that keeps versions. */
  versionId: string | undefined
  /** What you stored with it. Names come back in lower case. */
  metadata: Record<string, string>
  /** How it is kept: STANDARD unless moved. GLACIER and DEEP_ARCHIVE have to be unarchived before they are read. */
  storageClass: string
  /** Until when an archived file can be read, after `unarchive`. */
  readableUntil: Date | undefined
  /** "server" (the server's key), "kms" (one of its KMS keys), "customer" (your own key) or null. */
  encryption: "server" | "kms" | "customer" | null
}

/** @internal What a GET or HEAD says about a file. */
export function infoOf(
  key: string,
  head: {
    ContentLength?: number
    ContentType?: string
    ETag?: string
    LastModified?: Date
    VersionId?: string
    Metadata?: Record<string, string>
    StorageClass?: string
    Restore?: string
    ServerSideEncryption?: string
    SSECustomerAlgorithm?: string
  }
): FileInfo {
  const until = /expiry-date="([^"]+)"/.exec(head.Restore ?? "")?.[1]
  return {
    key,
    size: head.ContentLength ?? 0,
    contentType: head.ContentType ?? "application/octet-stream",
    etag: (head.ETag ?? "").replaceAll('"', ""),
    modifiedAt: head.LastModified,
    versionId: head.VersionId,
    metadata: head.Metadata ?? {},
    storageClass: head.StorageClass ?? "STANDARD",
    readableUntil: until ? new Date(until) : undefined,
    encryption: head.SSECustomerAlgorithm
      ? "customer"
      : head.ServerSideEncryption === "aws:kms"
        ? "kms"
        : head.ServerSideEncryption
          ? "server"
          : null,
  }
}

/** How often a download that breaks off is picked up again before it counts as failed. */
const RESUMES = 5

/** A file on its way here. Read it once, in the way that suits. */
export class DownloadedFile {
  /** @internal */
  constructor(
    readonly info: FileInfo,
    /** The bytes as a Node.js stream, for example to pipe into a response. */
    readonly stream: Readable,
    private readonly from: (byte: number) => Promise<Readable>
  ) {}

  async bytes(): Promise<Uint8Array> {
    const chunks: Buffer[] = []
    for await (const chunk of this.stream) chunks.push(chunk as Buffer)
    return Buffer.concat(chunks)
  }
  async text(): Promise<string> {
    return new TextDecoder().decode(await this.bytes())
  }
  async json<T = unknown>(): Promise<T> {
    return JSON.parse(await this.text()) as T
  }

  /**
   * Saves it, making folders as needed. A connection that breaks is picked up where it stopped, and the file only
   * appears under its name once it is complete.
   */
  async toFile(path: string): Promise<void> {
    const { size, key } = this.info
    await mkdir(dirname(path), { recursive: true })
    const part = `${path}.${randomUUID()}.part`
    try {
      let stream = this.stream
      for (let resumed = 0; ; resumed++) {
        const failed = await pipeline(
          stream,
          createWriteStream(part, { flags: "a" })
        ).then(
          () => null,
          (e: unknown) => e as Error
        )
        const here = (await stat(part)).size
        if (here === size) break
        if (failed?.name === "AbortError" || resumed === RESUMES) {
          throw failed?.name === "AbortError"
            ? failed
            : new TemboError(
                `The download of "${key}" kept breaking off: ${here} of ${size} bytes arrived.`,
                "Incomplete",
                { key, cause: failed }
              )
        }
        if (here > size)
          throw new TemboError(
            `"${key}" was longer than announced.`,
            "Incomplete",
            { key }
          )
        stream = await this.from(here)
      }
      await rename(part, path)
    } catch (error) {
      await rm(part, { force: true })
      throw error
    }
  }
}
