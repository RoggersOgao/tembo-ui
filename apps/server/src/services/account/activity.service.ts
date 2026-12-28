// services/account/activity.service.ts
//
// What happened in an account: who made, changed or removed what, and from where. Written by the controllers after the
// work is done; the address and browser come from @intellisirn/request-metadata.

import type { Request } from "express"
import { db, Prisma } from "@repo/database"
import { logger } from "@intellisirn/logger"
import { getMetadata } from "@intellisirn/request-metadata"

export type Action =
  | "bucket.create"
  | "bucket.update"
  | "bucket.empty"
  | "bucket.delete"
  | "object.upload"
  | "object.download"
  | "object.share"
  | "object.delete"
  | "object.rename"
  | "object.transaction"
  | "object.move"
  | "folder.rename"
  | "object.restore"
  | "object.purge"
  | "folder.create"
  | "object.storage-class"
  | "object.unarchive"
  | "kms.create"
  | "kms.update"
  | "remote.create"
  | "remote.delete"
  | "cluster.member"
  | "cluster.repair"
  | "cluster.erasure"
  | "key.create"
  | "key.revoke"
  | "backup.create"
  | "backup.restore"
  | "backup.delete"
  | "snapshot.create"
  | "snapshot.delete"
  | "snapshot.restore"
  | "snapshot.schedule"
  | "audit.retention"
  | "audit.export"
  | "audit.bundle"
  | "limits.update"
  | "limits.reset"

export interface ActivityQuery {
  page: number
  limit: number
  search?: string
  entityType?: string
  entityId?: string
  days?: number
  sortOrder?: "asc" | "desc"
}

export class ActivityService {
  /** Never fails the request it describes: a missing line of history is better than a failed upload. */
  static async record(
    req: Request,
    action: Action,
    entity: {
      type: "bucket" | "object" | "key" | "kms-key" | "server" | "tenant"
      id?: string
      name: string
      bucketId?: string
    },
    details: Record<string, string | number | boolean> = {}
  ): Promise<void> {
    const seen = getMetadata(req as never)
    try {
      await db.auditLog.create({
        data: {
          userId: req.user!.id,
          action,
          entityType: entity.type,
          entityId: entity.bucketId ?? entity.id ?? null,
          metadata: { name: entity.name, via: req.user!.via, ...details },
          ipAddress: seen?.network.ipAddress ?? req.ip ?? null,
          userAgent:
            [seen?.userAgent.browser.name, seen?.userAgent.os.name]
              .filter(Boolean)
              .join(" on ") || null,
          requestId:
            (req.headers["x-request-id"] as string | undefined) ?? null,
        },
      })
    } catch (error) {
      logger.error("[activity] could not be written", {
        action,
        error: error instanceof Error ? error.message : error,
      })
    }
  }

  /** The same for a change made through the engine's S3 API, where there is no request of ours to describe. */
  static async recordS3(
    userId: string,
    action: Action,
    entity: { type: "bucket" | "object"; id: string; name: string },
    details: Record<string, string | number | boolean> = {}
  ): Promise<void> {
    try {
      await db.auditLog.create({
        data: {
          userId,
          action,
          entityType: entity.type,
          entityId: entity.id,
          metadata: { name: entity.name, via: "s3", ...details },
        },
      })
    } catch (error) {
      logger.error("[activity] could not be written", {
        action,
        error: error instanceof Error ? error.message : error,
      })
    }
  }

  static async list(
    userId: string,
    {
      page,
      limit,
      search,
      entityType,
      entityId,
      days,
      sortOrder = "desc",
    }: ActivityQuery
  ) {
    const where: Prisma.AuditLogWhereInput = {
      userId,
      ...(entityType && { entityType }),
      ...(entityId && { entityId }),
      ...(days && {
        createdAt: { gte: new Date(Date.now() - days * 86_400_000) },
      }),
      ...(search && {
        OR: [
          { action: { contains: search, mode: "insensitive" } },
          { metadata: { path: ["name"], string_contains: search } },
          { ipAddress: { contains: search } },
        ],
      }),
    }
    const [rows, total] = await Promise.all([
      db.auditLog.findMany({
        where,
        orderBy: [{ createdAt: sortOrder }, { id: sortOrder }],
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          action: true,
          entityType: true,
          entityId: true,
          metadata: true,
          ipAddress: true,
          userAgent: true,
          createdAt: true,
        },
      }),
      db.auditLog.count({ where }),
    ])
    return { rows, total }
  }
}
