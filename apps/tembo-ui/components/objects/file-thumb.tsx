"use client"

// A file as Finder shows it in icon view: just the file, with no card around it. A document is its first page, at its
// own proportions, with the top right corner folded; a video a frame in a strip of film; an image the picture itself
// with softly rounded corners. Each casts a soft shadow. Until the picture has loaded, and for files with none, a
// blank page with the kind's glyph and its ending (ZIP, MP3) in grey beneath it.

import { createElement, useState } from "react"
import { cn } from "@workspace/ui/lib/utils"
import { storageApi } from "@/lib/api/storage.api"
import { hasThumbnail, iconFor } from "./file-kind"
import { VideoTileExtras } from "./video-tile"

type Shape = "image" | "video" | "page"

const ENDINGS: [Shape, string][] = [
  ["image", "jpg jpeg png gif webp bmp tif tiff avif qoi"],
  ["video", "mp4 m4v mov mkv webm avi ts flv ogv wmv mpg mpeg 3gp"],
]

/** The colour of a kind's glyph. */
const COLORS: [string, string][] = [
  ["#e5484d", "pdf"],
  ["#2f6fdf", "doc docx odt rtf pages"],
  ["#2f9e44", "xls xlsx ods csv tsv numbers"],
  ["#e8590c", "ppt pptx odp key"],
  ["#8e4ec6", "mp4 m4v mov mkv webm avi ts flv ogv wmv mpg mpeg 3gp"],
  ["#d6409f", "mp3 wav ogg flac m4a aac"],
  ["#0c8599", "jpg jpeg png gif webp bmp tif tiff avif qoi svg heic ico"],
  [
    "#5f3dc4",
    "js ts tsx jsx json html css py rs go java c h cpp sh sql xml yaml yml toml",
  ],
]

function ending(name: string) {
  return name.includes(".") ? name.split(".").pop()!.toLowerCase() : ""
}
const shapeOf = (name: string): Shape =>
  ENDINGS.find(([, list]) => list.split(" ").includes(ending(name)))?.[0] ??
  "page"
const colorOf = (name: string) =>
  COLORS.find(([, list]) => list.split(" ").includes(ending(name)))?.[0] ??
  "#868e96"

const SHADOW =
  "[filter:drop-shadow(0_0.5px_1px_rgba(0,0,0,0.3))_drop-shadow(0_2px_5px_rgba(0,0,0,0.14))]"
/** A page with its top right corner cut for the fold, whatever its proportions: the fold is `--fold` across. */
const PAGE_CLIP =
  "[clip-path:polygon(0_0,calc(100%-var(--fold))_0,100%_var(--fold),100%_100%,0_100%)]"
/** The fold: the back of the paper, catching less light. */
const FOLD =
  "absolute top-0 right-0 size-[var(--fold)] rounded-bl-[2px] bg-gradient-to-bl from-[#c9ced6] to-[#f8f9fa] [clip-path:polygon(0_0,100%_100%,0_100%)]"

/** Plain text and code: drawn as lines of writing rather than a glyph. */
const TEXT = new Set(
  "txt md log ini cfg conf env csv tsv json yaml yml toml xml html css js ts tsx jsx py rs go java c h cpp sh sql".split(
    " "
  )
)

/** Lengths for the lines of a text page, the same for a file each time: paragraphs end short, then a gap. */
function lineWidths(name: string): number[] {
  let seed = 0
  for (const c of name) seed = (seed * 31 + c.charCodeAt(0)) >>> 0
  const widths: number[] = []
  for (let i = 0; i < 9; i++) {
    seed = (seed * 1103515245 + 12345) >>> 0
    const r = seed / 2 ** 32
    widths.push(i % 4 === 3 ? 30 + r * 30 : 78 + r * 22)
  }
  return widths
}

/** A blank page: the kind's glyph and, when there is room, its ending in grey beneath it. */
function PaperIcon({ name, small }: { name: string; small: boolean }) {
  const label = ending(name).slice(0, 4).toUpperCase()
  return (
    <span className={cn("relative block aspect-[3/4] h-[84%]", SHADOW)}>
      <span
        className={cn(
          "absolute inset-0 bg-gradient-to-b from-white to-[#f1f3f5]",
          PAGE_CLIP
        )}
      />
      <span className={FOLD} />
      {TEXT.has(ending(name)) ? (
        // A text file: its lines, as macOS draws a plain document
        <span
          className="absolute inset-x-[13%] top-[14%] flex flex-col gap-[6%]"
          style={{ height: "62%" }}
        >
          {lineWidths(name).map((w, i) => (
            <i
              key={i}
              className="block h-[1.5px] shrink-0 rounded-full bg-[#b4bac3]"
              style={{ width: `${w}%` }}
            />
          ))}
        </span>
      ) : (
        <span className="absolute inset-x-0 top-[30%] flex justify-center">
          {createElement(iconFor(name), {
            "aria-hidden": true,
            strokeWidth: 1.5,
            className: small ? "size-3" : "size-[34%] min-w-4",
            style: { color: colorOf(name) },
          })}
        </span>
      )}
      {!small && label && (
        <span className="absolute inset-x-0 bottom-[9%] text-center font-sans text-[clamp(7px,7cqh,13px)] font-semibold tracking-wide text-[#8e959e]">
          {label}
        </span>
      )}
    </span>
  )
}

