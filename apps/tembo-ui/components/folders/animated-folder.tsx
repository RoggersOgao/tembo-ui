// components/folders/animated-folder.tsx
//
// A dark folder with three sheets tucked behind its front. On hover or keyboard focus the sheets
// rise and fan out. Clicking anywhere on the folder opens it. From the configurator's projects.

"use client"

import Link from "next/link"
import { useState, type ReactNode } from "react"
import {
  FileText,
  KeyRound,
  Palette,
  Sparkles,
  type LucideIcon,
} from "lucide-react"

import { cn } from "@workspace/ui/lib/utils"
import { ACCENTS, FOLDER_ARTS, folderLook } from "@/lib/folder-look"
import { FolderPattern } from "./folder-pattern"

export interface AnimatedFolderProps {
  /** Project name. */
  title: string
  /** Muted line under the name, e.g. "Updated 3h ago". */
  subtitle: string
  /** Big text bottom left (the project's description). */
  caption: string
  /** Small text under the caption (the project id). */
  captionLabel: string
  /** Where clicking the folder goes. */
  href: string
  /** The controls at the top right of the folder (the actions menu). */
  actions: ReactNode
  /** What is tucked behind the front. Default: a project's three things. */
  sheets?: readonly SheetSpec[]
  /** The glowing button at the bottom right. Default: sparkles. */
  badgeIcon?: LucideIcon
  /**
   * What makes this folder its own: a stable key (the project id), plus the saved artwork and accent. Without `seed`
   * the folder is the plain brand-coloured one.
   */
  seed?: string
  art?: string | null
  accent?: string | null
  className?: string
  /** Only the folder, for a grid of files where its name is written beneath it: no words on its front. */
  compact?: boolean
}

export interface SheetSpec {
  label: string
  icon: LucideIcon
  tint: string
  closed: string
  open: string
  /** Replaces the default ruled lines on the sheet (a drawing, for instance). */
  art?: ReactNode
  /** Paint this sheet with the folder's pattern (a different one from the front), when the folder has a look. */
  pattern?: boolean
  /** A picture of a real file to cover the sheet with (a bucket's newest files), shown over everything else. */
  image?: string
}

// What a project holds. `closed` is the peek behind the front; `open` is the fan.
const SHEETS = [
  {
    label: "Flows",
    icon: FileText,
    tint: "from-rose-50 to-white",
    closed: "-14%,6%,-5deg",
    open: "-62%,-58%,-10deg",
  },
  {
    label: "Branding",
    icon: Palette,
    tint: "from-slate-50 to-white",
    closed: "0%,0%,0deg",
    open: "0%,-82%,0deg",
  },
  {
    label: "API keys",
    icon: KeyRound,
    tint: "from-sky-50 to-white",
    closed: "14%,8%,5deg",
    open: "62%,-58%,10deg",
  },
] as const

// Each sheet reads its own closed/open transform from CSS variables set inline.
const SHEET =
  "absolute bottom-[40%] left-1/2 z-[1] flex aspect-[4/3.1] w-[46%] flex-col rounded-xl bg-gradient-to-br p-3 " +
  "text-left shadow-[0_8px_20px_rgba(15,23,42,0.28)] origin-bottom transition-transform duration-500 " +
  "ease-[cubic-bezier(0.2,0.8,0.2,1)] motion-reduce:transition-none " +
  "[transform:translate(calc(-50%+var(--cx)),var(--cy))_rotate(var(--cr))] " +
  "group-hover/folder:[transform:translate(calc(-50%+var(--ox)),var(--oy))_rotate(var(--or))] " +
  "group-focus-within/folder:[transform:translate(calc(-50%+var(--ox)),var(--oy))_rotate(var(--or))]"

const DOTS =
  "bg-[radial-gradient(circle,rgba(255,255,255,0.12)_1.6px,transparent_2px)] [background-size:100%_14px]"

