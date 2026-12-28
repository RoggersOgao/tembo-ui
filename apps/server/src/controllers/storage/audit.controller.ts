import type { Request, Response } from "express"
import { Readable } from "stream"
import { pipeline } from "stream/promises"
import type { ReadableStream as WebReadableStream } from "stream/web"
import { createSuccessResponse } from "@intellisirn/api-utils"

import { ActivityService } from "../../services/account/activity.service"
import { audit, type AuditFilter } from "../../services/storage/audit"
import { badRequest } from "../../utils/http-error"
import { checkBody } from "../../utils/validate"

const DAY_MS = 86_400_000
/** The engine's own longest page (`audit::MAX_PAGE`). */
const MAX_PAGE = 1000
/** Ten years: more than any log is kept, and less than what would overflow a day count. */
const MAX_DAYS = 3650

const text = (req: Request, name: string, max = 1024) => {
  const v = req.query[name]
  if (v === undefined || v === "") return undefined
  if (typeof v !== "string" || v.length > max)
    throw badRequest(`${name} is not valid`, name)
  return v
}

/** A time from the page: an ISO date or milliseconds since 1970. */
function time(req: Request, name: string): number | undefined {
  const v = text(req, name, 64)
  if (v === undefined) return undefined
  const ms = /^\d+$/.test(v) ? Number(v) : Date.parse(v)
  if (!Number.isFinite(ms) || ms < 0 || ms > Date.now() + 365 * DAY_MS)
    throw badRequest(`${name} is not a time`, name)
  return ms
}

/** The time range and who, what and where of a query, checked before the engine sees them. */
function filterOf(req: Request): AuditFilter {
  const from = time(req, "from")
  const to = time(req, "to")
  if (from !== undefined && to !== undefined && from > to)
    throw badRequest("The start is after the end", "from")
  const result = text(req, "result", 16)
  if (result && !/^(success|error|gap|[1-5]\d\d)$/.test(result))
    throw badRequest("result is success, error, gap or a status", "result")
  const action = text(req, "action", 2048)
  if (action && !/^[A-Za-z0-9:_, -]+$/.test(action))
    throw badRequest("action is a list of operations, like PutObject", "action")
  return {
    from,
    to,
    result,
    action: action?.replace(/\s+/g, ""),
    tenant: text(req, "tenant"),
    principal: text(req, "principal"),
    bucket: text(req, "bucket", 255),
    prefix: text(req, "prefix"),
  }
}

const cursorOf = (req: Request) => {
  const cursor = text(req, "cursor", 4096)
  if (cursor && !/^[A-Za-z0-9_-]+$/.test(cursor))
    throw badRequest("The page to go on from is not valid", "cursor")
  return cursor
}

const stamp = (ms: number) =>
  new Date(ms).toISOString().slice(0, 16).replace(/[-:]/g, "")

/** A file name that says what is in it: the kind, and the hours from and to. */
function fileName(kind: string, filter: AuditFilter) {
  const to = filter.to ?? Date.now()
  const from = filter.from ?? to - DAY_MS
  const tenant = filter.tenant
    ? `-${filter.tenant.replace(/[^A-Za-z0-9_.-]/g, "_").slice(0, 64)}`
    : ""
  return `tembo-audit-${kind}${tenant}-${stamp(from)}-${stamp(to)}.jsonl`
}

/** Downloads of the log are themselves written in the activity log, with what was asked. */
const recordDownload = (
  req: Request,
  action: "audit.export" | "audit.bundle",
  filter: AuditFilter
) =>
  ActivityService.record(
    req,
    action,
    { type: "server", id: "audit", name: "audit log" },
    Object.fromEntries(
      Object.entries(filter).filter(([, v]) => v !== undefined)
    ) as Record<string, string | number>
  )

