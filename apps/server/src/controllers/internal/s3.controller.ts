// controllers/internal/s3.controller.ts
//
// Answers for the storage engine, in the plain JSON it reads (no envelope): whose a key is, whose a bucket is, how much
// still fits, and what changed. Buckets made with an S3 client are made here, so they are the same buckets as everywhere.

import type { Request, Response } from "express"
import { ErrorCode } from "@intellisirn/api-utils"

import { AccessKeyService } from "../../services/account/access-key.service"
import { ActivityService } from "../../services/account/activity.service"
import { BucketService } from "../../services/storage/bucket.service"
import { HttpError } from "../../utils/http-error"
import { checkBody } from "../../utils/validate"

const ID = "required|string|max:100"

/** Runs a change to a bucket, and gives what is wrong with it the name S3 clients know. */
async function answer(
  res: Response,
  invalid: string,
  work: () => Promise<void>
): Promise<void> {
  try {
    await work()
    res.status(204).end()
  } catch (error) {
    if (!(error instanceof HttpError)) throw error
    if (error.code === ErrorCode.CONFLICT)
      return void res
        .status(409)
        .json({ code: invalid, message: error.message })
    if (error.code === ErrorCode.SERVICE_UNAVAILABLE)
      return void res
        .status(503)
        .json({ code: "ServiceUnavailable", message: error.message })
    if (error.code === ErrorCode.NOT_FOUND)
      return void res.status(404).json({
        code: "NoSuchBucket",
        message: "The specified bucket does not exist.",
      })
    res.status(400).json({
      code: error.field === "name" ? "InvalidBucketName" : "TooManyBuckets",
      message: error.message,
    })
  }
}

export class S3Controller {
  static key = async (req: Request, res: Response) => {
    const { accessKeyId, date, region } = await checkBody<{
      accessKeyId: string
      date: string
      region: string
    }>(req, {
      accessKeyId: ID,
      date: "required|string|max:8",
      region: ID,
    })
    const key = await AccessKeyService.signingKey(accessKeyId, date, region)
    if (!key) return void res.status(404).end()
    res.set("Cache-Control", "no-store").json(key)
  }

  static access = async (req: Request, res: Response) => {
    const { userId, bucket: name } = await checkBody<{
      userId: string
      bucket: string
    }>(req, { userId: ID, bucket: "required|string|max:1100" })
    const bucket = await BucketService.byName(name)
    if (!bucket) return void res.json({ access: "missing" })
    // Someone else's: the engine still needs what is left of it when the bucket's policy lets this person write
    if (bucket.userId !== userId)
      return void res.json({
        access: "denied",
        ownerId: bucket.userId,
        ...BucketService.room(bucket),
      })
    res.json({ access: "owner", ...BucketService.room(bucket) })
  }

  static listBuckets = async (req: Request, res: Response) => {
    const { userId } = await checkBody<{ userId: string }>(req, { userId: ID })
    res.json(
      (await BucketService.list(userId)).map(({ name, createdAt }) => ({
        name,
        createdAt,
      }))
    )
  }

  static createBucket = async (req: Request, res: Response) => {
    const { userId, name } = await checkBody<{ userId: string; name: string }>(
      req,
      { userId: ID, name: "required|string|max:1100" }
    )
    const taken = await BucketService.byName(name)
    await answer(
      res,
      taken?.userId === userId
        ? "BucketAlreadyOwnedByYou"
        : "BucketAlreadyExists",
      async () => {
        const bucket = await BucketService.create(userId, { name })
        await ActivityService.recordS3(userId, "bucket.create", {
          type: "bucket",
          id: bucket.id,
          name,
        })
      }
    )
  }

  static deleteBucket = async (req: Request, res: Response) => {
    const { userId, name } = await checkBody<{ userId: string; name: string }>(
      req,
      { userId: ID, name: "required|string|max:1100" }
    )
    const bucket = await BucketService.byName(name)
    if (bucket && bucket.userId !== userId)
      return void res.status(403).json({
        code: "AccessDenied",
        message: "This bucket belongs to another account.",
      })
    await answer(res, "BucketNotEmpty", async () => {
      await BucketService.remove(userId, bucket?.id ?? "")
      await ActivityService.recordS3(userId, "bucket.delete", {
        type: "bucket",
        id: bucket!.id,
        name,
      })
    })
  }

  static changed = async (req: Request, res: Response) => {
    const change = await checkBody<{
      userId?: string
      bucket: string
      bytes: number
      objects: number
      action: string
      key?: string
      size?: number
    }>(req, {
      userId: ID.replace("required", "optional"),
      bucket: "required|string|max:1100",
      bytes: "required|number|integer",
      objects: "required|number|integer",
      action: "required|string|in:upload,delete,rename,transaction,background",
      key: "optional|string|max:1100",
      size: "optional|number|integer",
    })
    const bucket = await BucketService.byName(change.bucket)
    if (!bucket) return void res.status(204).end() // deleted since
    await BucketService.filesMoved(bucket, change.bytes, change.objects)
    // A rule or a copy from another bucket: nobody did it just now
    if (!change.userId || change.action === "background")
      return void res.status(204).end()
    await ActivityService.recordS3(
      change.userId,
      change.action === "upload"
        ? "object.upload"
        : change.action === "rename"
          ? "object.rename"
          : change.action === "transaction"
            ? "object.transaction"
            : "object.delete",
      {
        type: "object",
        id: bucket.id,
        name: change.key ?? `several files in ${bucket.name}`,
      },
      change.size === undefined ? {} : { size: change.size }
    )
    res.status(204).end()
  }
}
