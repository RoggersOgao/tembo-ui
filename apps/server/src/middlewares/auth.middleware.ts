// middlewares/auth.middleware.ts
//
// Who is asking. Sign-in itself lives on Intellisirn: this server keeps no passwords and issues no sessions. A request
// carries one of two bearer tokens:
//
//   - an Intellisirn access token, sent by the dashboard. Intellisirn is asked whose it is, and the answer is kept in
//     the cache for half a minute, so a page that makes ten requests asks once. That is also the longest a signed-out
//     session can still be used here.
//   - a Tembo access key (`tembo_…`), made on the Access keys page for scripts. Only its hash is stored, and it can do
//     no more than its scopes say.

import type { NextFunction, Request, RequestHandler, Response } from "express"
import { ErrorCode } from "@intellisirn/api-utils"
import { logger, updateLogContext } from "@intellisirn/logger"

import cacheService from "../cache/cache.service"
import { ENV } from "../config/config"
import {
  effectivePermissions,
  holds,
  type Permission,
} from "../config/permissions"
import {
  AccessKeyService,
  KEY_PREFIX,
  type Scope,
} from "../services/account/access-key.service"
import { AccountService } from "../services/account/account.service"
import { hashToken } from "../utils/hash-token"
import { HttpError, sendError } from "../utils/http-error"

export interface AuthUser {
  id: string
  email: string | null
  name: string | null
  /** How the request signed in. A key has `scopes`; a session may do everything. */
  via: "session" | "key"
  scopes?: string[]
  /** The person's role on Intellisirn (`SUPER_ADMIN` for the developer who owns the project). Sessions only. */
  role?: string
  /** What the person may do here (config/permissions.ts): `["*"]` for everything. Sessions only. */
  permissions?: string[]
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser
    }
  }
}

const CACHE_SECONDS = 30
const VERIFY_TIMEOUT_MS = 8000

/** Asks Intellisirn about the person behind `token`. "No" (null) and "I don't know" (an error) are different answers. */
async function askIntellisirn<T>(
  path: string,
  token: string
): Promise<T | null> {
  let response: globalThis.Response
  try {
    response = await fetch(`${ENV.INTELLISIRN_AUTH_URL}${path}`, {
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
        "X-Project-Id": ENV.INTELLISIRN_PROJECT_ID,
      },
      signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS),
    })
  } catch (error) {
    logger.error("[auth] Intellisirn could not be reached", {
      error: error instanceof Error ? error.message : error,
    })
    throw new HttpError(
      ErrorCode.SERVICE_UNAVAILABLE,
      "Sign-in could not be checked right now. Please try again."
    )
  }
  // Only a clear "no" ends the session
  if (response.status >= 500 || response.status === 429) {
    throw new HttpError(
      ErrorCode.SERVICE_UNAVAILABLE,
      "Sign-in could not be checked right now. Please try again."
    )
  }
  if (!response.ok) return null
  const body = (await response.json().catch(() => null)) as { data?: T } | null
  return body?.data ?? null
}

/** The person behind an Intellisirn access token, or null when Intellisirn does not accept it. */
async function verifySession(token: string): Promise<AuthUser | null> {
  // v2: with permissions, so an identity cached before roles existed is not used
  const cacheKey = `auth:session:v2:${hashToken(token)}`
  const known = await cacheService.get<AuthUser>(cacheKey)
  if (known) return known

  // Who they are, and what their role lets them do here, asked together
  const [profile, access] = await Promise.all([
    askIntellisirn<{
      user?: {
        id?: string
        email?: string
        name?: string | null
        role?: string
      }
    }>("/user/profile", token),
    askIntellisirn<{ permissions?: unknown }>("/user/access", token),
  ])
  const person = profile?.user
  if (!person?.id) return null

  const email = person.email ?? null
  const everything =
    person.role === "SUPER_ADMIN" ||
    (!!email && ENV.TEMBO_ADMIN_EMAILS.includes(email.toLowerCase()))
  const granted = Array.isArray(access?.permissions)
    ? access.permissions.filter((p): p is string => typeof p === "string")
    : []
  const user: AuthUser = {
    id: person.id,
    email,
    name: person.name ?? null,
    via: "session",
    role: person.role,
    permissions: effectivePermissions(granted, everything),
  }
  await AccountService.remember(user)
  await cacheService.set(cacheKey, user, CACHE_SECONDS)
  return user
}

export const authMiddleware: RequestHandler = async (
  req: Request,
  res: Response,
  next: NextFunction
) => {
  try {
    const header = req.headers.authorization
    const token = header?.startsWith("Bearer ") ? header.slice(7).trim() : ""
    if (!token)
      throw new HttpError(ErrorCode.UNAUTHORIZED, "Sign in to continue")

    const user = token.startsWith(KEY_PREFIX)
      ? await AccessKeyService.verify(hashToken(token))
      : await verifySession(token)
    if (!user)
      throw new HttpError(
        ErrorCode.UNAUTHORIZED,
        "Your session has ended. Please sign in again."
      )

    req.user = user
    updateLogContext({ userId: user.id })
    next()
  } catch (error) {
    if (error instanceof HttpError) return sendError(res, error)
    next(error)
  }
}

/** What an access key must be allowed to do. A signed-in person passes. */
export const requireScope =
  (scope: Scope): RequestHandler =>
  (req, res, next) => {
    if (req.user?.via === "session" || req.user?.scopes?.includes(scope))
      return next()
    sendError(
      res,
      new HttpError(
        ErrorCode.FORBIDDEN,
        `This access key is missing the "${scope}" permission`
      )
    )
  }

/**
 * Whether this person runs the server, signed in themselves (never with an access key): a super admin on Intellisirn
 * (the developer who owns the project is one by default), an email listed in TEMBO_ADMIN_EMAILS, or a role with
 * `server.manage`.
 */
export const isAdmin = (user: AuthUser | undefined) =>
  user?.via === "session" && holds(user.permissions, "server.manage")

/** Whether a signed-in person may do this. An access key is held to its scopes instead (`requireScope`). */
export const may = (user: AuthUser | undefined, permission: Permission) =>
  user?.via === "key" || holds(user?.permissions, permission)

/** What a signed-in person's role must allow. Access keys pass here: their scopes are checked by `requireScope`. */
export const requirePermission =
  (permission: Permission): RequestHandler =>
  (req, res, next) => {
    if (may(req.user, permission)) return next()
    sendError(
      res,
      new HttpError(
        ErrorCode.FORBIDDEN,
        "Your role does not allow this. Ask whoever runs this server."
      )
    )
  }

/** For what holds for the whole server. */
export const requireAdmin: RequestHandler = (req, res, next) => {
  if (isAdmin(req.user)) return next()
  sendError(
    res,
    new HttpError(
      ErrorCode.FORBIDDEN,
      "Only the people who run this server can change this."
    )
  )
}

/** For what only a person may do, such as making more access keys. */
export const requireSession: RequestHandler = (req, res, next) => {
  if (req.user?.via === "session") return next()
  sendError(
    res,
    new HttpError(
      ErrorCode.FORBIDDEN,
      "Access keys cannot be used here. Sign in to the dashboard."
    )
  )
}
