import rateLimit from 'express-rate-limit';
import { createErrorResponse, ErrorCode } from '@intellisirn/api-utils';

const limited = (message: string) => createErrorResponse(ErrorCode.TOO_MANY_REQUESTS, { message });

/**
 * Counted per person, not per address: the dashboard's requests all come from the Next server. Use it after
 * authMiddleware.
 */
const perPerson = (windowMs: number, max: number, message: string) =>
    rateLimit({
        windowMs,
        max,
        keyGenerator: (req) => req.user?.id ?? req.ip ?? 'unknown',
        message: limited(message),
        standardHeaders: true,
        legacyHeaders: false,
    });

export const generalRateLimit = perPerson(60 * 1000, 300, 'Too many requests. Wait a minute and try again.');
/** Pieces of files: a large upload is many small requests. */
export const uploadRateLimit = perPerson(60 * 1000, 12000, 'You are uploading too quickly. Wait a minute and try again.');
export const createRateLimit = perPerson(60 * 60 * 1000, 60, 'Too many created in the last hour. Try again later.');
/** The public analytics endpoints, which have no signed-in person. */
export const analyticsRateLimit = rateLimit({
    windowMs: 60 * 1000,
    max: 600,
    message: limited('Too many requests'),
    standardHeaders: true,
    legacyHeaders: false,
});
