import { cn } from "@workspace/ui/lib/utils"
import type { Usage } from "@/lib/api/limits.api"
import { formatBytes, formatNumber } from "@/lib/format"

/** How much of a quota is used, as a bar with its numbers. Without a quota: what is used, and "no limit". */
export function UsageMeter({
  label,
  used,
  max,
  format,
}: {
  label: string
  used: number
  max: number
  format: (n: number) => string
}) {
  const share = max > 0 ? Math.min(1, used / max) : 0
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-medium tabular-nums">
          {max > 0
            ? `${format(used)} of ${format(max)}`
            : `${format(used)} · no limit`}
        </span>
      </div>
      {max > 0 && (
        <div
          role="meter"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={max}
          aria-valuenow={used}
          className="h-2 overflow-hidden rounded-full bg-muted"
        >
          <div
            className={cn(
              "h-full rounded-full",
              share >= 0.95
                ? "bg-destructive"
                : share >= 0.8
                  ? "bg-warning"
                  : "bg-chart-storage"
            )}
            style={{ width: used > 0 ? `max(4px, ${share * 100}%)` : 0 }}
          />
        </div>
      )}
    </div>
  )
}

/**
 * Storage and files against the quota. The engine counts what is written with access keys (and what only snapshots
 * keep); the dashboard counts what is in the person's buckets. The larger is what uploads are held to.
 */
export function QuotaMeters({
  usage,
  inBuckets,
}: {
  usage: Usage
  inBuckets: { bytes: number; objects: number } | null
}) {
  const bytes = Math.max(usage.bytes, inBuckets?.bytes ?? 0)
  const files = Math.max(usage.objects, inBuckets?.objects ?? 0)
  return (
    <div className="grid gap-4">
      <UsageMeter
        label="Storage"
        used={bytes}
        max={usage.maxBytes}
        format={formatBytes}
      />
      <UsageMeter
        label="Files"
        used={files}
        max={usage.maxObjects}
        format={formatNumber}
      />
    </div>
  )
}
