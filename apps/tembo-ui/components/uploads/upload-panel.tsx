"use client"

// The uploads, in the top bar, as a browser shows its downloads: how far they are at a glance, and the list on demand.
// A folder is one line, as a file manager shows a copy: its name, and below it how far it is and what it is doing.
// Nothing leaves the list by itself; cancelled ones stay, paused ones resume.

import { memo, useEffect, useRef } from "react"
import Link from "next/link"
import { useAuth } from "@intellisirn/auth-next/client"
import {
  Ban,
  Check,
  CircleAlert,
  CirclePause,
  File as FileIcon,
  Folder,
  Pause,
  Play,
  RotateCw,
  Upload,
  WifiOff,
  X,
} from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workspace/ui/components/popover"
import { Progress } from "@workspace/ui/components/progress"
import { toast } from "@workspace/ui/components/toast"
import { fromPicker } from "@/lib/dropped-files"
import { baseName, formatBytes, formatNumber, plural } from "@/lib/format"
import {
  useUploadStore,
  type UploadEntry,
  type UploadStatus,
  type UploadTotals,
} from "@/stores/upload-store"

/** A long list is not drawn in full: nobody reads ten thousand lines, and the browser would crawl. */
const SHOWN = 100
const AMBER = "text-amber-600 dark:text-amber-400"

export function UploadsButton() {
  const { user } = useAuth()
  const { entries, totals, open, setOpen, load } = useUploadStore()
  const { busy, failed, paused, size: total, sent, files, done } = totals

  useEffect(() => {
    if (user?.id) void load(user.id)
  }, [user?.id, load])

  // Closing the tab pauses the uploads: ask first
  useEffect(() => {
    if (!busy) return
    const ask = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener("beforeunload", ask)
    return () => window.removeEventListener("beforeunload", ask)
  }, [busy])

  if (!entries.length) return null
  const share = total ? sent / total : 1
  const title = busy
    ? `Uploading ${plural(busy, "file")}`
    : paused
      ? `${plural(paused, "file")} paused`
      : failed
        ? `${plural(failed, "file")} failed`
        : `${plural(done, "file")} uploaded`
  const offline =
    busy > 0 &&
    entries.some((e) =>
      (e.kind === "folder" ? e.note : e.item.note)?.startsWith("Offline")
    )

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            className="h-9 gap-2.5 px-2.5"
            aria-label={`${title}${busy ? `, ${Math.floor(share * 100)}% sent` : ""}. Show the uploads`}
          >
            {offline ? (
              <WifiOff aria-hidden="true" className={`size-4 ${AMBER}`} />
            ) : busy ? (
              <Upload
                aria-hidden="true"
                className="size-4 animate-pulse motion-reduce:animate-none"
              />
            ) : paused ? (
              <CirclePause aria-hidden="true" className={`size-4 ${AMBER}`} />
            ) : failed ? (
              <CircleAlert
                aria-hidden="true"
                className="size-4 text-destructive"
              />
            ) : (
              <Check aria-hidden="true" className="text-success size-4" />
            )}
            <span className="hidden flex-col items-stretch gap-1 sm:flex">
              <span className="flex items-baseline justify-between gap-3 text-xs leading-none tabular-nums">
                <span className="font-medium">
                  {busy || paused
                    ? `${formatNumber(done)} of ${formatNumber(files)}`
                    : title}
                </span>
                {(busy > 0 || paused > 0) && (
                  <span className="text-muted-foreground">
                    {Math.floor(share * 100)}%
                  </span>
                )}
              </span>
              <Progress
                value={share * 100}
                aria-hidden="true"
                className="h-1 w-36"
              />
            </span>
          </Button>
        }
      />
      <PopoverContent
        align="end"
        className="w-[min(27rem,calc(100vw-2rem))] gap-0 p-0"
      >
        <Uploads entries={entries} totals={totals} title={title} />
      </PopoverContent>
    </Popover>
  )
}

