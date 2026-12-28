"use client"

// What a video's tile adds to its picture, as YouTube's do: its length in a pill in the corner, and, once the pointer
// has rested on it for a moment, the video itself, muted, in the lowest quality its stream has. The length is asked
// for only once the tile is on screen, and kept for that version of the file.

import { useEffect, useRef, useState } from "react"
import type { HlsLike } from "@intellisirn/media-player"
import { cn } from "@workspace/ui/lib/utils"
import { useMedia, useStream } from "@/hooks/use-objects"
import { storageApi } from "@/lib/api/storage.api"

/** How long the pointer rests on a tile before it plays: passing over a grid plays nothing */
const HOVER_MS = 500

/** What a browser plays as a file, while a video's stream is not ready yet */
const PLAYABLE = new Set(["mp4", "m4v", "webm", "mov", "ogv"])

let hlsLoading: Promise<HlsLike> | null = null
const loadHls = () =>
  (hlsLoading ??= import("hls.js").then((m) => m.default as unknown as HlsLike))

/** 0:07, 4:05, 1:02:05 */
export function formatLength(ms: number) {
  const total = Math.max(0, Math.round(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = String(total % 60).padStart(2, "0")
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`
}

export function VideoTileExtras({
  bucketId,
  objectKey,
  etag,
  hovering,
}: {
  bucketId: string
  objectKey: string
  etag: string
  hovering: boolean
}) {
  const box = useRef<HTMLSpanElement>(null)
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    const element = box.current
    if (!element || seen) return
    const watch = new IntersectionObserver(
      (entries) => entries.some((e) => e.isIntersecting) && setSeen(true),
      { rootMargin: "200px" }
    )
    watch.observe(element)
    return () => watch.disconnect()
  }, [seen])
  const media = useMedia(bucketId, objectKey, etag, seen).data
  const length = media?.kind === "video" ? media.durationMs : null

  // Playing: only after resting on it a moment, and stopped as soon as it leaves
  const [rested, setRested] = useState(false)
  useEffect(() => {
    if (!hovering) return
    const timer = setTimeout(() => setRested(true), HOVER_MS)
    return () => {
      clearTimeout(timer)
      setRested(false)
    }
  }, [hovering])
  const active = hovering && rested

  return (
    <span ref={box} className="absolute inset-0">
      {active && (
        <HoverVideo bucketId={bucketId} objectKey={objectKey} length={length} />
      )}
      {!active && length ? <LengthPill ms={length} /> : null}
    </span>
  )
}

function LengthPill({ ms }: { ms: number }) {
  return (
    <span className="absolute right-[4%] bottom-[5%] rounded-[4px] bg-black/75 px-1 py-px font-sans text-[11px] leading-4 font-medium text-white tabular-nums">
      {formatLength(ms)}
    </span>
  )
}

function HoverVideo({
  bucketId,
  objectKey,
  length,
}: {
  bucketId: string
  objectKey: string
  length: number | null
}) {
  const video = useRef<HTMLVideoElement>(null)
  const stream = useStream(bucketId, objectKey, true)
  const [playing, setPlaying] = useState(false)
  const [left, setLeft] = useState<number | null>(null)
  const [at, setAt] = useState(0)
  const ending = objectKey.split(".").pop()?.toLowerCase() ?? ""
  const master =
    stream.data && stream.data.state !== "failed"
      ? (stream.data.master ?? null)
      : null
  // The stream once it's known whether there is one; the file meanwhile, if a browser plays it as it is
  const decided = !stream.isPending
  const file =
    decided && !master && PLAYABLE.has(ending)
      ? storageApi.contentUrl(bucketId, objectKey, { preview: true })
      : null

  useEffect(() => {
    const v = video.current
    if (!v || (!master && !file)) return
    let gone = false
    let hls: { destroy(): void } | null = null
    if (master) {
      void loadHls().then((Hls) => {
        if (gone) return
        if (Hls.isSupported()) {
          // The smallest quality: a tile is small, and it should start at once
          const h = new Hls({
            startLevel: 0,
            capLevelToPlayerSize: true,
            maxBufferLength: 8,
          })
          h.loadSource(master)
          h.attachMedia(v)
          hls = h
        } else v.src = master
        void v.play().catch(() => {})
      })
    } else if (file) {
      v.src = file
      void v.play().catch(() => {})
    }
    return () => {
      gone = true
      hls?.destroy()
      v.removeAttribute("src")
      v.load()
    }
  }, [master, file])

  const total = length ? length / 1000 : null
  return (
    <>
      <video
        ref={video}
        muted
        playsInline
        loop
        preload="auto"
        crossOrigin={master ? "anonymous" : undefined}
        onPlaying={() => setPlaying(true)}
        onTimeUpdate={(e) => {
          const v = e.currentTarget
          const duration = Number.isFinite(v.duration) ? v.duration : total
          if (duration) {
            setLeft(Math.max(0, duration - v.currentTime) * 1000)
            setAt(v.currentTime / duration)
          }
        }}
        className={cn(
          "absolute inset-0 size-full bg-black object-cover transition-opacity duration-200",
          playing ? "opacity-100" : "opacity-0"
        )}
      />
      {/* While it plays: how long is left, and how far it has got, as YouTube's previews show */}
      {playing && left !== null && <LengthPill ms={left} />}
      {playing && (
        <span className="absolute inset-x-0 bottom-0 h-[3px] bg-white/30">
          <span
            className="block h-full bg-red-600"
            style={{ width: `${(at * 100).toFixed(1)}%` }}
          />
        </span>
      )}
      {!playing && length ? <LengthPill ms={length} /> : null}
    </>
  )
}
