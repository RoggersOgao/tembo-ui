import type { Request, Response } from "express"
import { createSuccessResponse } from "@intellisirn/api-utils"

import { emptyBucket } from "../../queues/storage/storage-queue"
import { ActivityService } from "../../services/account/activity.service"
import {
  BucketService,
  type SettingsChange,
} from "../../services/storage/bucket.service"
import {
  STORAGE_CLASSES,
  type CorsRule,
  type Notification,
} from "../../services/storage/engine"
import type { Permission } from "../../config/permissions"
import { may } from "../../middlewares/auth.middleware"
import { badRequest, forbidden } from "../../utils/http-error"
import { param } from "../../utils/param"
import { checkBody } from "../../utils/validate"

const LIMITS = {
  maxSizeGb: "optional|number|integer|min:1|max:100000",
  objectLimit: "optional|number|integer|min:1|max:100000000",
}

/** The bucket settings that need more than `buckets.update`. */
const SETTING_NEEDS: Record<string, Permission> = {
  publicRead: "buckets.publish",
  website: "buckets.publish",
  copyTo: "replication.manage",
  defaultEncryption: "encryption.manage",
}

export class BucketController {
  static overview = async (req: Request, res: Response) => {
    res.json(createSuccessResponse(await BucketService.overview(req.user!.id)))
  }

  static list = async (req: Request, res: Response) => {
    res.json(createSuccessResponse(await BucketService.list(req.user!.id)))
  }

  static get = async (req: Request, res: Response) => {
    res.json(
      createSuccessResponse(
        await BucketService.get(req.user!.id, param(req, "bucketId"))
      )
    )
  }

  static create = async (req: Request, res: Response) => {
    const input = await checkBody<{ name: string; maxSizeGb?: number }>(req, {
      name: "required|string|min:3|max:63",
      maxSizeGb: LIMITS.maxSizeGb,
    })
    const bucket = await BucketService.create(req.user!.id, input)
    await ActivityService.record(req, "bucket.create", {
      type: "bucket",
      id: bucket.id,
      name: bucket.name,
    })
    res.status(201).json(createSuccessResponse(bucket, "Bucket created"))
  }

  static update = async (req: Request, res: Response) => {
    const input = await checkBody<{ maxSizeGb?: number; objectLimit?: number }>(
      req,
      LIMITS
    )
    if (input.maxSizeGb === undefined && input.objectLimit === undefined)
      throw badRequest("Nothing to change")
    const bucket = await BucketService.update(
      req.user!.id,
      param(req, "bucketId"),
      input
    )
    await ActivityService.record(
      req,
      "bucket.update",
      { type: "bucket", id: bucket.id, name: bucket.name },
      {
        maxSizeGb: bucket.maxSizeGb,
        objectLimit: bucket.objectLimit,
      }
    )
    res.json(createSuccessResponse(bucket, "Bucket updated"))
  }

  static settings = async (req: Request, res: Response) => {
    res.json(
      createSuccessResponse(
        await BucketService.settings(req.user!.id, param(req, "bucketId"))
      )
    )
  }

  static changeSettings = async (req: Request, res: Response) => {
    const days = "optional|number|integer|min:0|max:36500"
    const flat = await checkBody<{
      versioning?: boolean
      publicRead?: boolean
      deleteFilesAfter?: number
      deleteVersionsAfter?: number
    }>(req, {
      versioning: "optional|boolean",
      publicRead: "optional|boolean",
      deleteFilesAfter: days,
      deleteVersionsAfter: days,
    })
    const input: SettingsChange = {
      ...flat,
      ...readNested(req.body as Record<string, unknown>),
    }
    const changes = Object.fromEntries(
      Object.entries(input).filter(([, v]) => v !== undefined)
    )
    if (!Object.keys(changes).length) throw badRequest("Nothing to change")
    // Each setting needs what the role says about it; the rest are the bucket's rules
    for (const field of Object.keys(changes)) {
      const needs = SETTING_NEEDS[field] ?? "buckets.update"
      if (!may(req.user, needs))
        throw forbidden(
          "Your role does not allow changing this setting.",
          field
        )
    }
    const { name, settings } = await BucketService.changeSettings(
      req.user!.id,
      param(req, "bucketId"),
      input
    )
    await ActivityService.record(
      req,
      "bucket.update",
      { type: "bucket", id: param(req, "bucketId"), name },
      changes as Record<string, never>
    )
    res.json(createSuccessResponse(settings, "Settings saved"))
  }

  /** Starts emptying in the background; progress arrives over the socket. */
  static empty = async (req: Request, res: Response) => {
    const bucket = await BucketService.get(req.user!.id, param(req, "bucketId"))
    await emptyBucket(bucket.id)
    await ActivityService.record(req, "bucket.empty", {
      type: "bucket",
      id: bucket.id,
      name: bucket.name,
    })
    res
      .status(202)
      .json(createSuccessResponse({ started: true }, "Emptying the bucket"))
  }

  static remove = async (req: Request, res: Response) => {
    const bucket = await BucketService.remove(
      req.user!.id,
      param(req, "bucketId")
    )
    await ActivityService.record(req, "bucket.delete", {
      type: "bucket",
      id: bucket.id,
      name: bucket.name,
    })
    res.json(createSuccessResponse({ id: bucket.id }, "Bucket deleted"))
  }
}

