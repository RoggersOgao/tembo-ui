import { createHmac, timingSafeEqual } from "node:crypto"
import { TemboError } from "./errors.js"

/** One thing that happened to a file, as Tembo sends it to the web address of a bucket's notification. */
export interface FileEvent {
  /** Such as "ObjectCreated:Put", "ObjectRemoved:Delete" or "LifecycleTransition". */
  eventName: string
  eventTime: string
  bucket: string
  key: string
  size: number | undefined
  etag: string | undefined
  versionId: string | undefined
  /** Orders the events of one file: a larger one happened later. */
  sequencer: string
}

interface EventRecord {
  eventName?: string
  eventTime?: string
  s3?: {
    bucket?: { name?: string }
    object?: {
      key?: string
      size?: number
      eTag?: string
      versionId?: string
      sequencer?: string
    }
  }
}

/** How old a delivery may be before it is refused as replayed. */
const TOLERANCE_SECONDS = 5 * 60

const header = (
  headers: Headers | Record<string, string | string[] | undefined>,
  name: string
): string | undefined => {
  if (headers instanceof Headers) return headers.get(name) ?? undefined
  const value = headers[name]
  return Array.isArray(value) ? value[0] : value
}

/**
 * Checks that a delivery came from your Tembo server and is fresh, and returns its events. Give it the body exactly as
 * it arrived, before any JSON parsing, the request's headers, and the server's TEMBO_S3_WEBHOOK_SECRET:
 *
 * ```ts
 * app.post("/tembo-events", express.text({ type: "application/json" }), (req, res) => {
 *   for (const event of verifyEvents(req.body, req.headers, process.env.TEMBO_WEBHOOK_SECRET!)) console.log(event.eventName, event.key);
 *   res.sendStatus(204);
 * });
 * ```
 *
 * A test delivery, sent when notifications are set up, carries no events: this returns none for it.
 */
export function verifyEvents(
  body: string,
  headers: Headers | Record<string, string | string[] | undefined>,
  secret: string,
  now = Date.now()
): FileEvent[] {
  const timestamp = header(headers, "x-tembo-timestamp")
  const signature = header(headers, "x-tembo-signature")
  if (!timestamp || !signature)
    throw new TemboError(
      "This delivery is not signed. Is TEMBO_S3_WEBHOOK_SECRET set on the server?",
      "InvalidSignature"
    )
  const age = Math.abs(now / 1000 - Number(timestamp))
  if (!(age <= TOLERANCE_SECONDS))
    throw new TemboError(
      "This delivery is too old, or its clock is wrong: refused in case it is replayed.",
      "InvalidSignature"
    )
  const expected = Buffer.from(
    `sha256=${createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex")}`
  )
  const given = Buffer.from(signature)
  if (given.length !== expected.length || !timingSafeEqual(given, expected))
    throw new TemboError(
      "The signature does not match: not from your server, or another secret.",
      "InvalidSignature"
    )

  const parsed = JSON.parse(body) as { Records?: EventRecord[] }
  return (parsed.Records ?? []).map((r) => ({
    eventName: r.eventName ?? "",
    eventTime: r.eventTime ?? "",
    bucket: r.s3?.bucket?.name ?? "",
    // Keys arrive encoded as in a query string, as S3 sends them
    key: decodeURIComponent((r.s3?.object?.key ?? "").replaceAll("+", " ")),
    size: r.s3?.object?.size,
    etag: r.s3?.object?.eTag,
    versionId: r.s3?.object?.versionId,
    sequencer: r.s3?.object?.sequencer ?? "",
  }))
}
