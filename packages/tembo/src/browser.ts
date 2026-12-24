// For web pages. It knows no key: your server makes an upload target, and this sends the file there.

/** What `uploadLink` and `uploadForm` return on the server. */
export interface UploadTarget {
  key: string
  url: string
  method: "PUT" | "POST"
  headers?: Record<string, string>
  fields?: Record<string, string>
}

export interface SendOptions {
  /** From 0 to 1. */
  onProgress?: (done: number) => void
  signal?: AbortSignal
}

export class UploadError extends Error {
  override readonly name = "UploadError"
  constructor(
    message: string,
    /** "EntityTooLarge", "AccessDenied"… or "Network" when there was no answer. */
    readonly code: string,
    readonly status: number
  ) {
    super(message)
  }
}

/** Sends a file the visitor chose. Resolves with its name in the bucket. */
export function upload(
  file: Blob,
  target: UploadTarget,
  options: SendOptions = {}
): Promise<string> {
  const { onProgress, signal } = options
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason)
    // fetch cannot tell how far an upload is
    const request = new XMLHttpRequest()
    const stop = () => request.abort()
    request.open(target.method, target.url)
    request.upload.onprogress = (e) =>
      e.lengthComputable && onProgress?.(e.loaded / e.total)
    request.onloadend = () => signal?.removeEventListener("abort", stop)
    request.onabort = () =>
      reject(
        signal?.reason ??
          new DOMException("The upload was cancelled", "AbortError")
      )
    request.onerror = () =>
      reject(
        new UploadError(
          "The file could not be sent. Check your connection and try again.",
          "Network",
          0
        )
      )
    request.onload = () => {
      if (request.status >= 200 && request.status < 300) {
        onProgress?.(1)
        return resolve(target.key)
      }
      const read = (tag: string) =>
        new RegExp(`<${tag}>([^<]*)</${tag}>`).exec(request.responseText)?.[1]
      reject(
        new UploadError(
          read("Message") ?? `The upload was refused (${request.status})`,
          read("Code") ?? "Unknown",
          request.status
        )
      )
    }
    signal?.addEventListener("abort", stop, { once: true })

    if (target.method === "POST") {
      const form = new FormData()
      for (const [name, value] of Object.entries(target.fields ?? {}))
        form.append(name, value)
      form.append("file", file) // whatever comes after the file is ignored
      request.send(form)
    } else {
      for (const [name, value] of Object.entries(target.headers ?? {}))
        request.setRequestHeader(name, value)
      request.send(file)
    }
  })
}
