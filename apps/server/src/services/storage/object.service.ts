// services/storage/object.service.ts
//
// The files in a bucket, read straight from the engine. A "folder" is only the part of a key before a slash; an empty
// one is kept by an empty object whose key ends in a slash, as on S3.

import { ErrorCode } from "@intellisirn/api-utils"
import {
  badRequest,
  conflict,
  HttpError,
  notFound,
} from "../../utils/http-error"
import { BucketService } from "./bucket.service"
import { engine, type ObjectVersion, type VersionMarker } from "./engine"
import { documentPdf, thumbnail, thumbnailKind } from "./thumbnails"

const PAGE = 1000
/** Versions of one file shown at most. */
const MAX_VERSIONS = 5000
/** Deleting folders reads them first. Past this, emptying the bucket (a background job) is the tool. */
const MAX_DELETE = 20_000
/** A move is one transaction of a copy and a delete per file, and a transaction takes up to 1,000 changes. */
const MAX_MOVE = 500

const lastName = (key: string) => key.replace(/\/$/, "").split("/").pop()!
const parentOf = (key: string) =>
  key.replace(/\/$/, "").split("/").slice(0, -1).join("/").replace(/.+/, "$&/")

/** Version ids begin with the time they were made, which settles two versions of the same second. */
const newestFirst = (a: ObjectVersion, b: ObjectVersion) =>
  (b.modifiedAt ?? "").localeCompare(a.modifiedAt ?? "") ||
  b.versionId.localeCompare(a.versionId)

export class ObjectService {
  /** A key the engine and a browser can both hold: no empty, "." or ".." parts, which addresses cannot carry. */
  static checkKey(key: string): string {
    if (!key || Buffer.byteLength(key) > 1024)
      throw badRequest(
        "File names can be up to 1,024 bytes long, folders included",
        "key"
      )
    const parts = key.replace(/\/$/, "").split("/")
    // eslint-disable-next-line no-control-regex
    if (
      parts.some((p) => !p || p === "." || p === "..") ||
      /[\u0000-\u001f\u007f]/.test(key)
    ) {
      throw badRequest(`"${key}" cannot be used as a file name`, "key")
    }
    return key
  }

  static async list(
    userId: string,
    bucketId: string,
    query: { prefix?: string; after?: string }
  ) {
    const bucket = await BucketService.own(userId, bucketId)
    return BucketService.inEngine(bucket, () =>
      engine.list(bucket.name, { ...query, delimiter: true, limit: PAGE })
    )
  }

  /**
   * Every file below a folder, however deep, with its size: a page of up to 10,000 at a time. For an upload to leave out
   * what is already there.
   */
  static async sizes(
    userId: string,
    bucketId: string,
    query: { prefix?: string; after?: string }
  ) {
    const bucket = await BucketService.own(userId, bucketId)
    const page = await BucketService.inEngine(bucket, () =>
      engine.list(bucket.name, { ...query, delimiter: false, limit: 10_000 })
    )
    return {
      files: page.objects.map((o) => [o.key, o.size] as const),
      next: page.next,
    }
  }

  /** A video's adaptive stream: how it is going, and once ready where to play it. */
  static async zoom(userId: string, bucketId: string, key: string) {
    const bucket = await BucketService.own(userId, bucketId)
    return engine.zoom(bucket.name, key)
  }

  static async media(userId: string, bucketId: string, key: string) {
    const bucket = await BucketService.own(userId, bucketId)
    return engine.media(bucket.name, key)
  }

  static async stream(userId: string, bucketId: string, key: string) {
    const bucket = await BucketService.own(userId, bucketId)
    return engine.stream(bucket.name, key)
  }

