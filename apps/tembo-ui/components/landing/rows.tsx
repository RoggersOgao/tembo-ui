// components/landing/rows.tsx
//
// The lines on the landing page's small cards: an icon in its colour, a title, a grey detail and a tag. As on the
// Intellisirn landing page. The files, buckets and times on them are examples.

import type { ReactNode } from "react"
import {
  Archive,
  ArchiveRestore,
  Boxes,
  Clock,
  FileText,
  Globe,
  History,
  Image as ImageIcon,
  KeyRound,
  Link2,
  Lock,
  Repeat,
  Snowflake,
  Trash2,
  type LucideIcon,
} from "lucide-react"

import { cn } from "@workspace/ui/lib/utils"

export interface RowProps {
  icon: ReactNode
  color?: string
  title: string
  detail: string
  tag?: string
  /** Green for what is on or fine, amber for what wants a look. */
  tone?: "good" | "watch"
}

export function Rows({ rows }: { rows: RowProps[] }) {
  return (
    <ul className="divide-y divide-border">
      {rows.map((r) => (
        <li
          key={`${r.title}\u0000${r.detail}`}
          className="flex items-center gap-3 py-3 first:pt-0.5"
        >
          <span
            style={{ color: r.color }}
            className="grid size-6 shrink-0 place-items-center [&>svg]:size-5"
          >
            {r.icon}
          </span>
          <span className="min-w-0 flex-1 leading-tight">
            <span className="block truncate text-[13.5px]">{r.title}</span>
            <span className="mt-0.5 block truncate text-xs text-muted-foreground">
              {r.detail}
            </span>
          </span>
          {r.tag && (
            <span
              className={cn(
                "shrink-0 rounded-full border border-border px-2 py-0.5 text-[11px] text-muted-foreground",
                r.tone === "good" && "text-success",
                r.tone === "watch" && "text-warning"
              )}
            >
              {r.tag}
            </span>
          )}
        </li>
      ))}
    </ul>
  )
}

/** One colour for each kind of thing, the same on every card. */
const COLORS = new Map<LucideIcon, string>([
  [Boxes, "#f97316"],
  [FileText, "#3b82f6"],
  [ImageIcon, "#ec4899"],
  [History, "#8b5cf6"],
  [Lock, "#10b981"],
  [Link2, "#06b6d4"],
  [Globe, "#3b82f6"],
  [KeyRound, "#f59e0b"],
  [Repeat, "#8b5cf6"],
  [ArchiveRestore, "#10b981"],
  [Trash2, "#ef4444"],
  [Snowflake, "#06b6d4"],
  [Clock, "#06b6d4"],
  [Archive, "#f97316"],
])

export const row = (
  Icon: LucideIcon,
  title: string,
  detail: string,
  tag?: string,
  tone?: RowProps["tone"]
): RowProps => ({
  icon: (
    <Icon
      aria-hidden="true"
      className={cn("size-4", !COLORS.has(Icon) && "text-muted-foreground")}
    />
  ),
  color: COLORS.get(Icon),
  title,
  detail,
  tag,
  tone,
})

/** A line between two cards: grey, with the brand colour's dots drifting along it. */
export function DottedPath({ d }: { d: string }) {
  return (
    <g fill="none" strokeLinecap="round">
      <path d={d} stroke="var(--border)" strokeWidth="1.5" />
      <path
        d={d}
        stroke="var(--primary)"
        strokeWidth="2"
        strokeDasharray="1 9"
        className="flow-edge-dotted"
      />
    </g>
  )
}
