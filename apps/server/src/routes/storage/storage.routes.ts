import express, { Router } from "express"

import { BackupController } from "../../controllers/storage/backup.controller"
import { BucketController } from "../../controllers/storage/bucket.controller"
import { ClusterController } from "../../controllers/storage/cluster.controller"
import { LimitsController } from "../../controllers/storage/limits.controller"
import { ObjectController } from "../../controllers/storage/object.controller"
import { ServerController } from "../../controllers/storage/server.controller"
import { SnapshotController } from "../../controllers/storage/snapshot.controller"
import { UploadController } from "../../controllers/storage/upload.controller"
import {
  authMiddleware,
  requireAdmin,
  requirePermission as can,
  requireScope,
  requireSession,
} from "../../middlewares/auth.middleware"
import {
  createRateLimit,
  generalRateLimit,
  uploadRateLimit,
} from "../../middlewares/rate-limit.middleware"
import { system } from "../../services/storage/acting"
import { CHUNK } from "../../services/storage/upload.service"
import { route } from "../../utils/http-error"
import auditRoutes from "./audit.routes"

const router = Router()
router.use(authMiddleware)

// ── Uploads ───────────────────────────────────────────────────────────────────
// Pieces have a limit of their own, and come before the general one
const piece = express.raw({ type: "application/octet-stream", limit: CHUNK })
router.put(
  "/uploads/:uploadId/chunks/:number",
  uploadRateLimit,
  requireScope("object:write"),
  can("files.upload"),
  piece,
  route(UploadController.receive)
)

router.get(
  "/uploads",
  uploadRateLimit,
  requireScope("object:write"),
  can("files.upload"),
  route(UploadController.unfinished)
)
router.get(
  "/uploads/:uploadId",
  uploadRateLimit,
  requireScope("object:write"),
  can("files.upload"),
  route(UploadController.get)
)
router.post(
  "/uploads/:uploadId/complete",
  uploadRateLimit,
  requireScope("object:write"),
  can("files.upload"),
  route(UploadController.finish)
)
router.delete(
  "/uploads/:uploadId",
  uploadRateLimit,
  requireScope("object:write"),
  can("files.upload"),
  route(UploadController.cancel)
)
router.put(
  "/buckets/:bucketId/files/batch",
  uploadRateLimit,
  requireScope("object:write"),
  can("files.upload"),
  express.raw({ type: "application/octet-stream", limit: CHUNK + 1024 * 1024 }),
  route(UploadController.batch)
)
router.put(
  "/buckets/:bucketId/files",
  uploadRateLimit,
  requireScope("object:write"),
  can("files.upload"),
  piece,
  route(UploadController.whole)
)
router.post(
  "/buckets/:bucketId/uploads",
  uploadRateLimit,
  requireScope("object:write"),
  can("files.upload"),
  route(UploadController.start)
)

router.use(generalRateLimit)

// ── Buckets ───────────────────────────────────────────────────────────────────
router.get(
  "/overview",
  requireScope("bucket:read"),
  can("buckets.view"),
  route(BucketController.overview)
)
router.get(
  "/buckets",
  requireScope("bucket:read"),
  can("buckets.view"),
  route(BucketController.list)
)
router.post(
  "/buckets",
  requireScope("bucket:write"),
  can("buckets.create"),
  createRateLimit,
  route(BucketController.create)
)
router.get(
  "/buckets/:bucketId",
  requireScope("bucket:read"),
  can("buckets.view"),
  route(BucketController.get)
)
router.patch(
  "/buckets/:bucketId",
  requireScope("bucket:write"),
  can("buckets.update"),
  route(BucketController.update)
)
router.get(
  "/buckets/:bucketId/settings",
  requireScope("bucket:read"),
  can("buckets.view"),
  route(BucketController.settings)
)
router.patch(
  "/buckets/:bucketId/settings",
  requireScope("bucket:write"),
  route(BucketController.changeSettings)
)
router.post(
  "/buckets/:bucketId/empty",
  requireScope("bucket:write"),
  can("buckets.delete"),
  route(BucketController.empty)
)
router.delete(
  "/buckets/:bucketId",
  requireScope("bucket:write"),
  can("buckets.delete"),
  route(BucketController.remove)
)

