import { formatBytes } from "@/lib/format"
import type { Bucket } from "@/lib/api/storage.api"

/** How full a bucket is. Amber from 80 %, when the API sends a warning; red from 95 %. */
export function UsageBar({ bucket }: { bucket: Bucket }) {
  const limit = bucket.maxSizeGb * 1024 ** 3
  const percent = Math.min(100, (bucket.sizeBytes / limit) * 100)
  const color =
    percent >= 95
      ? "bg-destructive"
      : percent >= 80
        ? "bg-warning"
        : "bg-chart-storage"
  const label = `${formatBytes(bucket.sizeBytes)} of ${formatBytes(limit)}`
  return (
    <span className="flex items-center gap-3">
      <span
        className="h-1.5 min-w-12 flex-1 overflow-hidden rounded-full bg-muted"
        role="img"
        aria-label={`${Math.round(percent)}% used`}
      >
        {/* Something is stored: show at least a sliver */}
        <span
          className={`block h-full rounded-full ${color}`}
          style={{ width: bucket.sizeBytes > 0 ? `max(4px, ${percent}%)` : 0 }}
        />
      </span>
      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
        {label}
      </span>
    </span>
  )
}
