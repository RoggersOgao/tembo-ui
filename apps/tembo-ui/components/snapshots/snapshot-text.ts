import type { Snapshot } from "@/lib/api/snapshots.api"
import { formatDateTime } from "@/lib/format"

/** What a snapshot is called: its name, or when it was taken. */
export const snapshotName = (s: Pick<Snapshot, "name" | "createdAt">) =>
  s.name || `Snapshot of ${formatDateTime(s.createdAt)}`

/** 3600 → "every hour", 86400 → "every day" */
export function everyText(secs: number): string {
  const units: [number, string][] = [
    [7 * 86_400, "week"],
    [86_400, "day"],
    [3600, "hour"],
    [60, "minute"],
  ]
  for (const [size, name] of units)
    if (secs % size === 0) {
      const n = secs / size
      return n === 1 ? `every ${name}` : `every ${n} ${name}s`
    }
  return `every ${secs} seconds`
}

/** Where in a bucket: "the whole bucket" or "the folder photos/2024" */
export const whereText = (prefix: string) =>
  !prefix
    ? "the whole bucket"
    : prefix.endsWith("/")
      ? `the folder ${prefix.slice(0, -1)}`
      : `the files whose names start with “${prefix}”`
