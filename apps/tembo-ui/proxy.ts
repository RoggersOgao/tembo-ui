// Before a page renders, refresh the access token if it has expired, so `auth.getSession()` and
// `auth.getAccess()` in Server Components still see the person. It protects nothing by itself: each page checks.
import { auth } from "./lib/auth"

export const proxy = auth.proxy

export const config = {
  // Every page, but not the auth handler (it refreshes by itself) or static files
  matcher: [
    "/((?!api/auth|_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|svg|webp|ico)$).*)",
  ],
}
