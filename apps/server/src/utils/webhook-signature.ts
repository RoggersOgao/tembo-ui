import { createHmac, timingSafeEqual } from "crypto"

const TOLERANCE_SECONDS = 300

/** Whether the body was signed with our secret, within the last five minutes. */
export function validSignature(
  secret: string,
  timestamp: string | undefined,
  signature: string | undefined,
  body: Buffer,
  now = Date.now()
): boolean {
  const seconds = Number(timestamp)
  if (
    !timestamp ||
    !signature ||
    !Number.isFinite(seconds) ||
    Math.abs(now / 1000 - seconds) > TOLERANCE_SECONDS
  )
    return false
  const expected = Buffer.from(
    `v1=${createHmac("sha256", secret).update(`${timestamp}.`).update(body).digest("hex")}`
  )
  const given = Buffer.from(signature)
  return expected.length === given.length && timingSafeEqual(expected, given)
}