  static async details(userId: string, bucketId: string, key: string) {
    const bucket = await BucketService.own(userId, bucketId)
    const [head, tags, publicUrl, health] = await Promise.all([
      engine.head(bucket.name, key),
      engine.tags(bucket.name, key),
      engine.publicUrl(bucket.name, key),
      engine.health(bucket.name),
    ])
    // Only a damage found after the file was last written still applies to it
    const damage = health?.damaged.find(
      (d) =>
        d.key === key &&
        !d.versionId &&
        (!head.lastModified || d.foundAt >= head.lastModified)
    )
    return {
      ...head,
      tags,
      publicUrl,
      damaged: damage
        ? { foundAt: damage.foundAt, reason: damage.reason }
        : null,
    }
  }

  static async setStorageClass(
    userId: string,
    bucketId: string,
    key: string,
    storageClass: string
  ) {
    const bucket = await BucketService.own(userId, bucketId)
    await engine.setStorageClass(bucket.name, key, storageClass)
    await BucketService.filesChanged(userId, bucketId)
  }

  /** Makes an archived file readable for some days. True when it was not readable before. */
  static async unarchive(
    userId: string,
    bucketId: string,
    key: string,
    days: number
  ) {
    const bucket = await BucketService.own(userId, bucketId)
    const fresh = await engine.unarchive(bucket.name, key, days)
    await BucketService.filesChanged(userId, bucketId)
    return fresh
  }

  static async rename(
    userId: string,
    bucketId: string,
    key: string,
    to: string
  ) {
    const bucket = await BucketService.own(userId, bucketId)
    await engine.rename(bucket.name, key, to)
    await BucketService.filesChanged(userId, bucketId)
  }

  /** Every version of one file that is kept, newest first. */
  static async versions(userId: string, bucketId: string, key: string) {
    const bucket = await BucketService.own(userId, bucketId)
    const found: ObjectVersion[] = []
    let after: VersionMarker | undefined
    do {
      const page = await engine.versions(bucket.name, { prefix: key, after })
      found.push(...page.versions.filter((v) => v.key === key))
      // Names that only begin with this one come after it
      after = page.versions.some((v) => v.key !== key)
        ? undefined
        : (page.next ?? undefined)
    } while (after && found.length < MAX_VERSIONS)
    return found.sort(
      (a, b) => Number(b.latest) - Number(a.latest) || newestFirst(a, b)
    )
  }

  /** Files that were deleted while the bucket kept versions, and can still be brought back. */
  static async deleted(userId: string, bucketId: string, after?: string) {
    const bucket = await BucketService.own(userId, bucketId)
    const files: {
      key: string
      deletedAt: string | null
      versionId: string
      size: number
    }[] = []
    let marker: VersionMarker | null = after ? { key: after } : null
    let open: { key: string; deletedAt: string | null } | null = null
    let pages = 0
    do {
      const page: Awaited<ReturnType<typeof engine.versions>> =
        await engine.versions(bucket.name, { after: marker ?? undefined })
      // The engine sends versions and markers apart; a file's own come back together, newest first
      const rows = page.versions.sort(
        (a, b) =>
          Buffer.compare(Buffer.from(a.key), Buffer.from(b.key)) ||
          Number(b.latest) - Number(a.latest) ||
          newestFirst(a, b)
      )
      for (const v of rows) {
        if (v.latest)
          open = v.deleted ? { key: v.key, deletedAt: v.modifiedAt } : null
        else if (open?.key === v.key && !v.deleted) {
          files.push({ ...open, versionId: v.versionId, size: v.size })
          open = null
        }
      }
      marker = page.next
    } while (marker && files.length < PAGE && ++pages < 50)
    // A page starts after a whole file, never in the middle of its versions
    return {
      files,
      next: marker
        ? files.at(-1)?.key === marker.key
          ? marker.key
          : (files.at(-1)?.key ?? marker.key)
        : null,
    }
  }

  static async restore(
    userId: string,
    bucketId: string,
    key: string,
    versionId: string
  ) {
    const bucket = await BucketService.own(userId, bucketId)
    const size = (await this.versions(userId, bucketId, key)).find(
      (v) => v.versionId === versionId && !v.deleted
    )?.size
    if (size === undefined) throw notFound("Version")
    BucketService.assertRoom(bucket, size)
    await engine.restoreVersion(bucket.name, key, versionId)
    await BucketService.filesChanged(userId, bucketId)
  }

