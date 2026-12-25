// Transactions: several changes to files of a bucket that all happen or none do. The engine's own request
// (`POST /{bucket}?tembo-transaction`), so it is signed here: the AWS client only sends what S3 has.

import { createHash, createHmac } from "node:crypto"
import { readFile } from "node:fs/promises"
import { disposition, typeOf } from "./bucket.js"
import type { Tembo } from "./client.js"
import { explain, TemboError } from "./errors.js"

/** What a file of a transaction holds: bytes, text, a Blob, or the path of a file on this computer. */
export type ChangeBody = Uint8Array | { text: string } | Blob | string

interface FileSettings {
  /** Worked out from the name when left out, as for an upload. A copy keeps its source's unless said. */
  contentType?: string
  metadata?: Record<string, string>
  tags?: Record<string, string>
  /** How long browsers may keep it, such as "public, max-age=31536000". */
  cacheControl?: string
  /** The name browsers save it under. */
  downloadAs?: string
  /** Fail when there already is a file with this name. */
  onlyIfNew?: boolean
  /** Fail unless the file there has this ETag. */
  onlyIfUnchanged?: string
}

/** One change of a transaction. */
export type Change =
  | ({ put: string; body: ChangeBody } & FileSettings)
  /** Copies `copy` to `to`: nothing moves on disk, so this is how large files, uploaded first, are put in place. */
  | ({ copy: string; to: string; versionId?: string } & FileSettings)
  | { delete: string; onlyIfUnchanged?: string }

export interface TransactionResult {
  id: string
  results: {
    op: "put" | "copy" | "delete"
    key: string
    etag?: string
    size?: number
    versionId?: string
    deleteMarker?: boolean
  }[]
}

/** The most changes in one transaction. */
export const MAX_CHANGES = 1000

const hex = (data: string | Uint8Array) =>
  createHash("sha256").update(data).digest("hex")
const hmac = (key: string | Uint8Array, data: string) =>
  createHmac("sha256", key).update(data).digest()

async function bytesOf(body: ChangeBody): Promise<Uint8Array> {
  if (typeof body === "string") return readFile(body)
  if (body instanceof Uint8Array) return body
  if (body instanceof Blob) return new Uint8Array(await body.arrayBuffer())
  return Buffer.from(body.text)
}

function settings(change: FileSettings, contentType = change.contentType) {
  return {
    contentType,
    metadata: change.metadata,
    tags: change.tags,
    cacheControl: change.cacheControl,
    contentDisposition:
      change.downloadAs === undefined
        ? undefined
        : disposition(change.downloadAs),
    ifNoneMatch: change.onlyIfNew ? "*" : undefined,
    ifMatch: change.onlyIfUnchanged,
  }
}

async function operationOf(change: Change): Promise<Record<string, unknown>> {
  if ("put" in change)
    return {
      op: "put",
      key: change.put,
      data: Buffer.from(await bytesOf(change.body)).toString("base64"),
      ...settings(change, change.contentType ?? typeOf(change.put)),
    }
  if ("copy" in change)
    return {
      op: "copy",
      key: change.to,
      from: { key: change.copy, versionId: change.versionId },
      ...settings(change),
    }
  return { op: "delete", key: change.delete, ifMatch: change.onlyIfUnchanged }
}

/** What the engine said when it refused: JSON from the transaction itself, or S3's XML from the checks before it. */
function refusal(
  status: number,
  text: string,
  bucket: string,
  changes: readonly Change[]
): TemboError {
  let code = "Unknown"
  let message = ""
  let operation: number | undefined
  try {
    const json = JSON.parse(text) as {
      code?: string
      error?: string
      operation?: number | null
    }
    code = json.code ?? code
    message = json.error ?? ""
    operation = json.operation ?? undefined
  } catch {
    code = /<Code>([^<]*)<\/Code>/.exec(text)?.[1] ?? code
    message = /<Message>([^<]*)<\/Message>/.exec(text)?.[1] ?? ""
  }
  const change = operation === undefined ? undefined : changes[operation]
  const key =
    change &&
    ("put" in change
      ? change.put
      : "copy" in change
        ? change.to
        : change.delete)
  // The usual words for the usual codes, with what the engine said about which change
  const told = explain(
    Object.assign(new Error(message), {
      name: code,
      $metadata: { httpStatusCode: status },
    }),
    { bucket, key }
  ) as TemboError
  const which =
    operation === undefined
      ? ""
      : ` (change ${operation + 1}${key ? `, ${key}` : ""})`
  return new TemboError(
    `Nothing was changed: ${told.message}${which}`,
    told.code,
    {
      ...told.details,
      operation,
    }
  )
}

export async function sendTransaction(
  tembo: Tembo,
  bucket: string,
  changes: readonly Change[]
): Promise<TransactionResult> {
  if (changes.length === 0)
    throw new TemboError(
      "A transaction needs at least one change.",
      "InvalidArgument"
    )
  if (changes.length > MAX_CHANGES)
    throw new TemboError(
      `A transaction can have at most ${MAX_CHANGES} changes.`,
      "InvalidArgument"
    )
  const body = JSON.stringify({
    operations: await Promise.all(changes.map(operationOf)),
  })

  const credentials = await tembo.s3.config.credentials()
  const url = new URL(`${tembo.endpoint}/${bucket}?tembo-transaction=`)
  const time = new Date().toISOString().replace(/[-:]|\.\d{3}/g, "")
  const date = time.slice(0, 8)
  const hash = hex(body)
  const headers: Record<string, string> = {
    "content-type": "application/json",
    host: url.host,
    "x-amz-content-sha256": hash,
    "x-amz-date": time,
  }
  if (credentials.sessionToken)
    headers["x-amz-security-token"] = credentials.sessionToken
  const names = Object.keys(headers).sort()
  const canonical = [
    "POST",
    `/${bucket}`,
    "tembo-transaction=",
    ...names.map((n) => `${n}:${headers[n]}`),
    "",
    names.join(";"),
    hash,
  ].join("\n")
  const scope = `${date}/${tembo.region}/s3/aws4_request`
  const toSign = `AWS4-HMAC-SHA256\n${time}\n${scope}\n${hex(canonical)}`
  const key = ["s3", "aws4_request"].reduce(
    (k, part) => hmac(k, part),
    hmac(hmac(`AWS4${credentials.secretAccessKey}`, date), tembo.region)
  )
  const signature = createHmac("sha256", key).update(toSign).digest("hex")
  headers.authorization = `AWS4-HMAC-SHA256 Credential=${credentials.accessKeyId}/${scope}, SignedHeaders=${names.join(";")}, Signature=${signature}`
  delete (headers as { host?: string }).host // fetch sets it, from the address

  // Never sent again on its own: a transaction that was made would be made twice
  let response: Response
  try {
    response = await fetch(url, { method: "POST", headers, body })
  } catch (error) {
    // fetch says what went wrong with the connection in `cause`, as ECONNREFUSED and the like
    throw explain((error as { cause?: unknown }).cause ?? error, {
      bucket,
      endpoint: tembo.endpoint,
    })
  }
  const text = await response.text()
  if (!response.ok) throw refusal(response.status, text, bucket, changes)
  return JSON.parse(text) as TransactionResult
}
