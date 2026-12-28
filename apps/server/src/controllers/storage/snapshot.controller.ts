import type { Request, Response } from "express"
import { pipeline } from "stream/promises"
import { createSuccessResponse } from "@intellisirn/api-utils"

import { may } from "../../middlewares/auth.middleware"
import { ActivityService } from "../../services/account/activity.service"
import {
  SNAPSHOT_KEEP_MAX,
  SnapshotService,
} from "../../services/storage/snapshots"
import { badRequest, forbidden } from "../../utils/http-error"
import { param } from "../../utils/param"
import { checkBody, checkQuery } from "../../utils/validate"

const DAY = 86_400
/** A folder or a file name: no control characters (the engine refuses U+0001 in a prefix), no leading slash. */
const NAME_OK = /^[^\u0000-\u001f\u007f]*$/
const checkPath = (value: string | undefined, field: string) => {
  if (value === undefined || value === "") return undefined
  if (!NAME_OK.test(value) || value.startsWith("/"))
    throw badRequest("This is not a folder or file name", field)
  return value
}
const baseName = (key: string) => key.split("/").pop() || "file"

/** Restoring into another bucket writes files there: the role and the access key must allow that too. */
const mayWriteFiles = (req: Request) =>
  req.user?.via === "key"
    ? !!req.user.scopes?.includes("object:write")
    : may(req.user, "files.upload")

/** Snapshots of a bucket. Who may read the bucket may look; who may change its settings may do the rest. */
export class SnapshotController {
  static overview = async (req: Request, res: Response) => {
    res.json(
      createSuccessResponse(
        await SnapshotService.overview(req.user!.id, param(req, "bucketId"))
      )
    )
  }

  static create = async (req: Request, res: Response) => {
    const input = await checkBody<{
      name?: string
      prefix?: string
      expiresInDays?: number
    }>(req, {
      name: "optional|string|max:120",
      prefix: "optional|string|max:1024",
      expiresInDays: "optional|number|integer|min:1|max:3650",
    })
    const name = input.name?.trim()
    if (name && !NAME_OK.test(name))
      throw badRequest("Use letters, numbers and spaces", "name")
    const { bucket, snapshot } = await SnapshotService.create(
      req.user!.id,
      param(req, "bucketId"),
      {
        name: name || undefined,
        prefix: checkPath(input.prefix, "prefix"),
        expiresInSecs: input.expiresInDays
          ? input.expiresInDays * DAY
          : undefined,
      }
    )
    await ActivityService.record(
      req,
      "snapshot.create",
      { type: "bucket", id: bucket.id, name: bucket.name, bucketId: bucket.id },
      {
        snapshot: snapshot.id,
        ...(snapshot.name && { label: snapshot.name }),
      }
    )
    res.status(201).json(createSuccessResponse(snapshot, "Snapshot taken"))
  }

  static remove = async (req: Request, res: Response) => {
    const { bucket, snapshot } = await SnapshotService.remove(
      req.user!.id,
      param(req, "bucketId"),
      param(req, "snapshotId")
    )
    await ActivityService.record(
      req,
      "snapshot.delete",
      { type: "bucket", id: bucket.id, name: bucket.name, bucketId: bucket.id },
      {
        snapshot: snapshot.id,
        ...(snapshot.name && { label: snapshot.name }),
      }
    )
    res.json(createSuccessResponse({ id: snapshot.id }, "Snapshot deleted"))
  }

  static files = async (req: Request, res: Response) => {
    const query = await checkQuery<{ prefix?: string; after?: string }>(req, {
      prefix: "optional|string|max:1024",
      after: "optional|string|max:1100",
    })
    res.json(
      createSuccessResponse(
        await SnapshotService.files(
          req.user!.id,
          param(req, "bucketId"),
          param(req, "snapshotId"),
          {
            prefix: checkPath(query.prefix, "prefix"),
            after: query.after || undefined,
          }
        )
      )
    )
  }