  /** Deletes versions for good: one of a file, or all of it. */
  static async purge(
    userId: string,
    bucketId: string,
    key: string,
    versionId?: string
  ) {
    const bucket = await BucketService.own(userId, bucketId)
    const chosen = (await this.versions(userId, bucketId, key)).filter(
      (v) => !versionId || v.versionId === versionId
    )
    if (!chosen.length) throw notFound("Version")
    const [refused] = await engine.remove(
      bucket.name,
      chosen.map(({ key, versionId }) => ({ key, versionId }))
    )
    await BucketService.filesChanged(userId, bucketId)
    if (refused)
      throw conflict(`Not everything could be deleted: ${refused.message}`)
    return { deleted: chosen.length }
  }

  /**
   * Empties the bucket's recently deleted: every file whose newest version is a deletion loses all its versions, for
   * good. Files that are there now are not touched, nor their older versions.
   */
  static async emptyDeleted(userId: string, bucketId: string) {
    const bucket = await BucketService.own(userId, bucketId)
    const doomed: { key: string; versionId: string }[] = []
    let files = 0
    let marker: VersionMarker | null = null
    // A file's versions come together, newest first, though they may run on into the next page
    let current = null as { key: string; deleted: boolean } | null
    do {
      const page: Awaited<ReturnType<typeof engine.versions>> =
        await engine.versions(bucket.name, { after: marker ?? undefined })
      const rows = page.versions.sort(
        (a, b) =>
          Buffer.compare(Buffer.from(a.key), Buffer.from(b.key)) ||
          Number(b.latest) - Number(a.latest) ||
          newestFirst(a, b)
      )
      for (const v of rows) {
        if (v.key !== current?.key) {
          current = { key: v.key, deleted: v.latest && v.deleted }
          if (current.deleted) files++
        }
        if (current.deleted) doomed.push({ key: v.key, versionId: v.versionId })
      }
      marker = page.next
    } while (marker)
    const refused = doomed.length
      ? await engine.remove(bucket.name, doomed)
      : []
    if (doomed.length) await BucketService.filesChanged(userId, bucketId)
    if (refused.length)
      throw conflict(
        `${refused.length} of ${doomed.length} versions could not be deleted: ${refused[0]!.message}`
      )
    return { files, versions: doomed.length }
  }

  static async read(
    userId: string,
    bucketId: string,
    key: string,
    range?: string,
    versionId?: string
  ) {
    const bucket = await BucketService.own(userId, bucketId)
    return engine.read(bucket.name, key, range, versionId)
  }

  /** The path of an office document made into a PDF, to read in the page; null when it cannot be. */
  static async documentPdf(
    userId: string,
    bucketId: string,
    key: string
  ): Promise<string | null> {
    const bucket = await BucketService.own(userId, bucketId)
    const file = await engine.head(bucket.name, key)
    if (
      file.size === 0 ||
      (file.storageClass !== "STANDARD" &&
        file.storageClass !== "STANDARD_IA" &&
        !file.readableUntil)
    )
      return null
    return documentPdf(bucket.name, key, file.etag, file.contentType)
  }

  /** The path of a small picture of a file, or null when it cannot have one. */
  /**
   * A small picture of a file: from the engine for pictures and videos (its sandboxed workers make and keep them), from
   * this server's own tools for PDFs, office documents and text, and for everything when the engine makes no pictures.
   */
  static async thumbnail(
    userId: string,
    bucketId: string,
    key: string,
    width: number,
    accept?: string
  ): Promise<
    | { path: string }
    | { body: ReadableStream<Uint8Array>; contentType: string }
    | null
  > {
    const bucket = await BucketService.own(userId, bucketId)
    const file = await engine.head(bucket.name, key)
    // An archived file cannot be read until it is restored; an empty one shows nothing
    if (
      file.size === 0 ||
      (file.storageClass !== "STANDARD" &&
        file.storageClass !== "STANDARD_IA" &&
        !file.readableUntil)
    )
      return null
    const kind = thumbnailKind(key, file.contentType)
    if (kind === "image" || kind === "video") {
      const made = await engine.thumbnail(
        bucket.name,
        key,
        width,
        accept,
        file.etag
      )
      if (made === null) return null
      if (made !== "unavailable") return made
    }
    const path = await thumbnail(
      bucket.name,
      key,
      file.etag,
      file.contentType,
      width
    )
    return path ? { path } : null
  }