function Uploads({
  entries,
  totals,
  title,
}: {
  entries: UploadEntry[]
  totals: UploadTotals
  title: string
}) {
  const { clear, resumeWith } = useUploadStore.getState()
  const { busy, failed, paused, size: total, sent } = totals
  // Resume asks for the files again when the browser no longer has them: a folder as a folder, a file as a file
  const folderInput = useRef<HTMLInputElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const resuming = useRef<string | null>(null)
  const ask = (entry: string, folder: boolean) => {
    resuming.current = entry
    ;(folder ? folderInput : fileInput).current?.click()
  }
  const given = (list: FileList | null) => {
    const entry = resuming.current
    resuming.current = null
    if (!entry || !list?.length) return
    const n = resumeWith(entry, fromPicker(list))
    toast.add(
      n
        ? {
            type: "success",
            title: `${plural(n, "file")} going on`,
            description: "Those already uploaded are skipped.",
          }
        : {
            type: "warning",
            title: "Nothing there matches this upload",
            description: "Choose the same folder or file: same name and size.",
          }
    )
  }

  const order: Record<UploadStatus, number> = {
    failed: 0,
    paused: 0,
    uploading: 1,
    finishing: 1,
    waiting: 1,
    done: 2,
    cancelled: 3,
  }
  const status = (e: UploadEntry) =>
    e.kind === "folder" ? e.status : e.item.status
  const shown =
    entries.length > SHOWN ? entries.slice(0, SHOWN * 4) : [...entries]
  shown.sort((a, b) => order[status(a)] - order[status(b)])
  const finished = entries.filter(
    (e) => status(e) === "done" || status(e) === "cancelled"
  ).length

  return (
    <>
      <div className="flex items-center gap-2 border-b px-4 py-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium" role="status">
            {title}
          </p>
          <p className="text-xs text-muted-foreground tabular-nums">
            {formatBytes(sent)} of {formatBytes(total)}
            {failed > 0 &&
              (busy > 0 || paused > 0) &&
              ` · ${formatNumber(failed)} failed`}
          </p>
        </div>
        {finished > 0 && (
          <Button variant="ghost" size="sm" onClick={clear}>
            Clear finished
          </Button>
        )}
      </div>
      {busy > 0 && (
        <Progress
          value={total ? (sent / total) * 100 : 0}
          aria-label="All uploads"
          className="rounded-none"
        />
      )}
      <ul className="max-h-[28rem] divide-y overflow-y-auto">
        {shown.slice(0, SHOWN).map((entry) => (
          <Line key={entry.key} entry={entry} onNeedFiles={ask} />
        ))}
        {entries.length > SHOWN && (
          <li className="px-4 py-2.5 text-xs text-muted-foreground">
            and {plural(entries.length - SHOWN, "more", "more")}
          </li>
        )}
      </ul>
      <input
        ref={fileInput}
        type="file"
        hidden
        aria-label="Choose the file again"
        onChange={(e) => (given(e.target.files), (e.target.value = ""))}
      />
      <input
        ref={folderInput}
        type="file"
        hidden
        aria-label="Choose the folder again"
        {...{ webkitdirectory: "" }}
        onChange={(e) => (given(e.target.files), (e.target.value = ""))}
      />
    </>
  )
}