const SPROCKETS =
  "bg-[repeating-linear-gradient(to_bottom,transparent_0_3px,rgba(255,255,255,0.6)_3px_6px)]"

export function FileThumb({
  bucketId,
  objectKey,
  etag,
  width = 96,
  small = width <= 96,
  className,
}: {
  bucketId: string
  objectKey: string
  etag: string
  width?: number
  /** A row of a list: no label, a smaller fold. */
  small?: boolean
  className?: string
}) {
  const src = storageApi.thumbnailUrl(bucketId, objectKey, etag, width)
  // The address that failed, so another version of the file is tried again
  const [failed, setFailed] = useState<string | null>(null)
  const [loaded, setLoaded] = useState<string | null>(null)
  const shape = shapeOf(objectKey)
  const tryPicture = hasThumbnail(objectKey) && failed !== src
  const ready = tryPicture && loaded === src
  // A tile's video plays while the pointer rests on it; a row of a list only shows its picture
  const [hovering, setHovering] = useState(false)
  const extras = shape === "video" && !small

  // The picture at its own proportions, as large as the space allows
  const fit =
    shape === "video"
      ? "absolute inset-0 size-full object-cover"
      : "block max-h-[84cqh] max-w-[88cqw] object-contain"
  const picture = tryPicture && (
    // Private, and made by the API: the image optimizer can neither read nor help it
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      loading="lazy"
      decoding="async"
      // A picture already kept by the browser can finish before React listens for it
      ref={(img) => {
        if (img?.complete && img.naturalWidth > 0 && loaded !== src)
          setLoaded(src)
      }}
      onLoad={() => setLoaded(src)}
      onError={() => setFailed(src)}
      className={fit}
    />
  )

  return (
    <span
      className={cn(
        "[container-type:size] relative inline-flex shrink-0 items-center justify-center",
        className
      )}
      style={
        {
          "--fold": small ? "5px" : "clamp(8px, 12cqw, 18px)",
        } as React.CSSProperties
      }
      onPointerEnter={extras ? () => setHovering(true) : undefined}
      onPointerLeave={extras ? () => setHovering(false) : undefined}
    >
      {!ready && <PaperIcon name={objectKey} small={small} />}
      {tryPicture && (
        <span
          className={cn(
            "flex size-full items-center justify-center",
            !ready && "absolute inset-0 opacity-0"
          )}
        >
          {shape === "image" ? (
            <span
              className={cn(
                "block overflow-hidden",
                small ? "rounded-[2px]" : "rounded-[4px]",
                SHADOW
              )}
            >
              {picture}
            </span>
          ) : shape === "video" ? (
            // A frame in a strip of film, its holes down both sides
            <span
              className={cn(
                "relative block aspect-video w-[92%] rounded-[3px] bg-black",
                small ? "px-[3px] py-px" : "px-[7%] py-[2%]",
                SHADOW
              )}
            >
              <span className="relative block size-full overflow-hidden">
                {picture}
                {extras && ready && (
                  <VideoTileExtras
                    bucketId={bucketId}
                    objectKey={objectKey}
                    etag={etag}
                    hovering={hovering}
                  />
                )}
              </span>
              <span
                aria-hidden="true"
                className={cn(
                  "absolute inset-y-[4%] left-[1.5%] w-[3.5%]",
                  SPROCKETS
                )}
              />
              <span
                aria-hidden="true"
                className={cn(
                  "absolute inset-y-[4%] right-[1.5%] w-[3.5%]",
                  SPROCKETS
                )}
              />
            </span>
          ) : (
            // The first page, at its own proportions, its corner folded
            <span className={cn("relative block", SHADOW)}>
              <span className={cn("block bg-white", PAGE_CLIP)}>{picture}</span>
              <span className={FOLD} />
            </span>
          )}
        </span>
      )}
    </span>
  )
}
