// utils/s3-secret.ts
//
// The secret half of an S3 key. S3 requests are signed, so checking one takes the secret itself: it is kept encrypted
// (AES-256-GCM) and not hashed like the tokens. The key id is bound in, so a secret copied to another row does not open.

import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  randomInt,
} from "crypto"

import { ENV } from "../config/config"

const key = () => Buffer.from(ENV.S3_SECRETS_KEY, "hex")
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"

/** Twenty characters, like the ones S3 tools expect. Not secret. */
export const newAccessKeyId = () =>
  `TEMBO${Array.from({ length: 15 }, () => LETTERS[randomInt(LETTERS.length)]).join("")}`
/** Forty characters. Letters and digits only: a secret with a slash or plus in it gets broken by half the places it is pasted. */
export function newSecret(): string {
  for (;;) {
    const secret = randomBytes(48).toString("base64").replace(/[+/=]/g, "")
    if (secret.length >= 40) return secret.slice(0, 40)
  }
}

export function encryptSecret(secret: string, accessKeyId: string): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", key(), iv).setAAD(
    Buffer.from(accessKeyId)
  )
  const sealed = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()])
  return [
    "v1",
    iv.toString("base64url"),
    cipher.getAuthTag().toString("base64url"),
    sealed.toString("base64url"),
  ].join(".")
}

export function decryptSecret(stored: string, accessKeyId: string): string {
  const [version, iv, tag, sealed] = stored.split(".")
  if (version !== "v1" || !iv || !tag || !sealed)
    throw new Error("An S3 secret in the database has an unknown form")
  const decipher = createDecipheriv(
    "aes-256-gcm",
    key(),
    Buffer.from(iv, "base64url")
  ).setAAD(Buffer.from(accessKeyId))
  decipher.setAuthTag(Buffer.from(tag, "base64url"))
  return Buffer.concat([
    decipher.update(Buffer.from(sealed, "base64url")),
    decipher.final(),
  ]).toString("utf8")
}

/** The key AWS Signature V4 signs with on one day in one region. It is what the engine gets instead of the secret. */
export const signingKey = (
  secret: string,
  date: string,
  region: string
): string =>
  [date, region, "s3", "aws4_request"]
    .reduce<Buffer>(
      (k, part) => createHmac("sha256", k).update(part).digest(),
      Buffer.from(`AWS4${secret}`)
    )
    .toString("hex")
