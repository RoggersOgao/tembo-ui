/** Anything that went wrong, with a message that says what to do about it. */
export class TemboError extends Error {
  override readonly name = "TemboError"
  constructor(
    message: string,
    /** What happened, in a word: "NoSuchKey", "AccessDenied", "QuotaExceeded"… */
    readonly code: string,
    readonly details: {
      /** The HTTP status, when there was an answer. */
      status?: number
      bucket?: string
      key?: string
      /** The files a delete of many could not delete. */
      failed?: { key: string; code: string; message: string }[]
      /** Which change of a transaction it was, from 0. */
      operation?: number
      cause?: unknown
    } = {}
  ) {
    super(message, { cause: details.cause })
  }
  get status() {
    return this.details.status
  }
  /** The file, version or bucket is not there. */
  get notFound() {
    return this.details.status === 404
  }
}

const SAYS: Record<string, string> = {
  InvalidAccessKeyId:
    "The access key ID is wrong, or the key was revoked or has expired.",
  SignatureDoesNotMatch: "The secret access key is wrong.",
  AccessDenied:
    "The key may not do this, or the bucket belongs to another account.",
  QuotaExceeded:
    "The bucket is full. Its limits can be changed in its settings.",
  RequestTimeTooSkewed:
    "The clock of this computer is more than 15 minutes off.",
  PreconditionFailed:
    "There is already a file with this name, or it changed in the meantime.",
}
const UNREACHABLE = new Set([
  "ECONNREFUSED",
  "ENOTFOUND",
  "ECONNRESET",
  "ETIMEDOUT",
  "EAI_AGAIN",
  "EPIPE",
  "TimeoutError",
])

interface Thrown {
  name?: string
  code?: string
  message?: string
  $metadata?: { httpStatusCode?: number }
}

/** Turns what the AWS packages throw into a TemboError. */
export function explain(
  error: unknown,
  about: { bucket?: string; key?: string; endpoint?: string }
): Error {
  if (error instanceof TemboError) return error
  const thrown = (error ?? {}) as Thrown
  if (thrown.name === "AbortError") return error as Error // the caller asked for it, and knows this name from fetch
  const status = thrown.$metadata?.httpStatusCode
  const where = { bucket: about.bucket, key: about.key }
  if (!status) {
    const code = thrown.code ?? thrown.name ?? ""
    if (UNREACHABLE.has(code)) {
      return new TemboError(
        `Tembo could not be reached at ${about.endpoint} (${code}). Check TEMBO_ENDPOINT and your connection.`,
        "Unreachable",
        { ...where, cause: error }
      )
    }
    return error instanceof Error ? error : new Error(String(error))
  }
  // Answers to HEAD have no body, so the only thing known about them is the status
  let code = thrown.name ?? "Unknown"
  if (
    status === 404 &&
    (code === "NotFound" || code === "Unknown" || code === "UnknownError")
  )
    code = about.key ? "NoSuchKey" : "NoSuchBucket"
  if (
    status === 403 &&
    (code === "Forbidden" || code === "UnknownError" || code === "403")
  )
    code = "AccessDenied"
  if (status === 412) code = "PreconditionFailed"
  const said =
    thrown.message &&
    thrown.message !== thrown.name &&
    !/^Unknown/.test(thrown.message)
      ? thrown.message
      : ""
  const message =
    code === "NoSuchKey"
      ? `There is no file "${about.key}" in ${about.bucket}.`
      : code === "NoSuchBucket"
        ? `There is no bucket called ${about.bucket}.`
        : (SAYS[code] ?? (said || `Tembo answered with ${status} ${code}.`))
  return new TemboError(
    SAYS[code] && said && said !== message ? `${message} (${said})` : message,
    code,
    { status, ...where, cause: error }
  )
}
