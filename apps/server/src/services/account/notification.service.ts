// services/account/notification.service.ts

import { db, type NotificationType } from "@repo/database"
import { notFound } from "../../utils/http-error"
import { emitToUser } from "../../sockets/ws-server"

const LIMIT = 30

export class NotificationService {
  static async list(userId: string) {
    const [items, unread] = await Promise.all([
      db.notification.findMany({
        where: { userId },
        orderBy: { createdAt: "desc" },
        take: LIMIT,
        select: {
          id: true,
          type: true,
          title: true,
          message: true,
          actionUrl: true,
          isRead: true,
          createdAt: true,
        },
      }),
      db.notification.count({ where: { userId, isRead: false } }),
    ])
    return { items, unread }
  }

  static async create(
    userId: string,
    input: {
      type: NotificationType
      title: string
      message: string
      actionUrl?: string
      data?: object
    }
  ) {
    const { data, ...rest } = input
    const item = await db.notification.create({
      data: { userId, ...rest, data, sentAt: new Date() },
    })
    emitToUser(userId, "notification", {
      id: item.id,
      title: item.title,
      message: item.message,
      actionUrl: item.actionUrl,
    })
    return item
  }

  static async read(userId: string, id: string) {
    const { count } = await db.notification.updateMany({
      where: { id, userId },
      data: { isRead: true, readAt: new Date() },
    })
    if (!count) throw notFound("Notification")
  }

  static async readAll(userId: string) {
    await db.notification.updateMany({
      where: { userId, isRead: false },
      data: { isRead: true, readAt: new Date() },
    })
  }
}
