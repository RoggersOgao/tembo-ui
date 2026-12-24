const UNITS = ["B", "KB", "MB", "GB", "TB", "PB"]

/** 1536 → "1.5 KB" */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B"
  let power = Math.min(Math.floor(Math.log2(bytes) / 10), UNITS.length - 1)
  let value = bytes / 1024 ** power
  // 1023.96 would be written "1024 KB"
  if (Number(value.toFixed(1)) >= 1024 && power < UNITS.length - 1)
    value = bytes / 1024 ** ++power
  return `${Number(value.toFixed(value < 100 && power > 0 ? 1 : 0))} ${UNITS[power]}`
}

export const formatNumber = (n: number) => n.toLocaleString("en")
export const plural = (n: number, one: string, many = `${one}s`) =>
  `${formatNumber(n)} ${n === 1 ? one : many}`

const dateTime = new Intl.DateTimeFormat("en", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
})
const date = new Intl.DateTimeFormat("en", {
  day: "numeric",
  month: "short",
  year: "numeric",
})
export const formatDateTime = (iso: string) => dateTime.format(new Date(iso))
export const formatDate = (iso: string) => date.format(new Date(iso))

const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" })
/** "3 minutes ago"; a date once it is over a week. */
export function timeAgo(iso: string, now = Date.now()): string {
  const seconds = (new Date(iso).getTime() - now) / 1000
  const past = Math.abs(seconds)
  if (past < 45) return "just now"
  if (past < 3600) return relative.format(Math.round(seconds / 60), "minute")
  if (past < 86_400) return relative.format(Math.round(seconds / 3600), "hour")
  if (past < 7 * 86_400)
    return relative.format(Math.round(seconds / 86_400), "day")
  return formatDate(iso)
}

/** The last part of a key: "a/b/c.txt" → "c.txt", "a/b/" → "b" */
export const baseName = (key: string) =>
  key.replace(/\/$/, "").split("/").pop() ?? key
