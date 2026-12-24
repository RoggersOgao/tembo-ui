// Every call to the Tembo API goes through here: one place that reads the response envelope, turns a failure into an
// ApiError, and renews an expired session once before giving up.
import type { ApiResponse } from "@intellisirn/api-utils"

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
    /** The form field the message is about. */
    public field?: string
  ) {
    super(message)
    this.name = "ApiError"
  }
}

export interface Pagination {
  page: number
  limit: number
  total: number
  totalPages: number
  hasMore: boolean
}

export const apiUrl = (path: string) => `/api/tembo${path}`

let renewing: Promise<boolean> | null = null
/** Asks the auth proxy for a fresh session cookie. Many requests can need it at once; they share one attempt. */
export function renewSession(): Promise<boolean> {
  renewing ??= fetch("/api/auth/user/profile", { cache: "no-store" })
    .then((r) => r.ok)
    .catch(() => false)
    .finally(() => {
      renewing = null
    })
  return renewing
}

export function toSignIn() {
  const here = window.location.pathname + window.location.search
  window.location.assign(
    here === "/dashboard"
      ? "/signin"
      : `/signin?next=${encodeURIComponent(here)}`
  )
}

async function send(path: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(apiUrl(path), init)
  } catch (error) {
    if ((error as Error).name === "AbortError") throw error
    throw new ApiError(
      "You seem to be offline. Check your connection and try again.",
      0
    )
  }
}

/** The failure an envelope describes. */
export function errorFrom(status: number, body: unknown): ApiError {
  const envelope = body as {
    message?: string
    errors?: { code?: string; message?: string; field?: string }[]
  } | null
  const first = envelope?.errors?.[0]
  const fallback =
    status === 429
      ? "Too many requests. Wait a moment and try again."
      : "Something went wrong. Please try again."
  return new ApiError(
    first?.message || envelope?.message || fallback,
    status,
    first?.code,
    first?.field
  )
}

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  signal?: AbortSignal
) {
  const init: RequestInit = {
    method,
    signal,
    ...(body !== undefined && {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  }
  let response = await send(path, init)
  if (response.status === 401 && (await renewSession()))
    response = await send(path, init)
  const envelope = (await response.json().catch(() => null)) as
    | (ApiResponse<T> & { pagination?: Pagination })
    | null
  if (response.status === 401) toSignIn()
  if (!response.ok || !envelope) throw errorFrom(response.status, envelope)
  return envelope
}

const dataOf = async <T>(call: ReturnType<typeof request<T>>) =>
  (await call).data as T

export const api = {
  get: <T>(path: string, signal?: AbortSignal) =>
    dataOf(request<T>("GET", path, undefined, signal)),
  post: <T>(path: string, body?: unknown) =>
    dataOf(request<T>("POST", path, body ?? {})),
  patch: <T>(path: string, body: unknown) =>
    dataOf(request<T>("PATCH", path, body)),
  delete: <T>(path: string) => dataOf(request<T>("DELETE", path)),
  page: async <T>(path: string, signal?: AbortSignal) => {
    const envelope = await request<T[]>("GET", path, undefined, signal)
    return {
      rows: (envelope.data ?? []) as T[],
      pagination: envelope.pagination as Pagination,
    }
  },
}

/** `{ a: 1, b: undefined }` → `?a=1` */
export function query(
  params: Record<string, string | number | boolean | null | undefined>
): string {
  const out = new URLSearchParams()
  for (const [k, v] of Object.entries(params))
    if (v !== undefined && v !== null && v !== "") out.set(k, String(v))
  const text = out.toString()
  return text ? `?${text}` : ""
}
