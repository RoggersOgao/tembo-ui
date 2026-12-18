import type { Request, Response } from 'express';
import { createSuccessResponse } from '@repo/api-utils';

import { ActivityService } from '../../services/account/activity.service';
import { UploadService } from '../../services/storage/upload.service';
import { badRequest } from '../../utils/http-error';
import { param } from '../../utils/param';
import { checkBody } from '../../utils/validate';

export class UploadController {
    static start = async (req: Request, res: Response) => {
        const input = await checkBody<{ key: string; size: number; contentType?: string }>(req, {
            key: 'required|string|max:1024',
            size: 'required|number|integer|min:0',
            contentType: 'optional|string|max:200',
        });
        res.status(201).json(createSuccessResponse(await UploadService.start(req.user!.id, param(req, 'bucketId'), input)));
    };

    /** A small file whole: PUT /buckets/:bucketId/files?key=…&type=…, the bytes as the body. */
    static whole = async (req: Request, res: Response) => {
        // An empty file has no body for the parser to read
        const body = Buffer.isBuffer(req.body) ? req.body : req.headers['content-length'] === '0' ? Buffer.alloc(0) : null;
        if (!body) throw badRequest('Send the file as application/octet-stream');
        const key = typeof req.query.key === 'string' ? req.query.key : '';
        if (!key || key.length > 1024) throw badRequest('Say which file this is', 'key');
        const type = typeof req.query.type === 'string' && req.query.type.length <= 200 ? req.query.type : undefined;
        const file = await UploadService.whole(req.user!.id, param(req, 'bucketId'), { key, contentType: type }, body);
        await ActivityService.record(req, 'object.upload', { type: 'object', name: file.key, bucketId: file.bucketId }, { size: file.size });
        res.status(201).json(createSuccessResponse(file, 'Uploaded'));
    };

    static unfinished = async (req: Request, res: Response) => {
        res.json(createSuccessResponse(await UploadService.unfinished(req.user!.id)));
    };

    static get = async (req: Request, res: Response) => {
        res.json(createSuccessResponse(await UploadService.get(req.user!.id, param(req, 'uploadId'))));
    };

    static receive = async (req: Request, res: Response) => {
        if (!Buffer.isBuffer(req.body)) throw badRequest('Send the piece as application/octet-stream');
        await UploadService.receive(req.user!.id, param(req, 'uploadId'), Number(param(req, 'number')), req.body);
        res.json(createSuccessResponse({ received: true }));
    };

    static finish = async (req: Request, res: Response) => {
        const upload = await UploadService.finish(req.user!.id, param(req, 'uploadId'));
        await ActivityService.record(req, 'object.upload', { type: 'object', name: upload.key, bucketId: upload.bucketId }, { size: upload.size });
        res.json(createSuccessResponse(upload, 'Uploaded'));
    };

    static cancel = async (req: Request, res: Response) => {
        await UploadService.cancel(req.user!.id, param(req, 'uploadId'));
        res.json(createSuccessResponse({ cancelled: true }));
    };
}
