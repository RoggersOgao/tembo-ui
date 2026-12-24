// routes/webhooks/intellisirn.routes.ts
//
// Intellisirn tells this server when somebody deleted their account, so what they had here goes too. Set it up once in
// the Intellisirn console: Project → Webhooks → add `<this API>/webhooks/intellisirn` for the ACCOUNT_DELETED event,
// and put the secret it shows in INTELLISIRN_WEBHOOK_SECRET. Without the secret this route answers 404.
//
// Every delivery is signed: HMAC-SHA256 of "<timestamp>.<body>", sent as `X-Webhook-Signature: v1=<hex>`. Deliveries
// are retried for about a day until this answers 2xx, and erasing twice is harmless.

import express, { Router, type Request, type Response } from "express"
import { logger } from "@intellisirn/logger"

import { ENV } from "../../config/config"
import { eraseAccountLater } from "../../queues/storage/storage-queue"
import { validSignature } from "../../utils/webhook-signature"

interface WebhookEvent {
  type?: string
  projectId?: string
  data?: { entityType?: string; entityId?: string | null }
}

const router = Router()

router.post(
  "/",
  express.raw({ type: "application/json", limit: "256kb" }),
  async (req: Request, res: Response) => {
    const secret = ENV.INTELLISIRN_WEBHOOK_SECRET
    if (!secret) return res.status(404).end()

    const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0)
    if (
      !validSignature(
        secret,
        req.header("x-webhook-timestamp"),
        req.header("x-webhook-signature"),
        body
      )
    ) {
      logger.warn(
        "[webhook] A delivery with a wrong or old signature was refused"
      )
      return res.status(401).json({ error: "Bad signature" })
    }

    let event: WebhookEvent
    try {
      event = JSON.parse(body.toString("utf8")) as WebhookEvent
    } catch {
      return res.status(400).json({ error: "Not JSON" })
    }
    // Another project's events, or ones this server does not act on, are acknowledged and ignored
    if (
      event.projectId !== ENV.INTELLISIRN_PROJECT_ID ||
      event.type !== "ACCOUNT_DELETED"
    )
      return res.status(204).end()

    const userId =
      event.data?.entityType === "USER" ? event.data.entityId : null
    if (!userId) return res.status(204).end()
    await eraseAccountLater(userId)
    logger.info(
      "[webhook] Account deleted on Intellisirn: erasing what it had here",
      { userId }
    )
    res.status(202).json({ queued: true })
  }
)

export default router
