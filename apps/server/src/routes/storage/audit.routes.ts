import { Router } from "express"

import { AuditController } from "../../controllers/storage/audit.controller"
import { requireAdmin, requireSession } from "../../middlewares/auth.middleware"
import { route } from "../../utils/http-error"

// The engine's audit log, live events and counters: they span everyone, so only for the people who run the server.
// Mounted inside the storage routes, after their sign-in check.
const router = Router()
const admin = [requireSession, requireAdmin] as const

router.get("/server/audit", ...admin, route(AuditController.status))
router.get("/server/audit/records", ...admin, route(AuditController.records))
router.get("/server/audit/verify", ...admin, route(AuditController.verify))
router.get("/server/audit/export", ...admin, route(AuditController.export))
router.get("/server/audit/bundle", ...admin, route(AuditController.bundle))
router.get("/server/audit/key", ...admin, route(AuditController.key))
router.patch(
  "/server/audit/retention",
  ...admin,
  route(AuditController.setRetention)
)
router.get("/server/live", ...admin, route(AuditController.live))
router.get("/server/metrics", ...admin, route(AuditController.metrics))

export default router