const METHODS = ["GET", "PUT", "POST", "DELETE", "HEAD"]
const strings = (value: unknown, field: string, max = 50): string[] => {
  if (value === undefined || value === null) return []
  if (
    !Array.isArray(value) ||
    value.length > max ||
    !value.every((v) => typeof v === "string" && v.length <= 1024)
  )
    throw badRequest(`${field} has to be a list of texts`, field)
  return value.map((v: string) => v.trim()).filter(Boolean)
}
const isUrl = (text: string) => {
  try {
    const url = new URL(text)
    return (
      (url.protocol === "http:" || url.protocol === "https:") &&
      !url.username &&
      !url.password
    )
  } catch {
    return false
  }
}

/** The settings made of more than a value, checked by hand: the rule strings above cannot reach inside lists. */
function readNested(body: Record<string, unknown>): Partial<SettingsChange> {
  const out: Partial<SettingsChange> = {}
  if ("moveAfter" in body) {
    const m = body.moveAfter as {
      days?: unknown
      storageClass?: unknown
    } | null
    if (m === null) out.moveAfter = null
    else if (
      typeof m?.days !== "number" ||
      !Number.isInteger(m.days) ||
      m.days < 1 ||
      m.days > 36500
    )
      throw badRequest("Move after 1 to 36,500 days", "moveAfter")
    else if (!STORAGE_CLASSES.slice(1).includes(m.storageClass as never))
      throw badRequest(
        "Move files to one of the colder storage classes",
        "moveAfter"
      )
    else
      out.moveAfter = { days: m.days, storageClass: m.storageClass as string }
  }
  if ("cors" in body) {
    const rules = body.cors as unknown[] | null
    if (rules !== null && (!Array.isArray(rules) || rules.length > 20))
      throw badRequest("Up to 20 rules", "cors")
    out.cors =
      rules?.map((raw, i): CorsRule => {
        const r = (raw ?? {}) as Record<string, unknown>
        const origins = strings(r.origins, `cors[${i}].origins`)
        const methods = strings(r.methods, `cors[${i}].methods`).map((m) =>
          m.toUpperCase()
        )
        if (!origins.length)
          throw badRequest(
            "Each rule needs at least one origin, such as https://example.com or *",
            "cors"
          )
        if (!methods.length || !methods.every((m) => METHODS.includes(m)))
          throw badRequest(`Methods are ${METHODS.join(", ")}`, "cors")
        const age = r.maxAgeSeconds
        if (
          age !== undefined &&
          age !== null &&
          (typeof age !== "number" ||
            !Number.isInteger(age) ||
            age < 0 ||
            age > 86400 * 7)
        )
          throw badRequest("Remember for 0 to 604,800 seconds", "cors")
        return {
          origins,
          methods,
          headers: strings(r.headers, "cors.headers"),
          exposeHeaders: strings(r.exposeHeaders, "cors.exposeHeaders"),
          maxAgeSeconds: (age as number | null | undefined) ?? null,
        }
      }) ?? null
  }
  if ("website" in body) {
    const w = body.website as { index?: unknown; error?: unknown } | null
    if (w === null) out.website = null
    else if (
      typeof w?.index !== "string" ||
      !w.index.trim() ||
      w.index.includes("/")
    )
      throw badRequest(
        "The page for a folder is a name such as index.html, without a /",
        "website"
      )
    else if (
      w.error !== undefined &&
      w.error !== null &&
      (typeof w.error !== "string" || w.error.length > 1024)
    )
      throw badRequest(
        "The page for a missing page is the name of a file",
        "website"
      )
    else
      out.website = {
        index: w.index.trim(),
        error: (w.error as string | null | undefined)?.trim() || null,
      }
  }
  if ("notifications" in body) {
    const list = body.notifications as unknown[]
    if (!Array.isArray(list) || list.length > 10)
      throw badRequest("Up to 10 web addresses", "notifications")
    out.notifications = list.map((raw): Notification => {
      const n = (raw ?? {}) as Record<string, unknown>
      if (typeof n.url !== "string" || !isUrl(n.url))
        throw badRequest(
          "Each address has to start with http:// or https://, without a user or password",
          "notifications"
        )
      const events = strings(n.events, "notifications.events", 20)
      if (
        !events.length ||
        !events.every((e) => /^s3:[A-Za-z]+(:[A-Za-z*]+)?$/.test(e))
      )
        throw badRequest("Choose what to be told about", "notifications")
      const text = (v: unknown) =>
        typeof v === "string" ? v.slice(0, 1024) : ""
      return {
        url: n.url,
        events,
        prefix: text(n.prefix),
        suffix: text(n.suffix),
      }
    })
  }
  if ("defaultEncryption" in body) {
    const e = body.defaultEncryption as { kind?: unknown; keyId?: unknown }
    if (e?.kind === "none" || e?.kind === "server")
      out.defaultEncryption = { kind: e.kind }
    else if (e?.kind === "kms" && typeof e.keyId === "string" && e.keyId.trim())
      out.defaultEncryption = { kind: "kms", keyId: e.keyId.trim() }
    else
      throw badRequest(
        "Encryption is none, server, or kms with a key",
        "defaultEncryption"
      )
  }
  if ("copyTo" in body) {
    const c = body.copyTo
    if (
      c !== null &&
      (typeof c !== "string" ||
        !/^([A-Za-z0-9_-]{1,63}:)?[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(c))
    )
      throw badRequest("A bucket name, or server:bucket", "copyTo")
    out.copyTo = c as string | null
  }
  return out
}