export function AnimatedFolder({
  title,
  subtitle,
  caption,
  captionLabel,
  href,
  actions,
  sheets = SHEETS,
  badgeIcon: BadgeIcon = Sparkles,
  seed,
  art,
  accent,
  className,
  compact = false,
}: AnimatedFolderProps) {
  const look = seed ? folderLook(seed, art, accent) : null
  // Previews that could not be loaded: their sheets show the drawing instead of an empty picture
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set())
  const colors = look ? ACCENTS[look.accent] : null
  return (
    <article
      className={cn(
        "group/folder relative isolate aspect-[1/1.02] w-full",
        className
      )}
      style={
        colors
          ? ({
              "--fa": colors.main,
              "--fb": colors.partner,
            } as React.CSSProperties)
          : ({
              "--fa": "var(--primary)",
              "--fb": "var(--primary)",
            } as React.CSSProperties)
      }
    >
      {/* back panel with the punched edges */}
      <div className="absolute inset-x-0 bottom-0 z-0 h-[74%] rounded-[22px] border border-white/5 bg-gradient-to-r from-[#12141d] to-[#444b5c]">
        <span
          aria-hidden="true"
          className={cn("absolute inset-y-4 left-2 w-1.5", DOTS)}
        />
        <span
          aria-hidden="true"
          className={cn("absolute inset-y-4 right-2 w-1.5", DOTS)}
        />
      </div>

      {/* sheets */}
      {sheets.map(
        (
          {
            label,
            icon: Icon,
            tint,
            closed,
            open,
            art,
            pattern,
            image: preview,
          },
          i
        ) => {
          const image = preview && !failed.has(preview) ? preview : undefined
          // a pattern from the neighbouring preset, so the sheet is never the same picture as the front
          const sheetArt =
            look && pattern
              ? FOLDER_ARTS[
                  (FOLDER_ARTS.indexOf(look.art) + 2) % FOLDER_ARTS.length
                ]!
              : null
          const [cx, cy, cr] = closed.split(",")
          const [ox, oy, or] = open.split(",")
          return (
            <div
              // by place: two files of the same name in different folders are two sheets
              key={i}
              aria-hidden="true"
              className={cn(SHEET, tint)}
              style={
                {
                  "--cx": cx,
                  "--cy": cy,
                  "--cr": cr,
                  "--ox": ox,
                  "--oy": oy,
                  "--or": or,
                } as React.CSSProperties
              }
            >
              {image && (
                // eslint-disable-next-line @next/next/no-img-element -- private, made by the API
                <img
                  src={image}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  onError={() => setFailed((was) => new Set(was).add(image))}
                  className="pointer-events-none absolute inset-0 z-[1] size-full rounded-xl object-cover"
                />
              )}
              {sheetArt && (
                <>
                  <FolderPattern
                    art={sheetArt}
                    seed={(look!.seed + 7) % 997}
                    className="pointer-events-none absolute inset-0 size-full rounded-xl object-cover"
                  />
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 rounded-xl bg-gradient-to-b from-black/35 via-transparent to-black/20"
                  />
                </>
              )}
              {!image && (
                <>
                  <span
                    className={cn(
                      "relative max-w-full truncate font-mono text-[11px] font-medium",
                      sheetArt
                        ? "text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.7)]"
                        : "text-slate-700"
                    )}
                  >
                    {label}
                  </span>
                  {sheetArt
                    ? null
                    : (art ?? (
                        <span className="mt-2 flex flex-col gap-1.5">
                          <i className="block h-1 rounded-full bg-indigo-200/70" />
                          <i className="block h-1 rounded-full bg-indigo-200/70" />
                          <i className="block h-1 w-4/5 rounded-full bg-indigo-200/70" />
                          <i className="block h-1 w-3/5 rounded-full bg-indigo-200/70" />
                        </span>
                      ))}
                  <Icon
                    className={cn(
                      "relative mt-auto size-5",
                      sheetArt ? "text-white/90" : "text-slate-400"
                    )}
                  />
                </>
              )}
            </div>
          )
        }
      )}

      {/* front with its tab */}
      <div className="absolute inset-x-0 bottom-0 z-[2] h-[62%]">
        <span
          aria-hidden="true"
          className="absolute -top-4 left-0 h-6 w-[44%] rounded-tl-[22px] rounded-tr-2xl bg-gradient-to-r from-[#1c1f2b] to-[#2a2e3b]"
        >
          <span className="absolute inset-x-5 top-0 h-px bg-gradient-to-r from-transparent via-[var(--fa)] to-transparent" />
        </span>
        <div className="relative h-full overflow-hidden rounded-[22px] rounded-tl-[22px] bg-gradient-to-br from-[#12141d] via-[#1f2330] to-[#4a505f] shadow-[0_-8px_24px_rgba(0,0,0,0.25),inset_0_1px_0_rgba(255,255,255,0.08)]">
          {/* the pattern, then a dark wash over it so the words stay easy to read */}
          {look && (
            <>
              <FolderPattern
                art={look.art}
                seed={look.seed}
                className="pointer-events-none absolute inset-0 size-full object-cover opacity-70 mix-blend-screen"
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0b0d14]/90 via-[#0b0d14]/60 to-[#0b0d14]/30"
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 opacity-30"
                style={{
                  background:
                    "linear-gradient(135deg, var(--fa), transparent 55%, var(--fb))",
                }}
              />
            </>
          )}
          {/* the accent colour: a soft glow in the corner, and a hairline along the top edge */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -right-10 -bottom-10 size-44 rounded-full blur-3xl"
            style={{
              background: "color-mix(in srgb, var(--fa) 40%, transparent)",
            }}
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-[var(--fa)] to-transparent"
          />
          {!compact && (
            <div className="absolute inset-x-5 top-1 min-w-0 pr-10 [text-shadow:0_1px_3px_rgba(0,0,0,0.85)]">
              <h3
                className="truncate font-mono text-[15px] font-bold text-white"
                title={title}
              >
                {title}
              </h3>
              <p className="mt-1 truncate font-mono text-xs font-medium text-slate-200">
                {subtitle}
              </p>
            </div>
          )}

          <div className="absolute inset-x-5 bottom-4 flex items-end justify-between gap-3">
            {compact ? (
              <span />
            ) : (
              <div className="min-w-0 [text-shadow:0_1px_3px_rgba(0,0,0,0.85)]">
                <p className="line-clamp-2 text-base leading-tight font-semibold text-white">
                  {caption}
                </p>
                <p className="mt-1 truncate font-mono text-[11px] text-slate-300">
                  {captionLabel}
                </p>
              </div>
            )}
            <span
              aria-hidden="true"
              className="flex size-11 shrink-0 items-center justify-center rounded-full border border-white/25 text-white shadow-[0_0_22px_6px_color-mix(in_srgb,var(--fa)_55%,transparent)] transition-transform group-hover/folder:scale-110 motion-reduce:transition-none"
              style={{
                background:
                  "linear-gradient(to bottom, var(--fa), color-mix(in srgb, var(--fa) 65%, black))",
              }}
            >
              <BadgeIcon className="size-5" />
            </span>
          </div>
        </div>
      </div>

      {/* the whole folder opens what it stands for; the menu sits above this link */}
      <Link
        href={href}
        aria-label={`Open ${title}`}
        className="absolute inset-0 z-[3] rounded-[22px] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-primary"
      />
      <div className="absolute right-3 bottom-[calc(62%-2.5rem)] z-[4] text-white [&_button]:text-slate-300 [&_button:hover]:bg-white/10 [&_button:hover]:text-white">
        {actions}
      </div>
    </article>
  )
}
