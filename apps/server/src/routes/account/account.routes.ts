import { Router } from "express"

import { AccountController } from "../../controllers/account/account.controller"
import {
  authMiddleware,
  requirePermission as can,
  requireSession,
} from "../../middlewares/auth.middleware"
import {
  createRateLimit,
  generalRateLimit,
} from "../../middlewares/rate-limit.middleware"
import { route } from "../../utils/http-error"

// What belongs to the person and not to a bucket. Access keys cannot reach any of it.
const router = Router()
router.use(authMiddleware, requireSession, generalRateLimit)

router.get(
  "/access-keys",
  can("access-keys.view"),
  route(AccountController.listKeys)
)
router.post(
  "/access-keys",
  can("access-keys.create"),
  createRateLimit,
  route(AccountController.createKey)
)
router.delete(
  "/access-keys/:keyId",
  can("access-keys.revoke"),
  route(AccountController.revokeKey)
)

router.get("/me", route(AccountController.me))
router.get("/connection", route(AccountController.connection))

router.get("/activity", can("activity.view"), route(AccountController.activity))

router.get("/notifications", route(AccountController.notifications))
router.post(
  "/notifications/read-all",
  route(AccountController.readAllNotifications)
)
router.post(
  "/notifications/:notificationId/read",
  route(AccountController.readNotification)
)

router.post("/socket-ticket", route(AccountController.socketTicket))

export default router
