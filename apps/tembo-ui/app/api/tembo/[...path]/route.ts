// The way from the browser to the Tembo API. The session is in a cookie that page scripts cannot read, so this adds it
// to the request on the server. Bodies stream through in both directions: a large file is never held here.
import { cookies } from "next/headers"
import type { NextRequest } from "next/server"
import { temboApiUrl } from "@/lib/env"

const TO_API = [
  "content-type",
  "content-length",
  "range",
  "accept",
  "user-agent",
]
const TO_BROWSER = [
  "content-type",
  "content-length",
  "content-range",
  "content-disposition",
  "accept-ranges",
  "etag",
  "cache-control",
  "retry-after",
  "x-request-id",
]

const refuse = (status: number, code: string, message: string) =>
  Response.json(
    { success: false, message, data: null, errors: [{ code, message }] },
    { status }
  )

/** A cookie travels with requests from any site. Only our own pages may change things with it. */
function fromOurPage(req: NextRequest): boolean {
  if (req.method === "GET" || req.method === "HEAD") return true
  const origin = req.headers.get("origin")
  if (!origin) return false
  try {
    return (
      new URL(origin).host ===
      (req.headers.get("x-forwarded-host") ?? req.headers.get("host"))
    )
  } catch {
    return false
  }
}

async function forward(req: NextRequest): Promise<Response> {
  if (!fromOurPage(req))
    return refuse(
      403,
      "FORBIDDEN",
      "This request did not come from the dashboard"
    )
  const token = (await cookies()).get("intellisirn.access")?.value
  if (!token) return refuse(401, "UNAUTHORIZED", "Sign in to continue")

  const headers = new Headers({
    authorization: `Bearer ${token}`,
    "accept-encoding": "identity",
  })
  for (const name of TO_API) {
    const value = req.headers.get(name)
    if (value) headers.set(name, value)
  }
  const visitor =
    req.headers.get("x-real-ip") ??
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
  if (visitor) headers.set("x-forwarded-for", visitor)

  const path = req.nextUrl.pathname.replace(/^\/api\/tembo\//, "")
  let upstream: Response
  try {
    upstream = await fetch(`${temboApiUrl}/api/${path}${req.nextUrl.search}`, {
      method: req.method,
      headers,
      body: req.body,
      // Required to send a stream
      ...({ duplex: "half" } as object),
      redirect: "manual",
      cache: "no-store",
      signal: req.signal,
    })
  } catch {
    return refuse(
      503,
      "SERVICE_UNAVAILABLE",
      "Tembo is not responding. Please try again in a moment."
    )
  }

  const out = new Headers({ "x-content-type-options": "nosniff" })
  for (const name of TO_BROWSER) {
    const value = upstream.headers.get(name)
    if (value) out.set(name, value)
  }
  return new Response(upstream.body, { status: upstream.status, headers: out })
}

export {
  forward as GET,
  forward as POST,
  forward as PUT,
  forward as PATCH,
  forward as DELETE,
}
