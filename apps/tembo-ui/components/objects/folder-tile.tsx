"use client"

// A folder in a bucket, in the grid of its files and at their size: the glass folder, drawn at its own size and
// scaled to fit the cell, with its newest files' pictures on the sheets behind it and its name beneath, as a file's
// is. An empty folder keeps the drawings.

import { useLayoutEffect, useRef, useState, type ReactNode } from "react"
import Link from "next/link"
import { FolderOpen } from "lucide-react"
import { Checkbox } from "@workspace/ui/components/checkbox"
import { cn } from "@workspace/ui/lib/utils"
import { AnimatedFolder } from "@/components/folders/animated-folder"
import { previewSheets } from "@/components/buckets/bucket-folder"
import { useBucketPreviews } from "@/hooks/use-buckets"
import type { Bucket } from "@/lib/api/storage.api"
import { formatBytes, plural } from "@/lib/format"

/** The width the folder is drawn at before it is scaled: its shadows and edges keep their proportions. */
const DRAWN = 220

/** Shows `children`, drawn `DRAWN` wide, scaled to the width it is given. */
function Fit({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(0.6)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const observer = new ResizeObserver(
      ([entry]) => entry && setScale(entry.contentRect.width / DRAWN)
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  return (
    <div ref={ref} className="w-full" style={{ height: DRAWN * 1.02 * scale }}>
      <div
        style={{
          width: DRAWN,
          transform: `scale(${scale})`,
          transformOrigin: "top left",
        }}
      >
        {children}
      </div>
    </div>
  )
}

export function FolderTile({
  bucket,
  folderKey,
  name,
  href,
  selected,
  onSelect,
}: {
  bucket: Bucket
  folderKey: string
  name: string
  href: string
  selected: boolean
  onSelect: (on: boolean) => void
}) {
  const { data } = useBucketPreviews(
    bucket.id,
    bucket.updatedAt,
    true,
    folderKey
  )
  // The same as a bucket's folder: its newest files' pictures on the sheets, the drawings where it has none
  const sheets = previewSheets(bucket.id, data?.files ?? [])
  const holds = data
    ? `${plural(data.count, "file")}${data.more ? " or more" : ""} · ${formatBytes(data.bytes)}`
    : ""
  return (
    <div className="group relative flex flex-col items-center gap-1.5 p-1.5 text-center">
      <div
        className={cn(
          "flex aspect-square w-full items-center justify-center rounded-lg transition-colors",
          selected ? "bg-muted" : "group-hover:bg-muted/50"
        )}
      >
        <div className="w-[80%] pt-[8%]">
          <Fit>
            <AnimatedFolder
              compact
              title={name}
              subtitle="Folder"
              caption=""
              captionLabel=""
              href={href}
              actions={null}
              sheets={sheets}
              badgeIcon={FolderOpen}
              seed={`${bucket.id}/${folderKey}`}
            />
          </Fit>
        </div>
      </div>
      <Link
        href={href}
        title={holds ? `${name} — ${holds}` : name}
        className={cn(
          "line-clamp-2 max-w-full rounded-[5px] px-1.5 text-sm leading-snug [overflow-wrap:anywhere]",
          selected && "bg-primary text-primary-foreground"
        )}
      >
        {name}
      </Link>
      <Checkbox
        aria-label={`Select ${name}`}
        checked={selected}
        onCheckedChange={(on) => onSelect(!!on)}
        className={cn(
          "absolute top-2 left-2 z-10 bg-background/90",
          !selected &&
            "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"
        )}
      />
    </div>
  )
}
