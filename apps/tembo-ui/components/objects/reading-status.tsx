"use client"

// Reading what was dropped can take a while: a project folder is tens of thousands of files, and the browser hands
// them over one by one. This shows it going on: a turning ring, how many files and how much so far, and the file read
// last, changing as fast as they come.

import { useCallback, useState } from "react"
import { FolderUp } from "lucide-react"
import { WavyProgress } from "@/components/uploads/wavy-progress"
import {
  fromDrop,
  type PickedFile,
  type ReadProgress,
} from "@/lib/dropped-files"
import { formatBytes, formatNumber } from "@/lib/format"

/** Reads a drop, with its progress for `ReadingStatus`; `read` is null when nothing is being read. */
export function useDropReader() {
  const [read, setRead] = useState<ReadProgress | null>(null)
  const readDrop = useCallback((data: DataTransfer): Promise<PickedFile[]> => {
    setRead({ files: 0, bytes: 0, current: "" })
    let frame = 0
    // Called in the drop event, as the browser requires; progress reaches the screen once a frame at most
    return fromDrop(data, (p) => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        setRead({ ...p })
      })
    }).finally(() => {
      cancelAnimationFrame(frame)
      setRead(null)
    })
  }, [])
  return { read, readDrop }
}

export function ReadingStatus({ read }: { read: ReadProgress }) {
  const top = read.current.split("/")[0]
  return (
    <div
      className="flex w-full min-w-0 flex-col items-center gap-3 text-center"
      role="status"
    >
      <WavyProgress
        value={0}
        indeterminate
        moving
        size={52}
        label="Reading what you dropped"
      >
        <FolderUp aria-hidden="true" className="size-5 text-primary" />
      </WavyProgress>
      <div className="grid w-full min-w-0 gap-1">
        <p className="font-medium">Reading {top || "what you dropped"}…</p>
        <p className="text-sm text-muted-foreground tabular-nums">
          {formatNumber(read.files)} {read.files === 1 ? "file" : "files"} ·{" "}
          {formatBytes(read.bytes)}
        </p>
        <p
          className="truncate font-mono text-xs text-muted-foreground/80 [direction:rtl]"
          title={read.current}
        >
          {/* The end of a long path says most: it is the part kept */}
          <bdi>{read.current || " "}</bdi>
        </p>
      </div>
    </div>
  )
}