  /**
   * What a bucket's folder, or a folder in it, shows: its newest files that can have a picture (at most `count`), and
   * how many files it holds and their size, counted over its first `LOOKED_AT` files (`more` when there are others).
   */
  static async previews(
    userId: string,
    bucketId: string,
    prefix = "",
    count = 3
  ) {
    const LOOKED_AT = 1000
    const bucket = await BucketService.own(userId, bucketId)
    const page = await BucketService.inEngine(bucket, () =>
      engine.list(bucket.name, { prefix, limit: LOOKED_AT })
    )
    // A folder's own empty marker is not one of its files
    const files = page.objects.filter((o) => !o.key.endsWith("/"))
    return {
      files: files
        .filter((o) => o.size > 0 && thumbnailKind(o.key) !== null)
        .sort((a, b) => (b.modifiedAt ?? "").localeCompare(a.modifiedAt ?? ""))
        .slice(0, count)
        .map((o) => ({
          key: o.key,
          etag: o.etag,
          kind: thumbnailKind(o.key)!,
        })),
      count: files.length,
      bytes: files.reduce((sum, o) => sum + o.size, 0),
      more: files.length >= LOOKED_AT,
    }
  }

  static async link(
    userId: string,
    bucketId: string,
    key: string,
    expiresIn: number
  ) {
    const bucket = await BucketService.own(userId, bucketId)
    await engine.head(bucket.name, key) // a link to nothing should fail here, not for whoever receives it
    return {
      url: await engine.link(bucket.name, key, expiresIn),
      expiresAt: new Date(Date.now() + expiresIn * 1000).toISOString(),
    }
  }

