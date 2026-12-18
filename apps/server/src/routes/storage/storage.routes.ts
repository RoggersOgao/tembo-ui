import express, { Router } from 'express';

import { BackupController } from '../../controllers/storage/backup.controller';
import { BucketController } from '../../controllers/storage/bucket.controller';
import { ObjectController } from '../../controllers/storage/object.controller';
import { ServerController } from '../../controllers/storage/server.controller';
import { UploadController } from '../../controllers/storage/upload.controller';
import { authMiddleware, requireScope, requireSession } from '../../middlewares/auth.middleware';
import { createRateLimit, generalRateLimit, uploadRateLimit } from '../../middlewares/rate-limit.middleware';
import { CHUNK } from '../../services/storage/upload.service';
import { route } from '../../utils/http-error';

const router = Router();
router.use(authMiddleware);

// ── Uploads ───────────────────────────────────────────────────────────────────
// Pieces have a limit of their own, and come before the general one
const piece = express.raw({ type: 'application/octet-stream', limit: CHUNK });
router.put('/uploads/:uploadId/chunks/:number', uploadRateLimit, requireScope('object:write'), piece, route(UploadController.receive));

router.get('/uploads', uploadRateLimit, requireScope('object:write'), route(UploadController.unfinished));
router.get('/uploads/:uploadId', uploadRateLimit, requireScope('object:write'), route(UploadController.get));
router.post('/uploads/:uploadId/complete', uploadRateLimit, requireScope('object:write'), route(UploadController.finish));
router.delete('/uploads/:uploadId', uploadRateLimit, requireScope('object:write'), route(UploadController.cancel));
router.put('/buckets/:bucketId/files/batch', uploadRateLimit, requireScope('object:write'), express.raw({ type: 'application/octet-stream', limit: CHUNK + 1024 * 1024 }), route(UploadController.batch));
router.put('/buckets/:bucketId/files', uploadRateLimit, requireScope('object:write'), piece, route(UploadController.whole));
router.post('/buckets/:bucketId/uploads', uploadRateLimit, requireScope('object:write'), route(UploadController.start));

router.use(generalRateLimit);

// ── Buckets ───────────────────────────────────────────────────────────────────
router.get('/overview', requireScope('bucket:read'), route(BucketController.overview));
router.get('/buckets', requireScope('bucket:read'), route(BucketController.list));
router.post('/buckets', requireScope('bucket:write'), createRateLimit, route(BucketController.create));
router.get('/buckets/:bucketId', requireScope('bucket:read'), route(BucketController.get));
router.patch('/buckets/:bucketId', requireScope('bucket:write'), route(BucketController.update));
router.get('/buckets/:bucketId/settings', requireScope('bucket:read'), route(BucketController.settings));
router.patch('/buckets/:bucketId/settings', requireScope('bucket:write'), route(BucketController.changeSettings));
router.post('/buckets/:bucketId/empty', requireScope('bucket:write'), route(BucketController.empty));
router.delete('/buckets/:bucketId', requireScope('bucket:write'), route(BucketController.remove));

// ── Files ─────────────────────────────────────────────────────────────────────
// A key travels in the query: it may hold slashes and anything else an address would read as something else
router.get('/buckets/:bucketId/objects', requireScope('object:read'), route(ObjectController.list));
router.get('/buckets/:bucketId/objects/sizes', requireScope('object:read'), route(ObjectController.sizes));
router.get('/buckets/:bucketId/objects/details', requireScope('object:read'), route(ObjectController.details));
router.get('/buckets/:bucketId/objects/versions', requireScope('object:read'), route(ObjectController.versions));
router.get('/buckets/:bucketId/objects/deleted', requireScope('object:read'), route(ObjectController.deleted));
router.post('/buckets/:bucketId/objects/restore', requireScope('object:write'), route(ObjectController.restore));
router.post('/buckets/:bucketId/objects/deleted/empty', requireScope('object:write'), route(ObjectController.emptyDeleted));
router.post('/buckets/:bucketId/objects/purge', requireScope('object:write'), route(ObjectController.purge));
router.post('/buckets/:bucketId/objects/storage-class', requireScope('object:write'), route(ObjectController.storageClass));
router.post('/buckets/:bucketId/objects/unarchive', requireScope('object:write'), route(ObjectController.unarchive));
router.post('/buckets/:bucketId/objects/rename', requireScope('object:write'), route(ObjectController.rename));
router.get('/buckets/:bucketId/objects/content', requireScope('object:read'), route(ObjectController.content));
router.get('/buckets/:bucketId/objects/thumbnail', requireScope('object:read'), route(ObjectController.thumbnail));
router.get('/buckets/:bucketId/previews', requireScope('object:read'), route(ObjectController.previews));
router.post('/buckets/:bucketId/objects/link', requireScope('object:read'), route(ObjectController.link));
router.post('/buckets/:bucketId/objects/delete', requireScope('object:write'), route(ObjectController.remove));
router.post('/buckets/:bucketId/folders', requireScope('object:write'), route(ObjectController.createFolder));

// ── The server as a whole ─────────────────────────────────────────────────────
router.get('/backups', requireScope('bucket:read'), route(BackupController.list));
router.post('/backups', requireSession, route(BackupController.create));
router.get('/backups/:backupId', requireScope('bucket:read'), route(BackupController.get));
router.get('/backups/:backupId/files', requireScope('bucket:read'), route(BackupController.files));
router.post('/backups/:backupId/restore', requireSession, route(BackupController.restore));
router.delete('/backups/:backupId', requireSession, route(BackupController.remove));
router.get('/buckets/:bucketId/backup-schedule', requireScope('bucket:read'), route(BackupController.schedule));
router.patch('/buckets/:bucketId/backup-schedule', requireSession, route(BackupController.setSchedule));
router.get('/server/health', requireScope('bucket:read'), route(ServerController.health));
router.post('/server/integrity', requireSession, route(ServerController.startIntegrityCheck));
router.get('/kms-keys', requireScope('bucket:read'), route(ServerController.kmsKeys));
router.post('/kms-keys', requireSession, route(ServerController.createKmsKey));
router.patch('/kms-keys/:keyId', requireSession, route(ServerController.enableKmsKey));
router.get('/servers', requireScope('bucket:read'), route(ServerController.remotes));
router.post('/servers', requireSession, route(ServerController.addRemote));
router.delete('/servers/:name', requireSession, route(ServerController.removeRemote));

export default router;
