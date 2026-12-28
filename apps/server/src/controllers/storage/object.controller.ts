import type { Request, Response } from "express"
import { Readable } from "stream"
import { pipeline } from "stream/promises"
import { createSuccessResponse } from "@intellisirn/api-utils"

import { ActivityService } from "../../services/account/activity.service"
import { STORAGE_CLASSES } from "../../services/storage/engine"
import { ObjectService } from "../../services/storage/object.service"
import { badRequest, notFound } from "../../utils/http-error"
import { param } from "../../utils/param"
import { checkBody, checkQuery } from "../../utils/validate"

/**
 * What may be shown in the page instead of downloaded. A file is whatever somebody uploaded: HTML or SVG opened from
 * the dashboard's own address could run script as the person looking at it, so those only ever download.
 */
const PREVIEW =
  /^(image\/(png|jpe?g|gif|webp|avif|bmp|x-icon)|video\/(mp4|webm|ogg)|audio\/[\w.+-]+|application\/pdf)$/i
const TEXT =
  /^(text\/(?!html)[\w.+-]+|application\/(json|xml|yaml|x-yaml|toml|javascript))$/i

const strings = (value: unknown, name: string): string[] => {
  if (value === undefined) return []
  if (
    !Array.isArray(value) ||
    value.length > 5000 ||
    value.some((v) => typeof v !== "string" || !v)
  )
    throw badRequest(`"${name}" is not a list of names`, name)
  return value
}
const baseName = (key: string) => key.split("/").pop() || "file"

export class ObjectController {
  static list = async (req: Request, res: Response) => {
    const query = await checkQuery<{ prefix?: string; after?: string }>(req, {
      prefix: "optional|string|max:1024",
      after: "optional|string|max:1100",
    })
    res.json(
      createSuccessResponse(
        await ObjectService.list(req.user!.id, param(req, "bucketId"), query)
      )
    )
  }

  static sizes = async (req: Request, res: Response) => {
    const query = await checkQuery<{ prefix?: string; after?: string }>(req, {
      prefix: "optional|string|max:1024",
      after: "optional|string|max:1100",
    })
    res.json(
      createSuccessResponse(
        await ObjectService.sizes(req.user!.id, param(req, "bucketId"), query)
      )
    )
  }

  static details = async (req: Request, res: Response) => {
    const { key } = await checkQuery<{ key: string }>(req, {
      key: "required|string|max:1024",
    })
    res.json(
      createSuccessResponse(
        await ObjectService.details(req.user!.id, param(req, "bucketId"), key)
      )
    )
  }

  static zoom = async (req: Request, res: Response) => {
    const { key } = await checkQuery<{ key: string }>(req, {
      key: "required|string|max:1024",
    })
    res.json(
      createSuccessResponse(
        await ObjectService.zoom(req.user!.id, param(req, "bucketId"), key)
      )
    )
  }

  static media = async (req: Request, res: Response) => {
    const { key, v } = await checkQuery<{ key: string; v?: string }>(req, {
      key: "required|string|max:1024",
      v: "string|max:200",
    })
    const media = await ObjectService.media(
      req.user!.id,
      param(req, "bucketId"),
      key
    )
    // Asked by version (`v`, the file's ETag): what it is never changes, so the browser keeps it
    if (v && media)
      res.setHeader("Cache-Control", "private, max-age=31536000, immutable")
    res.json(createSuccessResponse(media))
  }

  static stream = async (req: Request, res: Response) => {
    const { key } = await checkQuery<{ key: string }>(req, {
      key: "required|string|max:1024",
    })
    res.json(
      createSuccessResponse(
        await ObjectService.stream(req.user!.id, param(req, "bucketId"), key)
      )
    )
  }

  static versions = async (req: Request, res: Response) => {
    const { key } = await checkQuery<{ key: string }>(req, {
      key: "required|string|max:1024",
    })
    res.json(
      createSuccessResponse(
        await ObjectService.versions(req.user!.id, param(req, "bucketId"), key)
      )
    )
  }

  static deleted = async (req: Request, res: Response) => {
    const { after } = await checkQuery<{ after?: string }>(req, {
      after: "optional|string|max:1100",
    })
    res.json(
      createSuccessResponse(
        await ObjectService.deleted(req.user!.id, param(req, "bucketId"), after)
      )
    )
  }

  static restore = async (req: Request, res: Response) => {
    const { key, versionId } = await checkBody<{
      key: string
      versionId: string
    }>(req, {
      key: "required|string|max:1024",
      versionId: "required|string|max:100",
    })
    await ObjectService.restore(
      req.user!.id,
      param(req, "bucketId"),
      key,
      versionId
    )
    await ActivityService.record(req, "object.restore", {
      type: "object",
      name: key,
      bucketId: param(req, "bucketId"),
    })
    res.json(createSuccessResponse({ key }, "Restored"))
  }

