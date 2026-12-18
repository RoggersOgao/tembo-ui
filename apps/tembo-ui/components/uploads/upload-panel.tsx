"use client"

// The uploads, in the top bar, as a browser shows its downloads: how far they are at a glance, and the list on demand.
// A folder is one line, as a file manager shows a copy: its name, and below it how far it is and what it is doing.
// Nothing leaves the list by itself; cancelled ones stay, paused ones resume.

import { memo, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useAuth } from "@intellisirn/auth-next/client"
import {
  Ban,
  Check,
  CircleAlert,
  File as FileIcon,
  Folder,
  Pause,
  Play,
  RotateCw,
  Trash2,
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
import { useDeleteStore, type DeleteTask } from "@/stores/delete-store"
import { WavyProgress } from "./wavy-progress"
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
  const tasks = useDeleteStore((s) => s.tasks)
  const loadDeletes = useDeleteStore((s) => s.load)
  const deleting = tasks.filter((t) => t.status === "running")

  useEffect(() => {
    if (!user?.id) return
    void load(user.id)
    loadDeletes(user.id)
  }, [user?.id, load, loadDeletes])

  // Closing the tab pauses the uploads: ask first
  useEffect(() => {
    if (!busy) return
    const ask = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener("beforeunload", ask)
    return () => window.removeEventListener("beforeunload", ask)
  }, [busy])

  if (!entries.length && !tasks.length) return null
  // With no upload going, a delete going shows instead
  const showDelete = !busy && deleting.length > 0
  const gone = deleting.reduce((a, t) => a + t.deleted, 0)
  const toGo = deleting.reduce((a, t) => a + t.total, 0)
  const share = showDelete ? (toGo ? gone / toGo : 0) : total ? sent / total : 1
  const title = showDelete
    ? `Deleting ${plural(toGo, "file")}`
    : busy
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
            className="h-10 gap-2 px-2"
            aria-label={`${title}${busy ? `, ${Math.floor(share * 100)}% sent` : ""}. Show the uploads`}
          >
            <WavyProgress
              value={share * 100}
              moving={(busy > 0 || showDelete) && !offline}
              size={30}
            >
              {offline ? (
                <WifiOff aria-hidden="true" className={`size-3.5 ${AMBER}`} />
              ) : showDelete ? (
                <Trash2
                  aria-hidden="true"
                  className="size-3.5 text-destructive"
                />
              ) : busy ? (
                <Upload aria-hidden="true" className="size-3.5" />
              ) : paused ? (
                <Pause aria-hidden="true" className={`size-3.5 ${AMBER}`} />
              ) : failed ? (
                <CircleAlert
                  aria-hidden="true"
                  className="size-3.5 text-destructive"
                />
              ) : (
                <Check aria-hidden="true" className="text-success size-3.5" />
              )}
            </WavyProgress>
            <span className="hidden flex-col items-start gap-0.5 text-xs leading-none tabular-nums sm:flex">
              <span className="font-medium">
                {showDelete
                  ? `Deleting ${formatNumber(gone)} of ${formatNumber(toGo)}`
                  : busy || paused
                    ? `${formatNumber(done)} of ${formatNumber(files)}`
                    : title}
              </span>
              {(busy > 0 || paused > 0 || showDelete) && (
                <span className="text-muted-foreground">
                  {Math.floor(share * 100)}%
                  {paused && !busy && !showDelete ? " · paused" : ""}
                </span>
              )}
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
  const { clear, clearAll, resumeWith } = useUploadStore.getState()
  const { busy, failed, paused, size: total, sent } = totals
  const tasks = useDeleteStore((s) => s.tasks)
  const deletes = useDeleteStore.getState()
  const deleting = tasks.filter((t) => t.status === "running").length
  const deletesDone = tasks.length - deleting
  // Resume asks for the files again when the browser no longer has them: a folder as a folder, a file as a file
  const folderInput = useRef<HTMLInputElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  // Clearing what is still going asks once more, on the button itself
  const [sure, setSure] = useState(false)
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
  const finished =
    entries.filter((e) => status(e) === "done" || status(e) === "cancelled")
      .length + deletesDone
  const all = entries.length + tasks.length
  const stopping = busy + paused + failed + deleting
  const clearFinished = () => {
    clear()
    for (const t of tasks) if (t.status !== "running") deletes.remove(t.id)
  }
  const clearEverything = () => {
    clearAll()
    deletes.clear()
  }

  return (
    <>
      <div className="flex items-center gap-2 border-b px-4 py-3">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium" role="status">
            {title}
          </p>
          <p className="text-xs text-muted-foreground tabular-nums">
            {total > 0 && `${formatBytes(sent)} of ${formatBytes(total)}`}
            {failed > 0 &&
              (busy > 0 || paused > 0) &&
              ` · ${formatNumber(failed)} failed`}
          </p>
        </div>
        {finished > 0 && finished < all && (
          <Button variant="ghost" size="sm" onClick={clearFinished}>
            Clear finished
          </Button>
        )}
        {stopping > 0 ? (
          <Button
            variant="ghost"
            size="sm"
            className={sure ? "text-destructive hover:text-destructive" : ""}
            onClick={() =>
              sure ? (clearEverything(), setSure(false)) : setSure(true)
            }
            onBlur={() => setSure(false)}
          >
            {sure ? `Stop ${plural(stopping, "task")} and clear?` : "Clear all"}
          </Button>
        ) : (
          <Button variant="ghost" size="sm" onClick={clearEverything}>
            Clear all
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
        {tasks.map((task) => (
          <DeleteLine key={task.id} task={task} />
        ))}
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

/** A delete going on in the background: how far it is, and a way to stop it. */
function DeleteLine({ task }: { task: DeleteTask }) {
  const { cancel, remove } = useDeleteStore.getState()
  const share = task.total ? Math.floor((task.deleted / task.total) * 100) : 0
  const said = {
    running:
      task.deleted === 0 && task.folders.length
        ? `Finding what is inside… ${plural(task.total, "file")} so far`
        : `Deleting · ${formatNumber(task.deleted)} of ${plural(task.total, "file")} · ${share}%`,
    done: `${plural(task.deleted, "file")} deleted`,
    failed: task.note ?? "Deleting stopped",
    cancelled: `Cancelled · ${plural(task.deleted, "file")} deleted`,
  }[task.status]
  return (
    <li className="flex items-start gap-3 py-3 pr-2 pl-4">
      <Trash2
        aria-hidden="true"
        className="mt-0.5 size-5 shrink-0 text-destructive"
      />
      <div className="min-w-0 flex-1">
        <p
          className={`truncate text-sm font-medium ${task.status === "cancelled" ? "text-muted-foreground line-through" : ""}`}
          title={`${task.bucketName}: ${task.label}`}
        >
          {task.label}
        </p>
        <p
          className={`truncate text-xs tabular-nums ${task.status === "failed" ? "text-destructive" : "text-muted-foreground"}`}
        >
          {said}
        </p>
        {task.status === "running" && (
          <Progress
            value={share}
            aria-label={`Deleting ${task.label}`}
            className="mt-1.5"
          />
        )}
        {task.status === "running" && task.note && (
          <p className={`mt-1 truncate text-xs ${AMBER}`}>{task.note}</p>
        )}
        <p className="mt-0.5 truncate text-xs text-muted-foreground">
          from {task.bucketName}
        </p>
      </div>
      {task.status === "running" ? (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Stop deleting ${task.label}`}
          title="Stop"
          onClick={() => cancel(task.id)}
        >
          <Ban aria-hidden="true" />
        </Button>
      ) : task.status === "done" ? (
        <Check
          aria-label="Deleted"
          className="text-success mx-1.5 size-4 shrink-0"
        />
      ) : (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Remove ${task.label} from the list`}
          title="Remove from the list"
          onClick={() => remove(task.id)}
        >
          <X aria-hidden="true" />
        </Button>
      )}
    </li>
  )
}
