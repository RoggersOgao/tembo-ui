// Small pieces the cluster page is made of, in the Server page's look.
import type { ReactNode } from "react"
import { cn } from "@workspace/ui/lib/utils"
import { ApiError } from "@/lib/api/client"
import { sayFailed } from "@/lib/fail"
import { formatDateTime } from "@/lib/format"

export function Tile({
  label,
  value,
  hint,
  warn,
}: {
  label: string
  value: ReactNode
  hint?: ReactNode
  warn?: boolean
}) {
  return (
    <div className="bg-card px-4 py-4 sm:px-5">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd
        className={cn(
          "mt-1 text-2xl font-semibold tracking-tight tabular-nums",
          warn && "text-destructive"
        )}
      >
        {value}
      </dd>
      {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

export function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[auto_1fr]">
      {rows.map(([term, value]) => (
        <div key={term} className="contents">
          <dt className="text-muted-foreground">{term}</dt>
          <dd className="min-w-0 font-medium break-words">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** A coloured dot and a word: well, or not. */
export function Dot({
  good,
  children,
}: {
  good: boolean | null
  children: ReactNode
}) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <span
        aria-hidden="true"
        className={cn(
          "size-2 shrink-0 rounded-full",
          good === null
            ? "bg-muted-foreground/40"
            : good
              ? "bg-[var(--chart-storage)]"
              : "bg-destructive"
        )}
      />
      {children}
    </span>
  )
}

/** A share of a whole, as a thin bar. */
export function ShareBar({ share, label }: { share: number; label: string }) {
  const clamped = Math.max(0, Math.min(1, share))
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped * 100)}
      className="h-1.5 w-24 overflow-hidden rounded-full bg-muted"
    >
      <div
        className="h-full rounded-full bg-[var(--chart-storage)]"
        style={{ width: `${clamped * 100}%` }}
      />
    </div>
  )
}

/** A time the engine gives in milliseconds; 0 is never. */
export const whenMs = (ms: number | null | undefined) =>
  ms ? formatDateTime(new Date(ms).toISOString()) : "Never"

export function seconds(secs: number): string {
  if (secs % 86_400 === 0) return `${secs / 86_400} d`
  if (secs % 3_600 === 0) return `${secs / 3_600} h`
  if (secs % 60 === 0) return `${secs / 60} min`
  return `${secs} s`
}

/** A change the engine refused (409) says why; anything else is a failure. */
export function sayRefused(title: string, error: unknown) {
  sayFailed(
    error instanceof ApiError && error.status === 409
      ? "The cluster said no"
      : title,
    error
  )
}