  static storageClass = async (req: Request, res: Response) => {
    const { key, storageClass } = await checkBody<{
      key: string
      storageClass: string
    }>(req, {
      key: "required|string|max:1024",
      storageClass: `required|string|in:${STORAGE_CLASSES.join(",")}`,
    })
    await ObjectService.setStorageClass(
      req.user!.id,
      param(req, "bucketId"),
      key,
      storageClass
    )
    await ActivityService.record(
      req,
      "object.storage-class",
      { type: "object", name: key, bucketId: param(req, "bucketId") },
      { storageClass }
    )
    res.json(createSuccessResponse({ key, storageClass }, "Moved"))
  }

  static unarchive = async (req: Request, res: Response) => {
    const { key, days } = await checkBody<{ key: string; days: number }>(req, {
      key: "required|string|max:1024",
      days: "required|number|integer|min:1|max:30000",
    })
    const fresh = await ObjectService.unarchive(
      req.user!.id,
      param(req, "bucketId"),
      key,
      days
    )
    await ActivityService.record(
      req,
      "object.unarchive",
      { type: "object", name: key, bucketId: param(req, "bucketId") },
      { days }
    )
    res.json(
      createSuccessResponse(
        { key, fresh },
        fresh ? "Unarchived" : "Readable for longer"
      )
    )
  }

  static rename = async (req: Request, res: Response) => {
    const { key, to } = await checkBody<{ key: string; to: string }>(req, {
      key: "required|string|max:1024",
      to: "required|string|min:1|max:1024",
    })
    if (to === key) throw badRequest("That is its name already", "to")
    if (to.endsWith("/"))
      throw badRequest("A file name cannot end with /", "to")
    await ObjectService.rename(req.user!.id, param(req, "bucketId"), key, to)
    await ActivityService.record(
      req,
      "object.rename",
      { type: "object", name: to, bucketId: param(req, "bucketId") },
      { from: key }
    )
    res.json(createSuccessResponse({ key: to }, "Renamed"))
  }

  static purge = async (req: Request, res: Response) => {
    const { key, versionId } = await checkBody<{
      key: string
      versionId?: string
    }>(req, {
      key: "required|string|max:1024",
      versionId: "optional|string|max:100",
    })
    const done = await ObjectService.purge(
      req.user!.id,
      param(req, "bucketId"),
      key,
      versionId
    )
    await ActivityService.record(
      req,
      "object.purge",
      { type: "object", name: key, bucketId: param(req, "bucketId") },
      done
    )
    res.json(createSuccessResponse(done, "Deleted for good"))
  }

  static emptyDeleted = async (req: Request, res: Response) => {
    const done = await ObjectService.emptyDeleted(
      req.user!.id,
      param(req, "bucketId")
    )
    await ActivityService.record(
      req,
      "object.purge",
      {
        type: "object",
        name: "every deleted file",
        bucketId: param(req, "bucketId"),
      },
      done
    )
    res.json(createSuccessResponse(done, "Recently deleted emptied"))
  }

