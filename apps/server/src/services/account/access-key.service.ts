// services/account/access-key.service.ts
//
// Access keys: let a script or an app use an account's storage without a person signing in. One key is two things:
//   - a token (`tembo_…`) for this server's own API, of which only the hash is kept,
//   - an access key ID and secret for the engine's S3 API, for AWS SDKs and every other S3 client.
// Both are shown once, do what the key's permissions say, and end together when it is revoked.

import { randomBytes } from "crypto"
import { db } from "@repo/database"
import { logger } from "@intellisirn/logger"
import { s3KeysEnabled } from "../../config/config"
import type { AuthUser } from "../../middlewares/auth.middleware"
import { hashToken } from "../../utils/hash-token"
import { badRequest, notFound } from "../../utils/http-error"
import {
  decryptSecret,
  encryptSecret,
  newAccessKeyId,
  newSecret,
  signingKey,
} from "../../utils/s3-secret"

export const KEY_PREFIX = "tembo_"
export const SCOPES = [
  "bucket:read",
  "bucket:write",
  "object:read",
  "object:write",
] as const
export type Scope = (typeof SCOPES)[number]

const MAX_KEYS = 25
/** Writing "last used" on every request would be a write per request: once a minute is enough. */
const LAST_USED_EVERY_MS = 60_000

const PUBLIC = {
  id: true,
  name: true,
  keyPrefix: true,
  s3AccessKeyId: true,
  scopes: true,
  expiresAt: true,
  lastUsedAt: true,
  createdAt: true,
} as const

export class AccessKeyService {
  static list(userId: string) {
    return db.apiKey.findMany({
      where: { userId, isActive: true },
      select: PUBLIC,
      orderBy: { createdAt: "desc" },
    })
  }

  static async create(
    userId: string,
    input: { name: string; scopes: unknown[]; expiresInDays?: number }
  ) {
    const scopes = [...new Set(input.scopes)].filter((s): s is Scope =>
      SCOPES.includes(s as Scope)
    )
    if (!scopes.length || scopes.length !== new Set(input.scopes).size)
      throw badRequest("Choose at least one permission", "scopes")
    if (
      (await db.apiKey.count({ where: { userId, isActive: true } })) >= MAX_KEYS
    ) {
      throw badRequest(
        `You can have up to ${MAX_KEYS} access keys. Revoke one you no longer use.`
      )
    }

    const s3 = s3KeysEnabled()
      ? { accessKeyId: newAccessKeyId(), secretAccessKey: newSecret() }
      : null
    const secret = KEY_PREFIX + randomBytes(32).toString("base64url")
    const key = await db.apiKey.create({
      data: {
        userId,
        name: input.name.trim(),
        keyHash: hashToken(secret),
        keyPrefix: secret.slice(0, KEY_PREFIX.length + 6),
        s3AccessKeyId: s3?.accessKeyId,
        s3SecretCipher: s3 && encryptSecret(s3.secretAccessKey, s3.accessKeyId),
        scopes,
        expiresAt: input.expiresInDays
          ? new Date(Date.now() + input.expiresInDays * 86_400_000)
          : null,
      },
      select: PUBLIC,
    })
    return { key, secret, s3 }
  }

  static async revoke(userId: string, id: string) {
    const key = await db.apiKey.findFirst({
      where: { id, userId, isActive: true },
      select: { id: true, name: true },
    })
    if (!key) throw notFound("Access key")
    await db.apiKey.update({
      where: { id },
      data: { isActive: false, s3SecretCipher: null },
    })
    return key
  }

  /** The owner of a key, by its hash, or null when it is unknown, revoked or expired. */
  static async verify(keyHash: string): Promise<AuthUser | null> {
    const key = await db.apiKey.findUnique({
      where: { keyHash },
      include: { user: { select: { id: true, email: true, name: true } } },
    })
    if (!key?.isActive || (key.expiresAt && key.expiresAt <= new Date()))
      return null

    this.used(key)
    return { ...key.user, via: "key", scopes: key.scopes }
  }

  /** What the engine needs to check an S3 signature made on this day, or null when the key does not work. */
  static async signingKey(accessKeyId: string, date: string, region: string) {
    const key = await db.apiKey.findUnique({
      where: { s3AccessKeyId: accessKeyId },
    })
    if (
      !key?.isActive ||
      !key.s3SecretCipher ||
      (key.expiresAt && key.expiresAt <= new Date())
    )
      return null
    this.used(key)
    return {
      signingKey: signingKey(
        decryptSecret(key.s3SecretCipher, accessKeyId),
        date,
        region
      ),
      userId: key.userId,
      scopes: key.scopes,
      expiresAt: key.expiresAt,
    }
  }

  private static used(key: { id: string; lastUsedAt: Date | null }): void {
    if (
      key.lastUsedAt &&
      Date.now() - key.lastUsedAt.getTime() <= LAST_USED_EVERY_MS
    )
      return
    db.apiKey
      .update({ where: { id: key.id }, data: { lastUsedAt: new Date() } })
      .catch((error) =>
        logger.warn("[access-key] could not record last use", {
          error: error instanceof Error ? error.message : error,
        })
      )
  }
}
