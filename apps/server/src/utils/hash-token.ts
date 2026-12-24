import { createHash } from "crypto"

/** Tokens are stored and cached by their hash, never as they are. */
export const hashToken = (token: string) =>
  createHash("sha256").update(token).digest("hex")
