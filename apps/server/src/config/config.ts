// config/env.ts
import dotenv from "dotenv"
import path from "path"
import { fileURLToPath } from "url"

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

dotenv.config({
  path: path.resolve(__dirname, "../../.env"),
})

export const ENV = {
  // Intellisirn: who is signed in. The server asks it about every new access token (see auth.middleware.ts)
  INTELLISIRN_AUTH_URL: (process.env.INTELLISIRN_AUTH_URL ?? "").replace(
    /\/+$/,
    ""
  ),
  INTELLISIRN_PROJECT_ID: process.env.INTELLISIRN_PROJECT_ID ?? "",
  /** Signs Intellisirn's webhooks (account deleted). Empty: the webhook route is off. */
  INTELLISIRN_WEBHOOK_SECRET: process.env.INTELLISIRN_WEBHOOK_SECRET ?? "",

  // The Tembo storage engine (tembo-s3-server), spoken to over its S3 API
  TEMBO_S3_ENDPOINT: process.env.TEMBO_S3_ENDPOINT ?? "http://localhost:9000",
  // The engine's address as a browser sees it: share links use it. Same as the endpoint when left out.
  TEMBO_S3_PUBLIC_ENDPOINT:
    process.env.TEMBO_S3_PUBLIC_ENDPOINT ||
    process.env.TEMBO_S3_ENDPOINT ||
    "http://localhost:9000",
  TEMBO_S3_REGION: process.env.TEMBO_S3_REGION || "tembo-1",
  TEMBO_S3_ACCESS_KEY: process.env.TEMBO_S3_ACCESS_KEY ?? "",
  TEMBO_S3_SECRET_KEY: process.env.TEMBO_S3_SECRET_KEY ?? "",
  // The S3 keys of people. The engine asks this server whose a key is, over /internal/s3, and both hold the token.
  TEMBO_CONTROL_TOKEN: process.env.TEMBO_CONTROL_TOKEN ?? "",
  // Where thumbnails of files are kept once made. They are made again when missing, so a temporary folder will do.
  TEMBO_THUMBNAIL_DIR: process.env.TEMBO_THUMBNAIL_DIR ?? "",
  // Who may change what holds for the whole server, such as its KMS keys and the servers everybody may copy to.
  TEMBO_ADMIN_EMAILS: (process.env.TEMBO_ADMIN_EMAILS ?? "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean),
  // Encrypts the S3 secrets in the database: 64 hexadecimal characters. Change it and every S3 key stops working.
  S3_SECRETS_KEY: process.env.S3_SECRETS_KEY ?? "",
  // Files travel in pieces of this size. Stay under the engine's TEMBO_S3_MAX_BODY_BYTES (64 MB unless changed).
  UPLOAD_CHUNK_BYTES: Number(process.env.UPLOAD_CHUNK_BYTES || 8 * 1024 * 1024),

  // This server's address as a browser sees it: the socket connects here
  PUBLIC_API_URL: (
    process.env.PUBLIC_API_URL || `http://localhost:${process.env.PORT ?? 5001}`
  ).replace(/\/+$/, ""),
  // The dashboard's address, for links in emails
  FRONTEND_URL: (process.env.FRONTEND_URL || "http://localhost:3000").replace(
    /\/+$/,
    ""
  ),

  // CORS Configuration
  ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS,

  // How the email service signs in to the mail server
  EMAIL_AUTH_METHOD: process.env.EMAIL_AUTH_METHOD,
  // Email Service Configuration
  EMAIL_SERVICE: process.env.EMAIL_SERVICE || "smtp",
  EMAIL_HOST: process.env.EMAIL_HOST || "smtp.gmail.com",
  EMAIL_PORT: parseInt(process.env.EMAIL_PORT || "587"),
  EMAIL_SECURE: process.env.EMAIL_SECURE === "true",
  EMAIL_USER: process.env.EMAIL_USER!,
  EMAIL_PASSWORD: process.env.EMAIL_PASSWORD!,
  EMAIL_FROM: process.env.EMAIL_FROM || process.env.EMAIL_USER,
  GMAIL_REFRESH_TOKEN: process.env.GMAIL_REFRESH_TOKEN,
  // Gmail OAuth2 Configuration (Optional)
  GMAIL_CLIENT_ID: process.env.GMAIL_CLIENT_ID,
  GMAIL_CLIENT_SECRET: process.env.GMAIL_CLIENT_SECRET,
  OAUTH2_TOKEN_FILE: process.env.OAUTH2_TOKEN_FILE,

  // Email Rate Limiting
  RATE_LIMIT_PER_SECOND: parseInt(process.env.RATE_LIMIT_PER_SECOND || "5"),
  RATE_LIMIT_PER_HOUR: parseInt(process.env.RATE_LIMIT_PER_HOUR || "100"),
  RATE_LIMIT_PER_DAY: parseInt(process.env.RATE_LIMIT_PER_DAY || "500"),

  // Email Retry Configuration
  EMAIL_RETRY_ATTEMPTS: parseInt(process.env.EMAIL_RETRY_ATTEMPTS || "3"),
  EMAIL_RETRY_BACKOFF: parseInt(process.env.EMAIL_RETRY_BACKOFF || "1000"),
}

/** Whether people can use their keys with S3 clients. Without the two settings, keys only work on this server's own API. */
export const s3KeysEnabled = () =>
  !!ENV.TEMBO_CONTROL_TOKEN && !!ENV.S3_SECRETS_KEY

/** The settings the server cannot run without. Throws one message that names all of them. */
export function validateConfig(): void {
  const required = [
    "INTELLISIRN_AUTH_URL",
    "INTELLISIRN_PROJECT_ID",
    "TEMBO_S3_ACCESS_KEY",
    "TEMBO_S3_SECRET_KEY",
  ] as const
  const missing: string[] = required.filter((name) => !ENV[name])
  if (!process.env.DATABASE_URL) missing.push("DATABASE_URL")
  if (!!ENV.TEMBO_CONTROL_TOKEN !== !!ENV.S3_SECRETS_KEY)
    missing.push(ENV.S3_SECRETS_KEY ? "TEMBO_CONTROL_TOKEN" : "S3_SECRETS_KEY")
  if (ENV.S3_SECRETS_KEY && !/^[0-9a-f]{64}$/i.test(ENV.S3_SECRETS_KEY))
    throw new Error(
      "S3_SECRETS_KEY must be 64 hexadecimal characters (openssl rand -hex 32)"
    )
  if (ENV.TEMBO_CONTROL_TOKEN && ENV.TEMBO_CONTROL_TOKEN.length < 32)
    throw new Error(
      "TEMBO_CONTROL_TOKEN must have at least 32 characters (openssl rand -hex 32)"
    )
  if (missing.length)
    throw new Error(
      `Missing settings: ${missing.join(", ")}. See apps/server/.env.example.`
    )
}