// ── Files ─────────────────────────────────────────────────────────────────────
// A key travels in the query: it may hold slashes and anything else an address would read as something else
router.get(
  "/buckets/:bucketId/objects",
  requireScope("object:read"),
  can("files.view"),
  route(ObjectController.list)
)
router.get(
  "/buckets/:bucketId/objects/sizes",
  requireScope("object:read"),
  can("files.view"),
  route(ObjectController.sizes)
)
router.get(
  "/buckets/:bucketId/objects/details",
  requireScope("object:read"),
  can("files.view"),
  route(ObjectController.details)
)
router.get(
  "/buckets/:bucketId/objects/versions",
  requireScope("object:read"),
  can("files.view"),
  route(ObjectController.versions)
)
router.get(
  "/buckets/:bucketId/objects/deleted",
  requireScope("object:read"),
  can("files.restore"),
  route(ObjectController.deleted)
)
router.post(
  "/buckets/:bucketId/objects/restore",
  requireScope("object:write"),
  can("files.restore"),
  route(ObjectController.restore)
)
router.post(
  "/buckets/:bucketId/objects/deleted/empty",
  requireScope("object:write"),
  can("files.purge"),
  route(ObjectController.emptyDeleted)
)
router.post(
  "/buckets/:bucketId/objects/purge",
  requireScope("object:write"),
  can("files.purge"),
  route(ObjectController.purge)
)
router.post(
  "/buckets/:bucketId/objects/storage-class",
  requireScope("object:write"),
  can("files.update"),
  route(ObjectController.storageClass)
)
router.post(
  "/buckets/:bucketId/objects/unarchive",
  requireScope("object:write"),
  can("files.update"),
  route(ObjectController.unarchive)
)
router.post(
  "/buckets/:bucketId/objects/rename",
  requireScope("object:write"),
  can("files.update"),
  route(ObjectController.rename)
)
router.post(
  "/buckets/:bucketId/objects/move",
  requireScope("object:write"),
  can("files.update"),
  route(ObjectController.move)
)
router.post(
  "/buckets/:bucketId/folders/rename",
  requireScope("object:write"),
  can("files.update"),
  route(ObjectController.renameFolder)
)
router.get(
  "/buckets/:bucketId/objects/content",
  requireScope("object:read"),
  can("files.view"),
  route(ObjectController.content)
)
router.get(
  "/buckets/:bucketId/objects/zoom",
  requireScope("object:read"),
  can("files.view"),
  route(ObjectController.zoom)
)
router.get(
  "/buckets/:bucketId/objects/media",
  requireScope("object:read"),
  can("files.view"),
  route(ObjectController.media)
)
router.get(
  "/buckets/:bucketId/objects/stream",
  requireScope("object:read"),
  can("files.view"),
  route(ObjectController.stream)
)
router.get(
  "/buckets/:bucketId/objects/document",
  requireScope("object:read"),
  can("files.view"),
  route(ObjectController.document)
)
router.get(
  "/buckets/:bucketId/objects/thumbnail",
  requireScope("object:read"),
  can("files.view"),
  route(ObjectController.thumbnail)
)
router.get(
  "/buckets/:bucketId/previews",
  requireScope("object:read"),
  can("files.view"),
  route(ObjectController.previews)
)
router.post(
  "/buckets/:bucketId/objects/link",
  requireScope("object:read"),
  can("files.share"),
  route(ObjectController.link)
)
router.post(
  "/buckets/:bucketId/objects/delete",
  requireScope("object:write"),
  can("files.delete"),
  route(ObjectController.remove)
)
router.post(
  "/buckets/:bucketId/folders",
  requireScope("object:write"),
  can("files.upload"),
  route(ObjectController.createFolder)
)

// ── Snapshots ─────────────────────────────────────────────────────────────────
// Who may read a bucket may look at its snapshots; who may change its settings may take, delete and restore them
router.get(
  "/buckets/:bucketId/snapshots",
  requireScope("bucket:read"),
  can("buckets.view"),
  route(SnapshotController.overview)
)
router.post(
  "/buckets/:bucketId/snapshots",
  requireScope("bucket:write"),
  can("buckets.update"),
  route(SnapshotController.create)
)
router.get(
  "/buckets/:bucketId/snapshots/restores",
  requireScope("bucket:read"),
  can("buckets.view"),
  route(SnapshotController.restores)
)
router.delete(
  "/buckets/:bucketId/snapshots/restores/:restoreId",
  requireScope("bucket:write"),
  can("buckets.update"),
  route(SnapshotController.cancelRestore)
)
router.patch(
  "/buckets/:bucketId/snapshots/schedule",
  requireScope("bucket:write"),
  can("buckets.update"),
  route(SnapshotController.setSchedule)
)
router.delete(
  "/buckets/:bucketId/snapshots/schedule",
  requireScope("bucket:write"),
  can("buckets.update"),
  route(SnapshotController.removeSchedule)
)
router.get(
  "/buckets/:bucketId/snapshots/:snapshotId/objects",
  requireScope("object:read"),
  can("files.view"),
  route(SnapshotController.files)
)
router.get(
  "/buckets/:bucketId/snapshots/:snapshotId/objects/content",
  requireScope("object:read"),
  can("files.view"),
  route(SnapshotController.content)
)
router.post(
  "/buckets/:bucketId/snapshots/:snapshotId/restore",
  requireScope("bucket:write"),
  can("buckets.update"),
  route(SnapshotController.restore)
)
router.delete(
  "/buckets/:bucketId/snapshots/:snapshotId",
  requireScope("bucket:write"),
  can("buckets.update"),
  route(SnapshotController.remove)
)

