// services/storage/upload.service.ts
//
// Uploads. A file arrives in pieces, so a lost connection costs one piece and not the file: the browser asks which
// pieces are here and sends the rest. The `uploads` row is the record of it; the engine holds the bytes until the last
// piece is in, and only then does the file appear in the bucket.

import { db, Prisma, type Upload } from "@repo/database"
import { ErrorCode } from "@intellisirn/api-utils"

import { ENV } from "../../config/config"
import {
  badRequest,
  conflict,
  HttpError,
  notFound,
} from "../../utils/http-error"
import { BucketService } from "./bucket.service"
import { engine } from "./engine"
import { LimitsService } from "./limits"
import { ObjectService } from "./object.service"

const MAX_PARTS = 10_000 // S3's limit, and the engine's
export const CHUNK = ENV.UPLOAD_CHUNK_BYTES
export const MAX_FILE_BYTES = MAX_PARTS * CHUNK

type Parts = Record<string, { etag: string; size: number }>

const view = (u: Upload) => ({
  id: u.id,
  bucketId: u.bucketId,
  key: u.key,
  size: Number(u.size),
  chunkSize: u.chunk_size,
  totalChunks: u.total_chunks,
  /** Numbers of the pieces that are here, counted from 1. */
  received: Object.keys((u.parts_info as Parts | null) ?? {})
    .map(Number)
    .sort((a, b) => a - b),
  status: u.status,
})

export class UploadService {
  private static async own(userId: string, id: string) {
    const upload = await db.upload.findFirst({
      where: { id, userId },
      include: { bucket: { select: { name: true } } },
    })
    if (!upload) throw notFound("Upload")
    return upload
  }

  static get = async (userId: string, id: string) =>
    view(await this.own(userId, id))

  static async start(
    userId: string,
    bucketId: string,
    input: { key: string; size: number; contentType?: string }
  ) {
    const key = ObjectService.checkKey(input.key)
    if (key.endsWith("/"))
      throw badRequest("A file name cannot end in a slash", "key")
    if (input.size > MAX_FILE_BYTES)
      throw new HttpError(
        ErrorCode.FILE_TOO_LARGE,
        `Files can be up to ${Math.floor(MAX_FILE_BYTES / 1024 ** 3)} GB`
      )
    const bucket = await BucketService.own(userId, bucketId)
    BucketService.assertRoom(bucket, input.size)
    await LimitsService.assertRoom(bucket.userId, input.size, 1)

    // The same file into the same place, started before and not finished: carry on with it, from the pieces it has
    const open = await db.upload.findFirst({
      where: {
        userId,
        bucketId,
        key,
        size: input.size,
        status: "UPLOADING",
        chunk_size: CHUNK,
      },
      orderBy: { last_heartbeat: "desc" },
    })
    if (open) {
      const touched = await db.upload.update({
        where: { id: open.id },
        data: { last_heartbeat: new Date() },
      })
      return view(touched)
    }

    const contentType = input.contentType || "application/octet-stream"
    const uploadId = await BucketService.inEngine(bucket, () =>
      engine.startUpload(bucket.name, key, contentType)
    )
    const upload = await db.upload.create({
      data: {
        upload_id: uploadId,
        userId,
        bucketId,
        key,
        size: input.size,
        status: "UPLOADING",
        chunk_size: CHUNK,
        total_chunks: Math.ceil(input.size / CHUNK),
        content_type: contentType,
        parts_info: {},
      },
    })
    return view(upload)
  }

  static async receive(
    userId: string,
    id: string,
    number: number,
    body: Buffer
  ) {
    const upload = await this.own(userId, id)
    if (upload.status !== "UPLOADING")
      throw conflict("This upload is no longer open")
    if (!Number.isInteger(number) || number < 1 || number > upload.total_chunks)
      throw badRequest("There is no such piece in this upload")
    const expected =
      number < upload.total_chunks
        ? upload.chunk_size
        : Number(upload.size) - upload.chunk_size * (upload.total_chunks - 1)
    if (body.length !== expected)
      throw badRequest(
        `Piece ${number} should be ${expected} bytes and was ${body.length}`
      )

    const etag = await engine.putPart(
      upload.bucket.name,
      upload.key,
      upload.upload_id,
      number,
      body
    )
    // Pieces arrive side by side. One statement adds this one, so two that land together cannot undo each other, and
    // a piece sent twice counts once.
    const part = JSON.stringify({ [number]: { etag, size: body.length } })
    await db.$executeRaw`
            WITH merged AS (
                SELECT id, COALESCE(parts_info, '{}'::jsonb) || ${part}::jsonb AS parts FROM uploads WHERE id = ${id} FOR UPDATE
            )
            UPDATE uploads u SET
                parts_info = m.parts,
                received_chunks = (SELECT count(*) FROM jsonb_object_keys(m.parts)),
                uploaded = (SELECT COALESCE(sum((value->>'size')::bigint), 0) FROM jsonb_each(m.parts)),
                last_heartbeat = now(),
                updated_at = now()
            FROM merged m WHERE u.id = m.id`
  }