  /** A file as the snapshot has it, always as a download: a file from the past is never shown in the page. */
  static content = async (req: Request, res: Response) => {
    const { key } = await checkQuery<{ key: string }>(req, {
      key: "required|string|max:1024",
    })
    checkPath(key, "key")
    const range =
      req.headers.range && /^bytes=\d*-\d*$/.test(req.headers.range)
        ? req.headers.range
        : undefined
    const file = await SnapshotService.read(
      req.user!.id,
      param(req, "bucketId"),
      param(req, "snapshotId"),
      key,
      range
    )
    res.status(file.range ? 206 : 200)
    res.set({
      "Content-Type": "application/octet-stream",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(baseName(key)).replace(/['()*]/g, (c) => "%" + c.charCodeAt(0).toString(16))}`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
      "Accept-Ranges": "bytes",
      ...(file.size !== undefined && { "Content-Length": String(file.size) }),
      ...(file.range && { "Content-Range": file.range }),
      ...(file.etag && { ETag: `"${file.etag}"` }),
    })
    if (!range)
      await ActivityService.record(
        req,
        "object.download",
        { type: "object", name: key, bucketId: param(req, "bucketId") },
        { snapshot: param(req, "snapshotId") }
      )
    try {
      await pipeline(file.body, res)
    } catch (error) {
      // The person closed the page or cancelled the download
      if (
        (error as NodeJS.ErrnoException).code !== "ERR_STREAM_PREMATURE_CLOSE"
      )
        throw error
    }
  }

  static restore = async (req: Request, res: Response) => {
    const input = await checkBody<{
      prefix?: string
      key?: string
      targetBucketId?: string
      deleteExtra?: boolean
    }>(req, {
      prefix: "optional|string|max:1024",
      key: "optional|string|max:1024",
      targetBucketId: "optional|string|max:64",
      deleteExtra: "optional|boolean",
    })
    const key = checkPath(input.key, "key")
    const prefix = checkPath(input.prefix, "prefix")
    if (key && (prefix || input.deleteExtra))
      throw badRequest("Restore one file, or a folder, not both", "key")
    const bucketId = param(req, "bucketId")
    const elsewhere =
      !!input.targetBucketId && input.targetBucketId !== bucketId
    if (elsewhere && !mayWriteFiles(req))
      throw forbidden(
        "You may not add files to the other bucket.",
        "targetBucketId"
      )
    const result = await SnapshotService.restore(
      req.user!.id,
      bucketId,
      param(req, "snapshotId"),
      {
        key,
        prefix,
        targetBucketId: input.targetBucketId,
        deleteExtra: !!input.deleteExtra,
      }
    )
    await ActivityService.record(
      req,
      "snapshot.restore",
      {
        type: "bucket",
        id: result.target.id,
        name: result.target.name,
        bucketId: result.target.id,
      },
      {
        snapshot: result.snapshot.id,
        from: result.bucket.name,
        ...(key ? { key } : { prefix: prefix ?? "" }),
        ...(input.deleteExtra && !key && { deleteExtra: true }),
      }
    )
    if (result.job)
      res.status(202).json(createSuccessResponse(result.job, "Restore started"))
    else res.json(createSuccessResponse(result.file, "File restored"))
  }

  static restores = async (req: Request, res: Response) => {
    res.json(
      createSuccessResponse(
        await SnapshotService.restores(req.user!.id, param(req, "bucketId"))
      )
    )
  }

  static cancelRestore = async (req: Request, res: Response) => {
    const { restore } = await SnapshotService.cancelRestore(
      req.user!.id,
      param(req, "bucketId"),
      param(req, "restoreId")
    )
    res.json(createSuccessResponse(restore, "Restore stopped"))
  }

  static setSchedule = async (req: Request, res: Response) => {
    const input = await checkBody<{
      everySecs: number
      keep: number
      prefix?: string
      expiresInDays?: number | null
    }>(req, {
      // From every 15 minutes to once a year
      everySecs: "required|number|integer|min:900|max:31536000",
      keep: `required|number|integer|min:1|max:${SNAPSHOT_KEEP_MAX}`,
      prefix: "optional|string|max:1024",
      expiresInDays: "optional|nullable|number|integer|min:1|max:3650",
    })
    const { bucket, schedule } = await SnapshotService.setSchedule(
      req.user!.id,
      param(req, "bucketId"),
      {
        everySecs: input.everySecs,
        keep: input.keep,
        prefix: checkPath(input.prefix, "prefix"),
        expiresSecs: input.expiresInDays ? input.expiresInDays * DAY : null,
      }
    )
    await ActivityService.record(
      req,
      "snapshot.schedule",
      { type: "bucket", id: bucket.id, name: bucket.name, bucketId: bucket.id },
      { everySecs: input.everySecs, keep: input.keep }
    )
    res.json(createSuccessResponse(schedule, "Schedule saved"))
  }

  static removeSchedule = async (req: Request, res: Response) => {
    const { bucket } = await SnapshotService.removeSchedule(
      req.user!.id,
      param(req, "bucketId")
    )
    await ActivityService.record(
      req,
      "snapshot.schedule",
      { type: "bucket", id: bucket.id, name: bucket.name, bucketId: bucket.id },
      { off: true }
    )
    res.json(createSuccessResponse(null, "Schedule turned off"))
  }
}
