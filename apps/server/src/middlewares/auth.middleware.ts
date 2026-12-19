// middlewares/auth.middleware.ts
//
// Who is asking. Sign-in itself lives on Intellisirn: this server keeps no passwords and issues no sessions. A request
// carries one of two bearer tokens:
//
//   - an Intellisirn access token, sent by the dashboard. Intellisirn is asked whose it is, and the answer is kept in
//     the cache for half a minute, so a page that makes ten requests asks once. That is also the longest a signed-out
//     session can still be used here.
//   - a Tembo access key (`tembo_…`), made on the Access keys page for scripts. Only its hash is stored, and it can do
//     no more than its scopes say.

import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { ErrorCode } from '@intellisirn/api-utils';
import { logger, updateLogContext } from '@intellisirn/logger';

import cacheService from '../cache/cache.service';
import { ENV } from '../config/config';
import { AccessKeyService, KEY_PREFIX, type Scope } from '../services/account/access-key.service';
import { AccountService } from '../services/account/account.service';
import { hashToken } from '../utils/hash-token';
import { HttpError, sendError } from '../utils/http-error';

export interface AuthUser {
    id: string;
    email: string | null;
    name: string | null;
    /** How the request signed in. A key has `scopes`; a session may do everything. */
    via: 'session' | 'key';
    scopes?: string[];
    /** The person's role on Intellisirn (`SUPER_ADMIN` for the developer who owns the project). Sessions only. */
    role?: string;
}

declare global {
    // eslint-disable-next-line @typescript-eslint/no-namespace
    namespace Express {
        interface Request {
            user?: AuthUser;
        }
    }
}

const CACHE_SECONDS = 30;
const VERIFY_TIMEOUT_MS = 8000;

/** The person behind an Intellisirn access token, or null when Intellisirn does not accept it. */
async function verifySession(token: string): Promise<AuthUser | null> {
    const cacheKey = `auth:session:${hashToken(token)}`;
    const known = await cacheService.get<AuthUser>(cacheKey);
    if (known) return known;

    let response: globalThis.Response;
    try {
        response = await fetch(`${ENV.INTELLISIRN_AUTH_URL}/user/profile`, {
            headers: {
                Accept: 'application/json',
                Authorization: `Bearer ${token}`,
                'X-Project-Id': ENV.INTELLISIRN_PROJECT_ID,
            },
            signal: AbortSignal.timeout(VERIFY_TIMEOUT_MS),
        });
    } catch (error) {
        logger.error('[auth] Intellisirn could not be reached', { error: error instanceof Error ? error.message : error });
        throw new HttpError(ErrorCode.SERVICE_UNAVAILABLE, 'Sign-in could not be checked right now. Please try again.');
    }
    // "No" and "I don't know" are different answers: only the first one ends the session
    if (response.status >= 500 || response.status === 429) {
        throw new HttpError(ErrorCode.SERVICE_UNAVAILABLE, 'Sign-in could not be checked right now. Please try again.');
    }
    if (!response.ok) return null;

    const body = (await response.json().catch(() => null)) as { data?: { user?: { id?: string; email?: string; name?: string | null; role?: string } } } | null;
    const person = body?.data?.user;
    if (!person?.id) return null;

    const user: AuthUser = { id: person.id, email: person.email ?? null, name: person.name ?? null, via: 'session', role: person.role };
    await AccountService.remember(user);
    await cacheService.set(cacheKey, user, CACHE_SECONDS);
    return user;
}

export const authMiddleware: RequestHandler = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const header = req.headers.authorization;
        const token = header?.startsWith('Bearer ') ? header.slice(7).trim() : '';
        if (!token) throw new HttpError(ErrorCode.UNAUTHORIZED, 'Sign in to continue');

        const user = token.startsWith(KEY_PREFIX) ? await AccessKeyService.verify(hashToken(token)) : await verifySession(token);
        if (!user) throw new HttpError(ErrorCode.UNAUTHORIZED, 'Your session has ended. Please sign in again.');

        req.user = user;
        updateLogContext({ userId: user.id });
        next();
    } catch (error) {
        if (error instanceof HttpError) return sendError(res, error);
        next(error);
    }
};

/** What an access key must be allowed to do. A signed-in person passes. */
export const requireScope =
    (scope: Scope): RequestHandler =>
    (req, res, next) => {
        if (req.user?.via === 'session' || req.user?.scopes?.includes(scope)) return next();
        sendError(res, new HttpError(ErrorCode.FORBIDDEN, `This access key is missing the "${scope}" permission`));
    };

/**
 * Whether this person runs the server, signed in themselves (never with an access key): a super admin on Intellisirn
 * (the developer who owns the project is one by default), or an email listed in TEMBO_ADMIN_EMAILS.
 */
export const isAdmin = (user: AuthUser | undefined) =>
    user?.via === 'session' && (user.role === 'SUPER_ADMIN' || (!!user.email && ENV.TEMBO_ADMIN_EMAILS.includes(user.email.toLowerCase())));

/** For what holds for the whole server. */
export const requireAdmin: RequestHandler = (req, res, next) => {
    if (isAdmin(req.user)) return next();
    sendError(res, new HttpError(ErrorCode.FORBIDDEN, 'Only the people who run this server can change this.'));
};

/** For what only a person may do, such as making more access keys. */
export const requireSession: RequestHandler = (req, res, next) => {
    if (req.user?.via === 'session') return next();
    sendError(res, new HttpError(ErrorCode.FORBIDDEN, 'Access keys cannot be used here. Sign in to the dashboard.'));
};
