// sockets/ws-server.ts
//
// Live updates to the dashboard. The session is in a cookie the browser's code cannot read, so a page first asks the
// API for a ticket (a random string, good for one connection within a minute) and connects with that. Every connection
// joins its owner's room and no other: a client cannot ask to listen to somebody else.

import { randomBytes } from 'crypto';
import type { Server as HTTPServer } from 'http';
import { Server as SocketIOServer } from 'socket.io';
import { logger } from '@intellisirn/logger';

import cacheService from '../cache/cache.service';
import { socketCorsOptions } from '../config/cors';

/** Events a page can receive. They say what changed, not what it changed to: the page reads that from the API. */
export interface ServerEvents {
    /** Usage figures, settings or the list of buckets changed. */
    'bucket:changed': { bucketId: string };
    /** Files in a bucket changed. */
    'objects:changed': { bucketId: string };
    /** A bucket being emptied. */
    'bucket:emptying': { bucketId: string; deleted: number; done: boolean; locked?: number; failed?: boolean };
    notification: { id: string; title: string; message: string; actionUrl: string | null };
}

const TICKET_SECONDS = 60;
const ticketKey = (ticket: string) => `socket:ticket:${ticket}`;
const roomOf = (userId: string) => `user:${userId}`;

let io: SocketIOServer | null = null;

export async function createSocketTicket(userId: string): Promise<string> {
    const ticket = randomBytes(24).toString('base64url');
    await cacheService.set(ticketKey(ticket), { userId }, TICKET_SECONDS);
    return ticket;
}

export function initializeSocket(httpServer: HTTPServer): SocketIOServer {
    if (io) return io;
    io = new SocketIOServer(httpServer, { cors: socketCorsOptions, pingInterval: 25_000, pingTimeout: 60_000 });

    io.use(async (socket, next) => {
        try {
            const ticket = socket.handshake.auth?.ticket;
            const known = typeof ticket === 'string' ? await cacheService.get<{ userId: string }>(ticketKey(ticket)) : null;
            if (!known) return next(new Error('unauthorized'));
            await cacheService.delete(ticketKey(ticket));
            socket.data.userId = known.userId;
            next();
        } catch (error) {
            logger.error('[Socket.IO] could not check a ticket', { error: error instanceof Error ? error.message : error });
            next(new Error('unavailable'));
        }
    });

    io.on('connection', (socket) => {
        void socket.join(roomOf(socket.data.userId));
        logger.debug('[Socket.IO] connected', { socketId: socket.id, userId: socket.data.userId });
        socket.on('disconnect', (reason) => logger.debug('[Socket.IO] disconnected', { socketId: socket.id, reason }));
    });

    logger.info('[Socket.IO] Server initialized successfully');
    return io;
}

/** Sends to every open page of one person. Does nothing when nobody is listening. */
export function emitToUser<E extends keyof ServerEvents>(userId: string, event: E, data: ServerEvents[E]): void {
    io?.to(roomOf(userId)).emit(event as string, data);
}

export async function getConnectedCount(): Promise<number> {
    return io ? (await io.fetchSockets()).length : 0;
}

export async function closeSocket(): Promise<void> {
    if (!io) return;
    await io.close();
    io = null;
}