/** Sends what the engine streams as a download, a piece at a time: nothing here holds the whole file. */
async function sendFile(
  res: Response,
  name: string,
  open: (signal: AbortSignal) => Promise<globalThis.Response>,
  /** Once the engine has said yes: a refused download is not one that happened */
  opened: () => Promise<void>
) {
  const gone = new AbortController()
  // The person cancelled the download: the engine stops reading
  res.on("close", () => gone.abort())
  const upstream = await open(gone.signal)
  await opened()
  res.status(200).set({
    "Content-Type": "application/x-ndjson; charset=utf-8",
    "Content-Disposition": `attachment; filename="${name}"`,
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "private, no-store",
  })
  if (!upstream.body) return void res.end()
  try {
    await pipeline(
      Readable.fromWeb(upstream.body as unknown as WebReadableStream),
      res
    )
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code !== "ERR_STREAM_PREMATURE_CLOSE" && !gone.signal.aborted)
      throw error
  }
}

/** The engine's audit log, its live event streams and its counters: only for the people who run the server. */
export class AuditController {
  /** Whether the log is on, what it has written since the engine started, how long it keeps, and its keys. */
  static status = async (_req: Request, res: Response) => {
    const status = await audit.status()
    if (!status.enabled) return void res.json(createSuccessResponse(status))
    const [retention, keys] = await Promise.all([
      audit.retention(),
      audit.keys().catch(() => null),
    ])
    res.json(createSuccessResponse({ ...status, retention, keys }))
  }

  static records = async (req: Request, res: Response) => {
    const filter = filterOf(req)
    const limit = text(req, "limit", 4)
    const n = limit === undefined ? undefined : Number(limit)
    if (n !== undefined && (!Number.isInteger(n) || n < 1 || n > MAX_PAGE))
      throw badRequest(`limit is from 1 to ${MAX_PAGE}`, "limit")
    res.json(createSuccessResponse(await audit.page(filter, cursorOf(req), n)))
  }

  static verify = async (req: Request, res: Response) => {
    const { from, to, tenant } = filterOf(req)
    const publicKey = text(req, "publicKey", 4096)
    if (publicKey && !/^[0-9a-fA-F,\s]+$/.test(publicKey))
      throw badRequest(
        "A public key is 64 hex characters; several, with commas",
        "publicKey"
      )
    res.json(
      createSuccessResponse(
        await audit.verify(
          { from, to, tenant },
          cursorOf(req),
          publicKey?.replace(/\s+/g, "")
        )
      )
    )
  }

  static export = async (req: Request, res: Response) => {
    const filter = filterOf(req)
    await sendFile(
      res,
      fileName("records", filter),
      (signal) => audit.export(filter, signal),
      () => recordDownload(req, "audit.export", filter)
    )
  }

  static bundle = async (req: Request, res: Response) => {
    const { from, to, tenant } = filterOf(req)
    const filter = { from, to, tenant }
    await sendFile(
      res,
      fileName("bundle", filter),
      (signal) => audit.bundle(filter, signal),
      () => recordDownload(req, "audit.bundle", filter)
    )
  }

  /** The public keys, as a file an auditor keeps apart from the server. */
  static key = async (_req: Request, res: Response) => {
    const keys = await audit.keys()
    res.status(200).set({
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="tembo-audit-public-keys.json"`,
      "Cache-Control": "private, no-store",
    })
    res.send(JSON.stringify(keys, null, 2) + "\n")
  }

  static setRetention = async (req: Request, res: Response) => {
    const input = await checkBody<{ tenant: string; days?: number | null }>(
      req,
      {
        tenant: "required|string|min:1|max:1024",
        days: `optional|nullable|integer|min:1|max:${MAX_DAYS}`,
      }
    )
    const days = input.days ?? null
    if (
      days !== null &&
      (!Number.isInteger(days) || days < 1 || days > MAX_DAYS)
    )
      throw badRequest(`Days are a whole number from 1 to ${MAX_DAYS}`, "days")
    const retention = await audit.setRetention(input.tenant, days)
    await ActivityService.record(
      req,
      "audit.retention",
      { type: "server", id: "audit", name: input.tenant },
      { days: days ?? "default" }
    )
    res.json(
      createSuccessResponse(
        retention,
        days === null
          ? "Retention set back to the default"
          : "Retention changed"
      )
    )
  }

  static live = async (_req: Request, res: Response) => {
    res.json(createSuccessResponse(await audit.live()))
  }

  static metrics = async (_req: Request, res: Response) => {
    res.json(createSuccessResponse(await audit.metrics()))
  }
}
