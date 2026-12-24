// services/account/account.service.ts
//
// The copy of a person this database needs: buckets, uploads and activity belong to a row in `users`. The account
// itself (password, email, devices, two-factor) is Intellisirn's, and is copied here when the person shows up.

import { db } from "@repo/database"
import { logger } from "@intellisirn/logger"

export class AccountService {
  static async remember({
    id,
    email,
    name,
  }: {
    id: string
    email: string | null
    name: string | null
  }): Promise<void> {
    await db
      .$transaction(async (tx) => {
        // An address belongs to one person at a time. If somebody here still holds it from an earlier account, it has moved.
        if (email)
          await tx.user.updateMany({
            where: { email, NOT: { id } },
            data: { email: null },
          })
        await tx.user.upsert({
          where: { id },
          update: { email, name, lastActiveAt: new Date() },
          create: { id, email, name, lastActiveAt: new Date() },
        })
      })
      .catch(async (error) => {
        // Two first requests at once can both try to create the row. The second one finds it there.
        const exists = await db.user.findUnique({
          where: { id },
          select: { id: true },
        })
        if (!exists) throw error
        logger.debug("[account] row was created by another request", {
          userId: id,
        })
      })
  }
}