const Line = memo(function Line({
  entry,
  onNeedFiles,
}: {
  entry: UploadEntry
  onNeedFiles: (entry: string, folder: boolean) => void
}) {
  const { pause, resume, cancel, remove } = useUploadStore.getState()
  const folder = entry.kind === "folder"
  const status = folder ? entry.status : entry.item.status
  const size = folder ? entry.size : entry.item.size
  const sent = folder
    ? entry.sent
    : entry.item.status === "done"
      ? entry.item.size
      : entry.item.sent
  const note = folder ? entry.note : entry.item.note
  const name = folder ? entry.group.name : baseName(entry.item.key)
  const bucketId = folder ? entry.group.bucketId : entry.item.bucketId
  const where = folder
    ? entry.group.base + entry.group.name + "/"
    : entry.item.key.slice(0, entry.item.key.lastIndexOf("/") + 1)
  const bucketName = folder ? entry.group.bucketName : entry.item.bucketName
  const share = size ? Math.floor((sent / size) * 100) : 0

  const bytes = `${formatBytes(sent)} of ${formatBytes(size)}`
  const count = folder
    ? `${formatNumber(entry.done)} of ${plural(entry.files, "file")}`
    : ""
  const line1 = {
    waiting: folder ? `${count} · waiting` : "Waiting",
    uploading: folder
      ? `${count} · ${bytes} · ${share}%`
      : `${bytes} · ${share}%`,
    finishing: folder ? `${count} · ${bytes}` : "Finishing…",
    done: folder
      ? `${plural(entry.files, "file")} · ${formatBytes(size)}`
      : formatBytes(size),
    failed: folder
      ? `${plural(entry.failed, "file")} failed · ${formatNumber(entry.done)} of ${formatNumber(entry.files)} uploaded`
      : (note ?? "Failed"),
    paused: folder ? `Paused · ${count} · ${share}%` : `Paused · ${bytes}`,
    cancelled: "Cancelled",
  }[status]
  // What it is doing: waiting out a lost connection, or the file going up now
  const line2 =
    note && status === "uploading"
      ? note
      : folder && status === "uploading" && entry.current
        ? entry.current
        : null

  const onResume = async () => {
    const r = await resume(entry.key)
    if (!r.ok) onNeedFiles(entry.key, r.folder)
  }
  const canPause = status === "uploading" || status === "waiting"
  const canResume = status === "paused" || status === "failed"

  return (
    <li className="flex items-start gap-3 py-3 pr-2 pl-4">
      {folder ? (
        <Folder
          aria-hidden="true"
          className="mt-0.5 size-5 shrink-0 fill-amber-400/30 text-amber-500"
        />
      ) : (
        <FileIcon
          aria-hidden="true"
          className="mt-0.5 size-5 shrink-0 text-muted-foreground"
        />
      )}
      <div className="min-w-0 flex-1">
        <p
          className={`truncate text-sm font-medium ${status === "cancelled" ? "text-muted-foreground line-through" : ""}`}
          title={`${bucketName}/${where}${folder ? "" : name}`}
        >
          {status === "done" ? (
            <Link
              href={`/buckets/${bucketId}${where ? `?path=${encodeURIComponent(where)}` : ""}`}
              className="hover:underline"
            >
              {name}
            </Link>
          ) : (
            name
          )}
        </p>
        <p
          className={`truncate text-xs tabular-nums ${status === "failed" ? "text-destructive" : status === "paused" ? AMBER : "text-muted-foreground"}`}
        >
          {line1}
        </p>
        {(status === "uploading" ||
          status === "waiting" ||
          status === "paused") && (
          <Progress
            value={share}
            aria-label={name}
            className={`mt-1.5 ${status === "paused" ? "opacity-60" : ""}`}
          />
        )}
        {line2 && (
          <p
            className={`mt-1 truncate text-xs ${note ? AMBER : "text-muted-foreground"}`}
          >
            {line2}
          </p>
        )}
        {!folder && status !== "done" && status !== "cancelled" && (
          <p className="mt-0.5 truncate text-xs text-muted-foreground">
            to {bucketName}/{where}
          </p>
        )}
      </div>
      <div className="flex shrink-0 items-center">
        {canPause && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Pause ${name}`}
            title="Pause"
            onClick={() => pause(entry.key)}
          >
            <Pause aria-hidden="true" />
          </Button>
        )}
        {canResume && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Resume ${name}`}
            title="Resume"
            onClick={() => void onResume()}
          >
            {status === "failed" ? (
              <RotateCw aria-hidden="true" />
            ) : (
              <Play aria-hidden="true" />
            )}
          </Button>
        )}
        {canPause || canResume ? (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Cancel ${name}`}
            title="Cancel"
            onClick={() => cancel(entry.key)}
          >
            <Ban aria-hidden="true" />
          </Button>
        ) : status === "done" ? (
          <Check
            aria-label="Uploaded"
            className="text-success mx-1.5 size-4 shrink-0"
          />
        ) : (
          status !== "finishing" && (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Remove ${name} from the list`}
              title="Remove from the list"
              onClick={() => remove(entry.key)}
            >
              <X aria-hidden="true" />
            </Button>
          )
        )}
      </div>
    </li>
  )
})