// ── The server as a whole ─────────────────────────────────────────────────────
// Backups are this server's own work, kept in its own bucket: the engine is asked for them with its bare credential.
// A restore writes into the person's bucket, so it is theirs, held to their quota
router.get(
  "/backups",
  requireScope("bucket:read"),
  can("backups.view"),
  route(system(BackupController.list))
)
router.post(
  "/backups",
  requireSession,
  can("backups.create"),
  route(system(BackupController.create))
)
router.get(
  "/backups/:backupId",
  requireScope("bucket:read"),
  can("backups.view"),
  route(system(BackupController.get))
)
router.get(
  "/backups/:backupId/files",
  requireScope("bucket:read"),
  can("backups.view"),
  route(system(BackupController.files))
)
router.post(
  "/backups/:backupId/restore",
  requireSession,
  can("backups.restore"),
  route(BackupController.restore)
)
router.delete(
  "/backups/:backupId",
  requireSession,
  can("backups.delete"),
  route(system(BackupController.remove))
)
router.get(
  "/buckets/:bucketId/backup-schedule",
  requireScope("bucket:read"),
  can("backups.view"),
  route(system(BackupController.schedule))
)
router.patch(
  "/buckets/:bucketId/backup-schedule",
  requireSession,
  can("backups.schedule"),
  route(system(BackupController.setSchedule))
)
router.get(
  "/server/health",
  requireScope("bucket:read"),
  route(ServerController.health)
)
router.post(
  "/server/integrity",
  requireSession,
  route(ServerController.startIntegrityCheck)
)
// The engine's cluster: only for the people who run the server
router.get("/cluster", requireAdmin, route(ClusterController.report))
router.get("/cluster/placement", requireAdmin, route(ClusterController.locate))
router.post("/cluster/repair", requireAdmin, route(ClusterController.repair))
router.post(
  "/cluster/members/:memberId",
  requireAdmin,
  route(ClusterController.setMemberState)
)
router.get("/cluster/erasure", requireAdmin, route(ClusterController.erasure))
router.post(
  "/cluster/erasure/buckets/:bucket",
  requireAdmin,
  route(ClusterController.setBucketPolicy)
)
router.delete(
  "/cluster/erasure/buckets/:bucket",
  requireAdmin,
  route(ClusterController.clearBucketPolicy)
)
router.get(
  "/kms-keys",
  requireScope("bucket:read"),
  can("encryption.view"),
  route(ServerController.kmsKeys)
)
router.post(
  "/kms-keys",
  requireSession,
  can("encryption.manage"),
  route(ServerController.createKmsKey)
)
router.patch(
  "/kms-keys/:keyId",
  requireSession,
  can("encryption.manage"),
  route(ServerController.enableKmsKey)
)
router.get(
  "/servers",
  requireScope("bucket:read"),
  can("replication.view"),
  route(ServerController.remotes)
)
router.post(
  "/servers",
  requireSession,
  can("replication.manage"),
  route(ServerController.addRemote)
)
router.delete(
  "/servers/:name",
  requireSession,
  can("replication.manage"),
  route(ServerController.removeRemote)
)

router.use(auditRoutes)
// ── Limits and quotas (the engine's, per person) ──────────────────────────────
// Listing and changing them is for the people who run the server; anyone may read their own usage
router.get(
  "/limits/mine",
  requireScope("bucket:read"),
  route(LimitsController.mine)
)
router.get("/limits", requireAdmin, route(LimitsController.list))
router.get("/limits/people", requireAdmin, route(LimitsController.people))
router.post(
  "/limits/owners/sync",
  requireAdmin,
  route(LimitsController.syncOwners)
)
router.get("/limits/tenants/:tenant", requireAdmin, route(LimitsController.get))
router.patch(
  "/limits/tenants/:tenant",
  requireAdmin,
  route(LimitsController.change)
)
router.delete(
  "/limits/tenants/:tenant",
  requireAdmin,
  route(LimitsController.reset)
)

export default router