  /**
   * A file no bigger than one piece, in one request: no upload to open and close, so a folder of many small files goes
   * up in a third of the trips.
   */
  static async whole(
    userId: string,
    bucketId: string,
    input: { key: string; contentType?: string },
    body: Buffer
  ) {
    const key = ObjectService.checkKey(input.key)
    if (key.endsWith("/"))
      throw badRequest("A file name cannot end in a slash", "key")
    if (body.length > CHUNK)
      throw badRequest(`Files over ${CHUNK} bytes go up in pieces`)
    const bucket = await BucketService.own(userId, bucketId)
    BucketService.assertRoom(bucket, body.length)
    await LimitsService.assertRoom(bucket.userId, body.length, 1)
    const contentType = input.contentType || "application/octet-stream"
    const etag = await BucketService.inEngine(bucket, () =>
      engine.put(bucket.name, key, body, contentType)
    )
    await BucketService.filesChanged(userId, bucketId)
    return { key, size: body.length, etag, bucketId }
  }

  /**
   * Many small files in one request: the checks, the bucket and the bookkeeping once for all of them. A file that
   * cannot be stored is said so for itself; the others are stored all the same.
   */
  static async batch(
    userId: string,
    bucketId: string,
    files: { key: string; contentType?: string; body: Buffer }[]
  ) {
    const bucket = await BucketService.own(userId, bucketId)
    const bytes = files.reduce((sum, f) => sum + f.body.length, 0)
    BucketService.assertRoom(bucket, bytes)
    await LimitsService.assertRoom(bucket.userId, bytes, files.length)
    const stored: { key: string; etag: string }[] = []
    const failed: { key: string; message: string }[] = []
    const queue = [...files]
    await Promise.all(
      Array.from({ length: Math.min(8, files.length) }, async () => {
        for (let f = queue.shift(); f; f = queue.shift()) {
          try {
            const key = ObjectService.checkKey(f.key)
            if (key.endsWith("/"))
              throw badRequest("A file name cannot end in a slash", "key")
            const file = f
            const etag = await BucketService.inEngine(bucket, () =>
              engine.put(
                bucket.name,
                key,
                file.body,
                file.contentType || "application/octet-stream"
              )
            )
            stored.push({ key, etag })
          } catch (error) {
            failed.push({
              key: f.key,
              message:
                error instanceof Error ? error.message : "Could not be stored",
            })
          }
        }
      })
    )
    if (stored.length) await BucketService.filesChanged(userId, bucketId)
    return { stored, failed }
  }

  static async finish(userId: string, id: string) {
    const upload = await this.own(userId, id)
    if (upload.status === "COMPLETED") return view(upload) // asked twice: the first answer was lost on the way
    if (upload.status !== "UPLOADING")
      throw conflict("This upload is no longer open")
    const parts = (upload.parts_info as Parts | null) ?? {}
    const missing = upload.total_chunks - Object.keys(parts).length
    if (missing > 0)
      throw conflict(
        `${missing} ${missing === 1 ? "piece has" : "pieces have"} not arrived yet`
      )

    const bucket = await BucketService.own(userId, upload.bucketId)
    BucketService.assertRoom(bucket, Number(upload.size)) // others may have filled it meanwhile
    await LimitsService.assertRoom(bucket.userId, Number(upload.size), 1)

    if (upload.total_chunks === 0) {
      await engine.abortUpload(bucket.name, upload.key, upload.upload_id)
      await engine.put(
        bucket.name,
        upload.key,
        Buffer.alloc(0),
        upload.content_type ?? "application/octet-stream"
      )
    } else {
      await engine.finishUpload(
        bucket.name,
        upload.key,
        upload.upload_id,
        Object.entries(parts)
          .map(([n, p]) => ({ number: Number(n), etag: p.etag }))
          .sort((a, b) => a.number - b.number)
      )
    }
    const done = await db.upload.update({
      where: { id },
      data: { status: "COMPLETED", end_time: new Date() },
    })
    await BucketService.filesChanged(userId, upload.bucketId)
    return view(done)
  }

  static async cancel(userId: string, id: string) {
    const upload = await this.own(userId, id)
    if (upload.status === "COMPLETED")
      throw conflict("This file is already uploaded")
    await this.discard(upload)
  }

  /**
   * Uploads started and not finished, newest first. Their pieces wait a day after the last one arrived; sending the
   * same file to the same place carries on from them.
   */
  static async unfinished(userId: string) {
    const rows = await db.upload.findMany({
      where: { userId, status: "UPLOADING" },
      include: { bucket: { select: { name: true } } },
      orderBy: { last_heartbeat: "desc" },
      take: 500,
    })
    return rows.map((u) => {
      const active = u.last_heartbeat ?? u.start_time
      return {
        ...view(u),
        bucketName: u.bucket.name,
        receivedBytes: Number(u.uploaded),
        startedAt: u.start_time.toISOString(),
        lastActiveAt: active.toISOString(),
        expiresAt: new Date(active.getTime() + 86_400_000).toISOString(),
      }
    })
  }

  /** Uploads nobody has sent a piece of for a day: their bytes still take up room in the engine. */
  static async discardAbandoned(): Promise<number> {
    const abandoned = await db.upload.findMany({
      where: {
        status: "UPLOADING",
        last_heartbeat: { lt: new Date(Date.now() - 86_400_000) },
      },
      include: { bucket: { select: { name: true } } },
      take: 500,
    })
    for (const upload of abandoned) await this.discard(upload)
    return abandoned.length
  }

  private static async discard(
    upload: Prisma.UploadGetPayload<{
      include: { bucket: { select: { name: true } } }
    }>
  ) {
    await engine.abortUpload(upload.bucket.name, upload.key, upload.upload_id)
    await db.upload.update({
      where: { id: upload.id },
      data: { status: "FAILED", end_time: new Date(), parts_info: {} },
    })
  }
}
