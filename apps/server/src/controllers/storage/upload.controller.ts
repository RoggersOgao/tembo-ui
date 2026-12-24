import type { Request, Response } from "express"
import { createSuccessResponse } from "@intellisirn/api-utils"

import { ActivityService } from "../../services/account/activity.service"
import { UploadService } from "../../services/storage/upload.service"
import { badRequest } from "../../utils/http-error"
import { param } from "../../utils/param"
import { checkBody } from "../../utils/validate"

/** The most files one batch may carry. */
const BATCH_FILES = 100

export class UploadController {
  static start = async (req: Request, res: Response) => {
    const input = await checkBody<{
      key: string
      size: number
      contentType?: string
    }>(req, {
      key: "required|string|max:1024",
      size: "required|number|integer|min:0",
      contentType: "optional|string|max:200",
    })
    res
      .status(201)
      .json(
        createSuccessResponse(
          await UploadService.start(req.user!.id, param(req, "bucketId"), input)
        )
      )
  }

  /** A small file whole: PUT /buckets/:bucketId/files?key=…&type=…, the bytes as the body. */
  static whole = async (req: Request, res: Response) => {
    // An empty file has no body for the parser to read
    const body = Buffer.isBuffer(req.body)
      ? req.body
      : req.headers["content-length"] === "0"
        ? Buffer.alloc(0)
        : null
    if (!body) throw badRequest("Send the file as application/octet-stream")
    const key = typeof req.query.key === "string" ? req.query.key : ""
    if (!key || key.length > 1024)
      throw badRequest("Say which file this is", "key")
    const type =
      typeof req.query.type === "string" && req.query.type.length <= 200
        ? req.query.type
        : undefined
    const file = await UploadService.whole(
      req.user!.id,
      param(req, "bucketId"),
      { key, contentType: type },
      body
    )
    await ActivityService.record(
      req,
      "object.upload",
      { type: "object", name: file.key, bucketId: file.bucketId },
      { size: file.size }
    )
    res.status(201).json(createSuccessResponse(file, "Uploaded"))
  }

  static unfinished = async (req: Request, res: Response) => {
    res.json(
      createSuccessResponse(await UploadService.unfinished(req.user!.id))
    )
  }

  /**
   * Small files together: PUT /buckets/:bucketId/files/batch. The body is a 4-byte length (big-endian), that many bytes
   * of JSON listing the files ([{ key, size, type? }]), then the files' bytes one after another in that order.
   */
  static batch = async (req: Request, res: Response) => {
    const body = req.body
    if (!Buffer.isBuffer(body) || body.length < 4)
      throw badRequest("Send the files as application/octet-stream")
    const length = body.readUInt32BE(0)
    if (length > 1024 * 1024 || 4 + length > body.length)
      throw badRequest("The list of files is not readable")
    let list: unknown
    try {
      list = JSON.parse(body.subarray(4, 4 + length).toString("utf8"))
    } catch {
      throw badRequest("The list of files is not readable")
    }
    if (!Array.isArray(list) || !list.length || list.length > BATCH_FILES)
      throw badRequest(`Send 1 to ${BATCH_FILES} files at a time`)
    let at = 4 + length
    const files = list.map(
      (f: { key?: unknown; size?: unknown; type?: unknown }) => {
        if (typeof f?.key !== "string" || !f.key || f.key.length > 1024)
          throw badRequest("Every file needs a name", "key")
        if (!Number.isInteger(f.size) || (f.size as number) < 0)
          throw badRequest("Every file needs its size")
        const size = f.size as number
        const file = {
          key: f.key,
          contentType:
            typeof f.type === "string" && f.type.length <= 200
              ? f.type
              : undefined,
          body: body.subarray(at, at + size),
        }
        at += size
        return file
      }
    )
    if (at !== body.length)
      throw badRequest("The sizes listed do not add up to what was sent")
    const result = await UploadService.batch(
      req.user!.id,
      param(req, "bucketId"),
      files
    )
    if (result.stored.length)
      await ActivityService.record(
        req,
        "object.upload",
        {
          type: "object",
          name:
            result.stored.length === 1
              ? result.stored[0]!.key
              : `${result.stored.length} files`,
          bucketId: param(req, "bucketId"),
        },
        {
          count: result.stored.length,
          size: files.reduce((sum, f) => sum + f.body.length, 0),
        }
      )
    res.status(201).json(createSuccessResponse(result, "Uploaded"))
  }

  static get = async (req: Request, res: Response) => {
    res.json(
      createSuccessResponse(
        await UploadService.get(req.user!.id, param(req, "uploadId"))
      )
    )
  }

  static receive = async (req: Request, res: Response) => {
    if (!Buffer.isBuffer(req.body))
      throw badRequest("Send the piece as application/octet-stream")
    await UploadService.receive(
      req.user!.id,
      param(req, "uploadId"),
      Number(param(req, "number")),
      req.body
    )
    res.json(createSuccessResponse({ received: true }))
  }

  static finish = async (req: Request, res: Response) => {
    const upload = await UploadService.finish(
      req.user!.id,
      param(req, "uploadId")
    )
    await ActivityService.record(
      req,
      "object.upload",
      { type: "object", name: upload.key, bucketId: upload.bucketId },
      { size: upload.size }
    )
    res.json(createSuccessResponse(upload, "Uploaded"))
  }

  static cancel = async (req: Request, res: Response) => {
    await UploadService.cancel(req.user!.id, param(req, "uploadId"))
    res.json(createSuccessResponse({ cancelled: true }))
  }
}
