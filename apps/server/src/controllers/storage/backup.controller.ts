import type { Request, Response } from "express"
import { createSuccessResponse } from "@intellisirn/api-utils"

import { ActivityService } from "../../services/account/activity.service"
import { BackupService } from "../../services/storage/backup.service"
import { badRequest } from "../../utils/http-error"
import { param } from "../../utils/param"
import { checkBody, checkQuery } from "../../utils/validate"

/** Backups of buckets: making them, on a schedule or by hand, and putting files back from them. */
export class BackupController {
  static list = async (req: Request, res: Response) => {
    const { bucketId } = await checkQuery<{ bucketId?: string }>(req, {
      bucketId: "optional|string|max:64",
    })
    res.json(
      createSuccessResponse(await BackupService.list(req.user!.id, bucketId))
    )
  }

  static get = async (req: Request, res: Response) => {
    res.json(
      createSuccessResponse(
        await BackupService.get(req.user!.id, param(req, "backupId"))
      )
    )
  }

  static files = async (req: Request, res: Response) => {
    const { after } = await checkQuery<{ after?: string }>(req, {
      after: "optional|string|max:1024",
    })
    res.json(
      createSuccessResponse(
        await BackupService.files(req.user!.id, param(req, "backupId"), after)
      )
    )
  }

  static create = async (req: Request, res: Response) => {
    const { bucketId, label } = await checkBody<{
      bucketId: string
      label?: string
    }>(req, {
      bucketId: "required|string|max:64",
      label: "optional|string|max:120",
    })
    const backup = await BackupService.start(
      req.user!.id,
      bucketId,
      label ?? ""
    )
    await ActivityService.record(
      req,
      "backup.create",
      { type: "bucket", id: bucketId, name: backup.bucketName, bucketId },
      { backup: backup.label }
    )
    res.status(202).json(createSuccessResponse(backup))
  }

  static restore = async (req: Request, res: Response) => {
    const input = await checkBody<{
      mode: "missing" | "all"
      bucketId?: string
    }>(req, {
      mode: "required|string|in:missing,all",
      bucketId: "optional|string|max:64",
    })
    // Only some of the files, when chosen
    const keys: unknown = req.body?.keys
    if (
      keys !== undefined &&
      (!Array.isArray(keys) ||
        keys.length > 10_000 ||
        keys.some((k) => typeof k !== "string" || !k || k.length > 1024))
    ) {
      throw badRequest('"keys" is not a list of file names', "keys")
    }
    const result = await BackupService.restore(
      req.user!.id,
      param(req, "backupId"),
      { ...input, keys: keys as string[] | undefined }
    )
    await ActivityService.record(
      req,
      "backup.restore",
      {
        type: "bucket",
        id: result.bucketId,
        name: result.bucketName,
        bucketId: result.bucketId,
      },
      { restored: result.restored }
    )
    res.json(createSuccessResponse(result))
  }

  static remove = async (req: Request, res: Response) => {
    const backup = await BackupService.get(req.user!.id, param(req, "backupId"))
    await BackupService.remove(req.user!.id, backup.id)
    await ActivityService.record(
      req,
      "backup.delete",
      {
        type: "bucket",
        id: backup.bucketId,
        name: backup.bucketName,
        bucketId: backup.bucketId,
      },
      { backup: backup.label }
    )
    res.json(createSuccessResponse({ deleted: true }))
  }

  static schedule = async (req: Request, res: Response) => {
    res.json(
      createSuccessResponse(
        await BackupService.schedule(req.user!.id, param(req, "bucketId"))
      )
    )
  }

  static setSchedule = async (req: Request, res: Response) => {
    const input = await checkBody<{ everyHours: number; keep: number }>(req, {
      everyHours: "required|number|integer|min:0|max:720",
      keep: "required|number|integer|min:1|max:100",
    })
    res.json(
      createSuccessResponse(
        await BackupService.setSchedule(
          req.user!.id,
          param(req, "bucketId"),
          input
        )
      )
    )
  }
}
