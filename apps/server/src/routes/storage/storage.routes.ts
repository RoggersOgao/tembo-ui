import express, { Router } from 'express';

import { BackupController } from '../../controllers/storage/backup.controller';
import { BucketController } from '../../controllers/storage/bucket.controller';
import { ObjectController } from '../../controllers/storage/object.controller';
import { ServerController } from '../../controllers/storage/server.controller';
import { UploadController } from '../../controllers/storage/upload.controller';
import { authMiddleware, requirePermission as can, requireScope, requireSession } from '../../middlewares/auth.middleware';
import { createRateLimit, generalRateLimit, uploadRateLimit } from '../../middlewares/rate-limit.middleware';
import { CHUNK } from '../../services/storage/upload.service';
import { route } from '../../utils/http-error';

const router = Router();
router.use(authMiddleware);

// ── Uploads ───────────────────────────────────────────────────────────────────
// Pieces have a limit of their own, and come before the general one
const piece = express.raw({ type: 'application/octet-stream', limit: CHUNK });
router.put('/uploads/:uploadId/chunks/:number', uploadRateLimit, requireScope('object:write'), can('files.upload'), piece, route(UploadController.receive));

router.get('/uploads', uploadRateLimit, requireScope('object:write'), can('files.upload'), route(UploadController.unfinished));
router.get('/uploads/:uploadId', uploadRateLimit, requireScope('object:write'), can('files.upload'), route(UploadController.get));
router.post('/uploads/:uploadId/complete', uploadRateLimit, requireScope('object:write'), can('files.upload'), route(UploadController.finish));
router.delete('/uploads/:uploadId', uploadRateLimit, requireScope('object:write'), can('files.upload'), route(UploadController.cancel));
router.put('/buckets/:bucketId/files/batch', uploadRateLimit, requireScope('object:write'), can('files.upload'), express.raw({ type: 'application/octet-stream', limit: CHUNK + 1024 * 1024 }), route(UploadController.batch));
router.put('/buckets/:bucketId/files', uploadRateLimit, requireScope('object:write'), can('files.upload'), piece, route(UploadController.whole));
router.post('/buckets/:bucketId/uploads', uploadRateLimit, requireScope('object:write'), can('files.upload'), route(UploadController.start));

router.use(generalRateLimit);

// ── Buckets ───────────────────────────────────────────────────────────────────
router.get('/overview', requireScope('bucket:read'), can('buckets.view'), route(BucketController.overview));
router.get('/buckets', requireScope('bucket:read'), can('buckets.view'), route(BucketController.list));
router.post('/buckets', requireScope('bucket:write'), can('buckets.create'), createRateLimit, route(BucketController.create));
router.get('/buckets/:bucketId', requireScope('bucket:read'), can('buckets.view'), route(BucketController.get));
router.patch('/buckets/:bucketId', requireScope('bucket:write'), can('buckets.update'), route(BucketController.update));
router.get('/buckets/:bucketId/settings', requireScope('bucket:read'), can('buckets.view'), route(BucketController.settings));
router.patch('/buckets/:bucketId/settings', requireScope('bucket:write'), route(BucketController.changeSettings));
router.post('/buckets/:bucketId/empty', requireScope('bucket:write'), can('buckets.delete'), route(BucketController.empty));
router.delete('/buckets/:bucketId', requireScope('bucket:write'), can('buckets.delete'), route(BucketController.remove));

// ── Files ─────────────────────────────────────────────────────────────────────
// A key travels in the query: it may hold slashes and anything else an address would read as something else
router.get('/buckets/:bucketId/objects', requireScope('object:read'), can('files.view'), route(ObjectController.list));
router.get('/buckets/:bucketId/objects/sizes', requireScope('object:read'), can('files.view'), route(ObjectController.sizes));
router.get('/buckets/:bucketId/objects/details', requireScope('object:read'), can('files.view'), route(ObjectController.details));
router.get('/buckets/:bucketId/objects/versions', requireScope('object:read'), can('files.view'), route(ObjectController.versions));
router.get('/buckets/:bucketId/objects/deleted', requireScope('object:read'), can('files.restore'), route(ObjectController.deleted));
router.post('/buckets/:bucketId/objects/restore', requireScope('object:write'), can('files.restore'), route(ObjectController.restore));
router.post('/buckets/:bucketId/objects/deleted/empty', requireScope('object:write'), can('files.purge'), route(ObjectController.emptyDeleted));
router.post('/buckets/:bucketId/objects/purge', requireScope('object:write'), can('files.purge'), route(ObjectController.purge));
router.post('/buckets/:bucketId/objects/storage-class', requireScope('object:write'), can('files.update'), route(ObjectController.storageClass));
router.post('/buckets/:bucketId/objects/unarchive', requireScope('object:write'), can('files.update'), route(ObjectController.unarchive));
router.post('/buckets/:bucketId/objects/rename', requireScope('object:write'), can('files.update'), route(ObjectController.rename));
router.get('/buckets/:bucketId/objects/content', requireScope('object:read'), can('files.view'), route(ObjectController.content));
router.get('/buckets/:bucketId/objects/thumbnail', requireScope('object:read'), can('files.view'), route(ObjectController.thumbnail));
router.get('/buckets/:bucketId/previews', requireScope('object:read'), can('files.view'), route(ObjectController.previews));
router.post('/buckets/:bucketId/objects/link', requireScope('object:read'), can('files.share'), route(ObjectController.link));
router.post('/buckets/:bucketId/objects/delete', requireScope('object:write'), can('files.delete'), route(ObjectController.remove));
router.post('/buckets/:bucketId/folders', requireScope('object:write'), can('files.upload'), route(ObjectController.createFolder));

// ── The server as a whole ─────────────────────────────────────────────────────
router.get('/backups', requireScope('bucket:read'), can('backups.view'), route(BackupController.list));
router.post('/backups', requireSession, can('backups.create'), route(BackupController.create));
router.get('/backups/:backupId', requireScope('bucket:read'), can('backups.view'), route(BackupController.get));
router.get('/backups/:backupId/files', requireScope('bucket:read'), can('backups.view'), route(BackupController.files));
router.post('/backups/:backupId/restore', requireSession, can('backups.restore'), route(BackupController.restore));
router.delete('/backups/:backupId', requireSession, can('backups.delete'), route(BackupController.remove));
router.get('/buckets/:bucketId/backup-schedule', requireScope('bucket:read'), can('backups.view'), route(BackupController.schedule));
router.patch('/buckets/:bucketId/backup-schedule', requireSession, can('backups.schedule'), route(BackupController.setSchedule));
router.get('/server/health', requireScope('bucket:read'), route(ServerController.health));
router.post('/server/integrity', requireSession, route(ServerController.startIntegrityCheck));
router.get('/kms-keys', requireScope('bucket:read'), can('encryption.view'), route(ServerController.kmsKeys));
router.post('/kms-keys', requireSession, can('encryption.manage'), route(ServerController.createKmsKey));
router.patch('/kms-keys/:keyId', requireSession, can('encryption.manage'), route(ServerController.enableKmsKey));
router.get('/servers', requireScope('bucket:read'), can('replication.view'), route(ServerController.remotes));
router.post('/servers', requireSession, can('replication.manage'), route(ServerController.addRemote));
router.delete('/servers/:name', requireSession, can('replication.manage'), route(ServerController.removeRemote));

export default router;
