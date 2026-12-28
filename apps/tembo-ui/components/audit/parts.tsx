// Small pieces the audit log's cards share, in the look of the Server page.
import type { ReactNode } from "react"
import { cn } from "@workspace/ui/lib/utils"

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

export function Tile({
  label,
  value,
  hint,
  warn,
}: {
  label: string
  value: ReactNode
  hint?: string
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

export function Tiles({ children }: { children: ReactNode }) {
  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border md:grid-cols-3 xl:grid-cols-6">
      {children}
    </dl>
  )
}

export function OnOff({ on }: { on: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 font-medium",
        on ? "text-foreground" : "text-muted-foreground"
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "size-2 rounded-full",
          on ? "bg-[var(--chart-storage)]" : "bg-muted-foreground/40"
        )}
      />
      {on ? "On" : "Off"}
    </span>
  )
}

/** A long key or hash, small and in one piece. */
export const Mono = ({ children }: { children: ReactNode }) => (
  <code className="font-mono text-xs break-all">{children}</code>
)

/** An hour of the log as the engine names it, YYYYMMDDHH in UTC. */
export function hourName(hour: string) {
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})$/.exec(hour)
  return m ? `${m[1]}-${m[2]}-${m[3]} ${m[4]}:00 UTC` : hour
}

const when = new Intl.DateTimeFormat("en", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
})
export const formatMs = (ms: number) => when.format(new Date(ms))