  static async createFolder(userId: string, bucketId: string, path: string) {
    const key = this.checkKey(path.replace(/\/*$/, "/"))
    const bucket = await BucketService.own(userId, bucketId)
    BucketService.assertRoom(bucket, 0)
    const existing = await BucketService.inEngine(bucket, () =>
      engine.list(bucket.name, { prefix: key, limit: 1 })
    )
    // `list` leaves out the folder's own empty object, so ask for that one by name
    const marker = await engine.head(bucket.name, key).catch(() => null)
    if (marker || existing.objects.length)
      throw conflict("A folder with this name already exists", "name")
    await engine.put(
      bucket.name,
      key,
      Buffer.alloc(0),
      "application/x-directory"
    )
    await BucketService.filesChanged(userId, bucketId)
    return { key }
  }

  /** Deletes files by key and folders by prefix, with everything in them. */
  static async remove(
    userId: string,
    bucketId: string,
    input: { keys: string[]; folders: string[] }
  ) {
    const bucket = await BucketService.own(userId, bucketId)
    const keys = new Set(input.keys)
    for (const folder of input.folders) {
      if (!folder.endsWith("/"))
        throw badRequest("A folder ends in a slash", "folders")
      keys.add(folder)
      let after: string | undefined
      do {
        const page = await engine.list(bucket.name, {
          prefix: folder,
          after,
          limit: PAGE,
        })
        page.objects.forEach((o) => keys.add(o.key))
        after = page.next ?? undefined
        if (keys.size > MAX_DELETE)
          throw badRequest(
            "That is too much to delete at once. Choose fewer folders, or empty the bucket."
          )
      } while (after)
    }
    if (!keys.size) throw notFound("File")

    const refused = await engine.remove(bucket.name, [...keys])
    await BucketService.filesChanged(userId, bucketId)
    return { bucket, deleted: keys.size - refused.length, refused }
  }

  /**
   * Moves files and folders into another folder ("" is the top of the bucket), all of them or none: if one cannot be
   * moved, such as when a file of that name is there already, nothing is.
   */
  static async move(
    userId: string,
    bucketId: string,
    input: { keys: string[]; folders: string[]; to: string }
  ) {
    const bucket = await BucketService.own(userId, bucketId)
    if (input.to && !input.to.endsWith("/"))
      throw badRequest("A folder ends in a slash", "to")
    const pairs: [string, string][] = input.keys.map((key) => [
      key,
      input.to + lastName(key),
    ])
    for (const folder of input.folders) {
      if (!folder.endsWith("/"))
        throw badRequest("A folder ends in a slash", "folders")
      if (input.to.startsWith(folder))
        throw badRequest("A folder cannot be moved into itself", "to")
      const into = `${input.to}${lastName(folder)}/`
      for (const key of await ObjectService.under(bucket.name, folder))
        pairs.push([key, into + key.slice(folder.length)])
    }
    await ObjectService.relocate(bucket.name, pairs)
    await BucketService.filesChanged(userId, bucketId)
    return { bucket, moved: pairs.filter(([a, b]) => a !== b).length }
  }

  /** A new name for a folder, and so for everything in it, at once: all of it or nothing. */
  static async renameFolder(
    userId: string,
    bucketId: string,
    folder: string,
    name: string
  ) {
    const bucket = await BucketService.own(userId, bucketId)
    if (!folder.endsWith("/"))
      throw badRequest("A folder ends in a slash", "folder")
    const to = `${parentOf(folder)}${name}/`
    if (to === folder) throw badRequest("That is its name already", "name")
    const pairs = (await ObjectService.under(bucket.name, folder)).map(
      (key): [string, string] => [key, to + key.slice(folder.length)]
    )
    await ObjectService.relocate(bucket.name, pairs)
    await BucketService.filesChanged(userId, bucketId)
    return { bucket, folder: to, moved: pairs.length }
  }

  /** Every key in a folder, its own marker included. */
  private static async under(bucket: string, folder: string) {
    const keys: string[] = []
    let after: string | undefined
    do {
      const page = await engine.list(bucket, {
        prefix: folder,
        after,
        limit: PAGE,
      })
      keys.push(...page.objects.map((o) => o.key))
      after = page.next ?? undefined
      if (keys.length > MAX_MOVE)
        throw badRequest(
          `That is more than ${MAX_MOVE.toLocaleString("en")} files. Move it in parts, a few folders at a time.`
        )
    } while (after)
    return keys
  }

  /** Each file to its new name, in one transaction: copied there (never over a file), then deleted where it was. */
  private static async relocate(bucket: string, pairs: [string, string][]) {
    const moves = pairs.filter(([from, to]) => from !== to)
    if (!pairs.length) throw notFound("File")
    if (!moves.length) throw badRequest("It is there already", "to")
    if (moves.length > MAX_MOVE)
      throw badRequest(
        `That is more than ${MAX_MOVE.toLocaleString("en")} files. Move it in parts, a few folders at a time.`
      )
    for (const [, to] of moves)
      if (Buffer.byteLength(to) > 1024)
        throw badRequest(
          "A name would get longer than 1,024 bytes, folders included",
          "to"
        )
    try {
      await engine.transaction(bucket, [
        ...moves.map(([from, to]) => ({
          op: "copy" as const,
          key: to,
          from: { key: from },
          ifNoneMatch: "*" as const,
        })),
        ...moves.map(([from]) => ({ op: "delete" as const, key: from })),
      ])
    } catch (error) {
      if (error instanceof HttpError && error.code === ErrorCode.CONFLICT)
        throw conflict(
          "Nothing was moved: there already is a file with that name in that folder",
          "to"
        )
      throw error
    }
  }
}
