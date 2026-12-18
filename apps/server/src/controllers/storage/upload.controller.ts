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