  static content = async (req: Request, res: Response) => {
    const { key, preview, versionId } = await checkQuery<{
      key: string
      preview?: boolean
      versionId?: string
    }>(req, {
      key: "required|string|max:1024",
      preview: "optional|boolean",
      versionId: "optional|string|max:100",
    })
    const range =
      req.headers.range && /^bytes=\d*-\d*$/.test(req.headers.range)
        ? req.headers.range
        : undefined
    const file = await ObjectService.read(
      req.user!.id,
      param(req, "bucketId"),
      key,
      range,
      versionId
    )

    const type = file.contentType.split(";")[0]!.trim()
    const inline = !!preview && (PREVIEW.test(type) || TEXT.test(type))
    res.status(file.range ? 206 : 200)
    res.set({
      "Content-Type": inline
        ? TEXT.test(type)
          ? "text/plain; charset=utf-8"
          : type
        : "application/octet-stream",
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(baseName(key)).replace(/['()*]/g, (c) => "%" + c.charCodeAt(0).toString(16))}`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
      "Accept-Ranges": "bytes",
      ...(file.size !== undefined && { "Content-Length": String(file.size) }),
      ...(file.range && { "Content-Range": file.range }),
      ...(file.etag && { ETag: `"${file.etag}"` }),
    })
    if (!inline && !range) {
      await ActivityService.record(req, "object.download", {
        type: "object",
        name: key,
        bucketId: param(req, "bucketId"),
      })
    }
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

  /**
   * An office document (Word, Excel, PowerPoint…) as a PDF, to read in the page. The first time takes a few seconds
   * while LibreOffice converts it; after that it is kept. The address holds the file's ETag, so a browser may keep it.
   */
  static document = async (req: Request, res: Response) => {
    const { key } = await checkQuery<{ key: string }>(req, {
      key: "required|string|max:1024",
      v: "optional|string|max:200",
    })
    const path = await ObjectService.documentPdf(
      req.user!.id,
      param(req, "bucketId"),
      key
    )
    if (!path) throw notFound("Document preview")
    res.set({
      "Content-Type": "application/pdf",
      "Content-Disposition": "inline",
      "Cache-Control": "private, max-age=604800, immutable",
      "X-Content-Type-Options": "nosniff",
    })
    res.sendFile(path)
  }

  /** A small WebP picture of a file. The address holds the file's ETag, so a browser may keep it. */
  static thumbnail = async (req: Request, res: Response) => {
    const { key, w } = await checkQuery<{ key: string; w?: number }>(req, {
      key: "required|string|max:1024",
      w: "optional|number|integer|min:16|max:1024",
      v: "optional|string|max:200",
    })
    const made = await ObjectService.thumbnail(
      req.user!.id,
      param(req, "bucketId"),
      key,
      w ?? 320,
      req.headers.accept
    )
    if (!made) throw notFound("Preview")
    // The address carries the file's ETag (`v`), so a new version is a new address and this one may be kept
    res.set({
      "Cache-Control": "private, max-age=604800, immutable",
      "X-Content-Type-Options": "nosniff",
      Vary: "Accept",
    })
    if ("path" in made) {
      res.type("image/webp")
      res.sendFile(made.path)
      return
    }
    res.type(made.contentType)
    await pipeline(
      Readable.fromWeb(made.body as import("stream/web").ReadableStream),
      res
    )
  }

  /** The newest files of the bucket, or of a folder in it, that have a picture, for its folder; and what it holds. */
  static previews = async (req: Request, res: Response) => {
    const { prefix } = await checkQuery<{ prefix?: string }>(req, {
      prefix: "optional|string|max:1024",
    })
    res.json(
      createSuccessResponse(
        await ObjectService.previews(
          req.user!.id,
          param(req, "bucketId"),
          prefix ?? ""
        )
      )
    )
  }

  static link = async (req: Request, res: Response) => {
    const { key, expiresIn } = await checkBody<{
      key: string
      expiresIn: number
    }>(req, {
      key: "required|string|max:1024",
      expiresIn: "required|number|integer|min:60|max:604800", // a signature is good for a week at most
    })
    const link = await ObjectService.link(
      req.user!.id,
      param(req, "bucketId"),
      key,
      expiresIn
    )
    await ActivityService.record(
      req,
      "object.share",
      { type: "object", name: key, bucketId: param(req, "bucketId") },
      { expiresAt: link.expiresAt }
    )
    res.json(createSuccessResponse(link))
  }

  static createFolder = async (req: Request, res: Response) => {
    const { path } = await checkBody<{ path: string }>(req, {
      path: "required|string|max:1023",
    })
    const folder = await ObjectService.createFolder(
      req.user!.id,
      param(req, "bucketId"),
      path
    )
    await ActivityService.record(req, "folder.create", {
      type: "object",
      name: folder.key,
      bucketId: param(req, "bucketId"),
    })
    res.status(201).json(createSuccessResponse(folder, "Folder created"))
  }

  static remove = async (req: Request, res: Response) => {
    const keys = strings(req.body?.keys, "keys")
    const folders = strings(req.body?.folders, "folders")
    if (!keys.length && !folders.length)
      throw badRequest("Choose what to delete")
    const { deleted, refused } = await ObjectService.remove(
      req.user!.id,
      param(req, "bucketId"),
      { keys, folders }
    )
    const chosen = [...folders, ...keys]
    await ActivityService.record(
      req,
      "object.delete",
      {
        type: "object",
        name: chosen.length === 1 ? chosen[0]! : `${chosen.length} items`,
        bucketId: param(req, "bucketId"),
      },
      { deleted }
    )
    res.json(createSuccessResponse({ deleted, refused }, "Deleted"))
  }

  static move = async (req: Request, res: Response) => {
    const keys = strings(req.body?.keys, "keys")
    const folders = strings(req.body?.folders, "folders")
    // "" is the top of the bucket, so it cannot be "required"
    const to: unknown = req.body?.to
    if (typeof to !== "string" || Buffer.byteLength(to) > 1024)
      throw badRequest("Say which folder to move to", "to")
    if (!keys.length && !folders.length) throw badRequest("Choose what to move")
    const { moved } = await ObjectService.move(
      req.user!.id,
      param(req, "bucketId"),
      { keys, folders, to }
    )
    const chosen = [...folders, ...keys]
    await ActivityService.record(
      req,
      "object.move",
      {
        type: "object",
        name: chosen.length === 1 ? chosen[0]! : `${chosen.length} items`,
        bucketId: param(req, "bucketId"),
      },
      { to: to || "/", moved }
    )
    res.json(createSuccessResponse({ moved }, "Moved"))
  }

  static renameFolder = async (req: Request, res: Response) => {
    const { folder, name } = await checkBody<{ folder: string; name: string }>(
      req,
      {
        folder: "required|string|max:1024",
        name: "required|string|min:1|max:200",
      }
    )
    if (name.includes("/"))
      throw badRequest("A folder name cannot have a slash in it", "name")
    const renamed = await ObjectService.renameFolder(
      req.user!.id,
      param(req, "bucketId"),
      folder,
      name.trim()
    )
    await ActivityService.record(
      req,
      "folder.rename",
      {
        type: "object",
        name: renamed.folder,
        bucketId: param(req, "bucketId"),
      },
      { from: folder, moved: renamed.moved }
    )
    res.json(
      createSuccessResponse(
        { folder: renamed.folder, moved: renamed.moved },
        "Renamed"
      )
    )
  }
}
