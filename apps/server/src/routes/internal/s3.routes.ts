import { timingSafeEqual } from 'crypto';
import { Router, type RequestHandler } from 'express';

import { ENV, s3KeysEnabled } from '../../config/config';
import { S3Controller } from '../../controllers/internal/s3.controller';
import { hashToken } from '../../utils/hash-token';
import { route } from '../../utils/http-error';

// Questions from the storage engine about people's S3 keys (tembo: crates/tembo-s3-api/src/control.rs). Nobody else has
// the token, and a proxy in front of this server should not pass /internal on at all.
const onlyTheEngine: RequestHandler = (req, res, next) => {
    const token = req.headers['x-tembo-control-token'];
    const same = typeof token === 'string' && timingSafeEqual(Buffer.from(hashToken(token)), Buffer.from(hashToken(ENV.TEMBO_CONTROL_TOKEN)));
    if (s3KeysEnabled() && same) return next();
    res.status(404).end();
};

const router = Router();
router.use(onlyTheEngine);

router.post('/key', route(S3Controller.key));
router.post('/access', route(S3Controller.access));
router.post('/buckets/list', route(S3Controller.listBuckets));
router.post('/buckets/create', route(S3Controller.createBucket));
router.post('/buckets/delete', route(S3Controller.deleteBucket));
router.post('/changed', route(S3Controller.changed));

export default router;
