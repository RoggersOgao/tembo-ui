import type { Request, Response } from "express"
import {
  createPaginatedResponse,
  createSuccessResponse,
} from "@intellisirn/api-utils"

import { ENV, s3KeysEnabled } from "../../config/config"
import { SCOPE_NEEDS } from "../../config/permissions"
import { isAdmin, may } from "../../middlewares/auth.middleware"
import { forbidden } from "../../utils/http-error"
import {
  AccessKeyService,
  SCOPES,
  type Scope,
} from "../../services/account/access-key.service"
import {
  ActivityService,
  type ActivityQuery,
} from "../../services/account/activity.service"
import { NotificationService } from "../../services/account/notification.service"
import { createSocketTicket } from "../../sockets/ws-server"
import { checkBody, checkQuery } from "../../utils/validate"
import { param } from "../../utils/param"

export class AccountController {
  // ── Access keys ──────────────────────────────────────────────────────────
  static listKeys = async (req: Request, res: Response) => {
    res.json(createSuccessResponse(await AccessKeyService.list(req.user!.id)))
  }

  static createKey = async (req: Request, res: Response) => {
    const input = await checkBody<{
      name: string
      scopes: unknown[]
      expiresInDays?: number
    }>(req, {
      name: "required|string|min:1|max:60",
      scopes: "required|array",
      expiresInDays: "optional|number|integer|min:1|max:3650",
    })
    // A key can do no more than the person who makes it
    const beyond = input.scopes.filter(
      (s): s is Scope =>
        SCOPES.includes(s as Scope) && !may(req.user, SCOPE_NEEDS[s as Scope])
    )
    if (beyond.length)
      throw forbidden(
        `Your role does not allow a key that can ${beyond.join(", ")}`,
        "scopes"
      )
    const created = await AccessKeyService.create(req.user!.id, input)
    await ActivityService.record(req, "key.create", {
      type: "key",
      id: created.key.id,
      name: created.key.name,
    })
    res
      .status(201)
      .set("Cache-Control", "no-store")
      .json(createSuccessResponse(created, "Access key created"))
  }

  /** Who is signed in, whether they run the server, and what their role lets them do: the dashboard shows only that. */
  static me = async (req: Request, res: Response) => {
    const { id, email, name, permissions = [] } = req.user!
    res.json(
      createSuccessResponse({
        id,
        email,
        name,
        admin: isAdmin(req.user),
        permissions,
      })
    )
  }

  /** Where programs connect to: shown in the dashboard and filled into its code examples. */
  static connection = async (_req: Request, res: Response) => {
    res.json(
      createSuccessResponse({
        apiUrl: `${ENV.PUBLIC_API_URL}/api`,
        s3: {
          enabled: s3KeysEnabled(),
          endpoint: ENV.TEMBO_S3_PUBLIC_ENDPOINT.replace(/\/+$/, ""),
          region: ENV.TEMBO_S3_REGION,
        },
      })
    )
  }

  static revokeKey = async (req: Request, res: Response) => {
    const key = await AccessKeyService.revoke(req.user!.id, param(req, "keyId"))
    await ActivityService.record(req, "key.revoke", {
      type: "key",
      id: key.id,
      name: key.name,
    })
    res.json(createSuccessResponse({ id: key.id }, "Access key revoked"))
  }

  // ── Activity ─────────────────────────────────────────────────────────────
  static activity = async (req: Request, res: Response) => {
    const {
      page = 1,
      limit = 20,
      ...query
    } = await checkQuery<Partial<ActivityQuery>>(req, {
      page: "optional|number|integer|min:1|max:100000",
      limit: "optional|number|integer|min:1|max:100",
      search: "optional|string|max:200",
      entityType: "optional|string|in:bucket,object,key",
      entityId: "optional|string|max:60",
      days: "optional|number|integer|min:1|max:365",
      sortOrder: "optional|string|in:asc,desc",
    })
    const { rows, total } = await ActivityService.list(req.user!.id, {
      page,
      limit,
      ...query,
    })
    const totalPages = Math.max(1, Math.ceil(total / limit))
    res.json(
      createPaginatedResponse(rows, {
        page,
        limit,
        total,
        totalPages,
        hasMore: page < totalPages,
      })
    )
  }

  // ── Notifications ────────────────────────────────────────────────────────
  static notifications = async (req: Request, res: Response) => {
    res.json(
      createSuccessResponse(await NotificationService.list(req.user!.id))
    )
  }

  static readNotification = async (req: Request, res: Response) => {
    await NotificationService.read(req.user!.id, param(req, "notificationId"))
    res.json(createSuccessResponse({ read: true }))
  }

  static readAllNotifications = async (req: Request, res: Response) => {
    await NotificationService.readAll(req.user!.id)
    res.json(createSuccessResponse({ read: true }))
  }

  // ── Live updates ─────────────────────────────────────────────────────────
  static socketTicket = async (req: Request, res: Response) => {
    const ticket = await createSocketTicket(req.user!.id)
    res
      .set("Cache-Control", "no-store")
      .json(createSuccessResponse({ ticket, url: ENV.PUBLIC_API_URL }))
  }
}
