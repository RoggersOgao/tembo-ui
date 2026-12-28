"use client"

// A file opened: a large dialog in the same double frame as every dialog, the file itself on the left (a video in the
// player, a PDF or office document to read, a picture, text) and what there is to know about it on the right.

import { useEffect, useMemo, useRef, useState } from "react"
import { MediaPlayer, type HlsLike } from "@intellisirn/media-player"
import "@intellisirn/media-player/styles.css"
import {
  Archive,
  CircleAlert,
  Download,
  FileQuestion,
  Link2,
  Trash2,
} from "lucide-react"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@workspace/ui/components/alert"
import { Button } from "@workspace/ui/components/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@workspace/ui/components/dialog"
import { Input } from "@workspace/ui/components/input"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { cn } from "@workspace/ui/lib/utils"
import { Can } from "@/components/common/can"
import { CopyButton } from "@/components/common/copy-button"
import {
  useDocumentPdf,
  useObjectDetails,
  useObjectText,
} from "@/hooks/use-objects"
import { useStream } from "@/hooks/use-objects"
import { storageApi, type FileDetails } from "@/lib/api/storage.api"
import { formatBytes, formatDateTime } from "@/lib/format"
import type { Entry, EntryAction } from "./columns"
import { hasThumbnail, isOffice, previewOf } from "./file-kind"
import { FileThumb } from "./file-thumb"
import { ObjectStorage } from "./object-storage"
import { Versions } from "./versions"
import { ZoomPreview, zoomable } from "./zoom-preview"

interface Props {
  bucketId: string
  entry: Entry | null
  onClose: () => void
  onAction: (entry: Entry, action: EntryAction) => void
}

export function ObjectViewer({ bucketId, entry, onClose, onAction }: Props) {
  return (
    <Dialog open={!!entry} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className={cn(
          "flex flex-col gap-0 overflow-hidden p-0",
          "h-[min(60rem,calc(100dvh-2rem))] w-[min(96rem,calc(100vw-2rem))] max-w-none sm:max-w-none",
          "sm:h-[min(60rem,calc(100dvh-4rem))] sm:w-[min(96rem,calc(100vw-4rem))]"
        )}
      >
        {entry && (
          <Viewer
            key={entry.key}
            bucketId={bucketId}
            entry={entry}
            onClose={onClose}
            onAction={onAction}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function Viewer({
  bucketId,
  entry,
  onClose,
  onAction,
}: {
  bucketId: string
  entry: Entry
  onClose: () => void
  onAction: (entry: Entry, action: EntryAction) => void
}) {
  const { data, error } = useObjectDetails(bucketId, entry.key)
  const folder = entry.key.includes("/")
    ? entry.key.slice(0, entry.key.lastIndexOf("/") + 1)
    : ""
  return (
    <>
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b py-3 pr-14 pl-5">
        <div className="min-w-0 flex-1">
          <DialogTitle className="truncate text-base">{entry.name}</DialogTitle>
          <DialogDescription className="truncate text-xs">
            {[
              formatBytes(entry.size),
              data?.contentType,
              entry.modifiedAt && formatDateTime(entry.modifiedAt),
              folder && `in ${folder}`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </DialogDescription>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" onClick={() => onAction(entry, "download")}>
            <Download aria-hidden="true" /> Download
          </Button>
          <Can permission="files.share">
            <Button
              size="sm"
              variant="outline"
              onClick={() => onAction(entry, "share")}
            >
              <Link2 aria-hidden="true" /> Share
            </Button>
          </Can>
          <Can permission="files.delete">
            <Button
              size="icon-sm"
              variant="ghost"
              className="text-destructive hover:bg-destructive/10 hover:text-destructive"
              aria-label="Delete"
              onClick={() => onAction(entry, "delete")}
            >
              <Trash2 aria-hidden="true" />
            </Button>
          </Can>
        </div>
      </header>

      <div className="grid min-h-0 flex-1 grid-rows-[minmax(16rem,55%)_minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_23rem] lg:grid-rows-1">
        <section
          aria-label="Preview"
          className="relative min-h-0 min-w-0 bg-zinc-100 dark:bg-zinc-900/60"
        >
          {error ? (
            <Message icon={CircleAlert} title="This file could not be opened">
              {error.message}
            </Message>
          ) : !data ? (
            <Skeleton className="absolute inset-4 rounded-xl" />
          ) : (
            <Preview bucketId={bucketId} entry={entry} file={data} />
          )}
        </section>

        <aside
          aria-label="Details"
          className="min-h-0 overflow-y-auto border-t p-5 lg:border-t-0 lg:border-l"
        >
          {error ? null : !data ? (
            <DetailsSkeleton />
          ) : (
            <Details
              bucketId={bucketId}
              entry={entry}
              file={data}
              onRenamed={onClose}
            />
          )}
        </aside>
      </div>
    </>
  )
}

function Details({
  bucketId,
  entry,
  file,
  onRenamed,
}: {
  bucketId: string
  entry: Entry
  file: FileDetails
  onRenamed: () => void
}) {
  const facts = [
    { label: "Path", value: file.key },
    { label: "Type", value: file.contentType },
    {
      label: "Size",
      value: `${formatBytes(file.size)} (${file.size.toLocaleString("en")} bytes)`,
    },
    {
      label: "Modified",
      value: entry.modifiedAt ? formatDateTime(entry.modifiedAt) : "Unknown",
    },
    { label: "Storage", value: storageName(file) },
    { label: "Encryption", value: ENCRYPTION[file.encryption] },
    { label: "ETag", value: file.etag },
    ...(Object.keys(file.tags).length
      ? [
          {
            label: "Tags",
            value: Object.entries(file.tags)
              .map(([k, v]) => `${k}: ${v}`)
              .join(", "),
          },
        ]
      : []),
  ]
  return (
    <div className="grid gap-6">
      {file.damaged && (
        <Alert variant="destructive">
          <CircleAlert aria-hidden="true" />
          <AlertTitle>This file is damaged</AlertTitle>
          <AlertDescription>
            A check on {formatDateTime(file.damaged.foundAt)} found that its
            bytes changed on the disk after it was written. Upload a good copy,
            or restore an older version if there is one.
          </AlertDescription>
        </Alert>
      )}
      <section className="grid gap-3">
        <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
          Information
        </h3>
        <dl className="grid gap-2.5 text-sm">
          {facts.map((f) => (
            <div key={f.label} className="grid grid-cols-[5.5rem_1fr] gap-3">
              <dt className="text-muted-foreground">{f.label}</dt>
              <dd className="min-w-0 break-all">{f.value}</dd>
            </div>
          ))}
        </dl>
      </section>
      {file.publicUrl && (
        <div className="grid gap-2 rounded-lg border bg-muted/50 p-3 text-sm">
          <p className="font-medium">Anyone can open this file</p>
          <div className="flex gap-2">
            <Input
              readOnly
              value={file.publicUrl}
              aria-label="Public address"
              onFocus={(e) => e.target.select()}
              className="font-mono text-xs"
            />
            <CopyButton text={file.publicUrl} />
          </div>
        </div>
      )}
      <Can permission="files.update">
        <ObjectStorage bucketId={bucketId} file={file} onRenamed={onRenamed} />
      </Can>
      <Versions bucketId={bucketId} objectKey={entry.key} />
    </div>
  )
}

const ENCRYPTION: Record<FileDetails["encryption"], string> = {
  none: "None",
  server: "By Tembo",
  kms: "With a managed key",
  customer: "With your own key",
}

const STORAGE: Record<string, string> = {
  STANDARD: "Standard",
  STANDARD_IA: "Infrequent access",
  GLACIER: "Archive",
  DEEP_ARCHIVE: "Deep archive",
}

function storageName(file: FileDetails) {
  const name = STORAGE[file.storageClass] ?? file.storageClass
  return file.readableUntil
    ? `${name}, readable until ${formatDateTime(file.readableUntil)}`
    : name
}

const archived = (file: FileDetails) =>
  file.storageClass !== "STANDARD" &&
  file.storageClass !== "STANDARD_IA" &&
  !file.readableUntil

/** hls.js, fetched only when a stream is played: most pages never need it. */
let hlsLoading: Promise<HlsLike> | null = null
const loadHls = () =>
  (hlsLoading ??= import("hls.js").then((m) => m.default as unknown as HlsLike))

/**
 * A video: its adaptive stream once the engine has made it, with a quality menu and seek-bar pictures; the file
 * itself until then. A new address (the stream becoming ready, or its token renewed) picks up where playback was.
 */
function VideoPreview({
  bucketId,
  entry,
  src,
}: {
  bucketId: string
  entry: Entry
  src: string
}) {
  const stream = useStream(bucketId, entry.key, true).data
  const [hls, setHls] = useState<HlsLike | null>(null)
  const time = useRef(0)
  const playing = useRef(false)
  const ready = stream?.state === "ready" && !!stream.master
  useEffect(() => {
    if (ready) void loadHls().then((h) => setHls(() => h))
  }, [ready])

  // Switched to the stream as soon as it's ready, even under someone watching the file, so the quality menu appears
  // without a reload: playback picks up where it was, playing or paused. A renewed token is switched the same way
  const [source, setSource] = useState<string | null>(null)
  const [resume, setResume] = useState({ time: 0, play: false })
  const wanted = ready && hls ? stream.master : null
  useEffect(() => {
    if (!wanted || wanted === source) return
    setResume({ time: time.current, play: playing.current })
    setSource(wanted)
  }, [wanted, source])

  const making = stream?.state === "queued" || stream?.state === "encoding"
  return (
    <div className="absolute inset-0 p-3 sm:p-4">
      <MediaPlayer
        key={source ?? src}
        src={source ?? src}
        hls={source ? (hls ?? undefined) : undefined}
        poster={source ? (stream?.poster ?? undefined) : undefined}
        thumbnails={source ? (stream?.thumbnails ?? "auto") : "auto"}
        crossOrigin={source ? "anonymous" : undefined}
        startTime={resume.time || undefined}
        autoPlay={resume.play}
        title={entry.name}
        accentColor="var(--primary)"
        style={{ aspectRatio: "auto", height: "100%" }}
        onTimeUpdate={(t) => (time.current = t)}
        onPlay={() => (playing.current = true)}
        onPause={() => (playing.current = false)}
        onEnded={() => (playing.current = false)}
      />
      {making && (
        <div className="pointer-events-none absolute top-6 right-6 rounded-md bg-background/80 px-2.5 py-1 text-xs text-muted-foreground backdrop-blur sm:top-7 sm:right-7">
          {stream.state === "queued"
            ? "Preparing streaming quality…"
            : `Preparing streaming quality… ${Math.round(stream.progress * 100)}%`}
        </div>
      )}
    </div>
  )
}

/** The file itself, as large as the space allows. */
function Preview({
  bucketId,
  entry,
  file,
}: {
  bucketId: string
  entry: Entry
  file: FileDetails
}) {
  const kind = file.size > 0 ? previewOf(file.contentType) : null
  const src = storageApi.contentUrl(bucketId, entry.key, { preview: true })

  if (file.size === 0)
    return (
      <Message icon={FileQuestion} title="This file is empty">
        It holds no bytes, so there is nothing to show.
      </Message>
    )
  if (archived(file))
    return (
      <Message icon={Archive} title="This file is archived">
        Restore it to read it here. Restoring takes a few hours; you can do it
        from the storage settings at the side.
      </Message>
    )

  if (kind === "video")
    return <VideoPreview bucketId={bucketId} entry={entry} src={src} />
  if (kind === "image" && zoomable(file.contentType, file.size))
    return (
      <ZoomPreview
        bucketId={bucketId}
        objectKey={entry.key}
        etag={file.etag}
        src={src}
      />
    )
  if (kind === "image")
    return (
      // Private and any size: the image optimizer can neither read nor help it
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt=""
        className="absolute inset-0 size-full object-contain p-4"
      />
    )
  if (kind === "audio")
    return (
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-6 p-6">
        <FileThumb
          bucketId={bucketId}
          objectKey={entry.key}
          etag={file.etag}
          width={320}
          className="flex h-40 w-32"
        />
        <audio
          src={src}
          controls
          preload="metadata"
          className="w-full max-w-md"
        />
      </div>
    )
  if (kind === "pdf") return <PdfFrame src={src} />
  if (kind === "text")
    return <TextPreview bucketId={bucketId} objectKey={entry.key} />
  if (isOffice(entry.key))
    return <OfficePreview bucketId={bucketId} entry={entry} file={file} />
  return <Fallback bucketId={bucketId} entry={entry} file={file} />
}

function PdfFrame({ src }: { src: string }) {
  return (
    <iframe
      src={src}
      title="Document"
      className="absolute inset-0 size-full border-0 bg-white"
    />
  )
}

function TextPreview({
  bucketId,
  objectKey,
}: {
  bucketId: string
  objectKey: string
}) {
  const text = useObjectText(bucketId, objectKey, true)
  if (text.error)
    return (
      <Message icon={CircleAlert} title="This file could not be read">
        {text.error.message}
      </Message>
    )
  if (text.data === undefined)
    return <Skeleton className="absolute inset-4 rounded-xl" />
  return (
    <pre className="absolute inset-0 overflow-auto p-5 font-mono text-xs leading-relaxed whitespace-pre-wrap">
      {text.data}
    </pre>
  )
}

/** Word, Excel, PowerPoint: made into a PDF by the server, then read like one. */
function OfficePreview({
  bucketId,
  entry,
  file,
}: {
  bucketId: string
  entry: Entry
  file: FileDetails
}) {
  const pdf = useDocumentPdf(bucketId, entry.key, file.etag, true)
  const url = useMemo(
    () => (pdf.data ? URL.createObjectURL(pdf.data) : null),
    [pdf.data]
  )
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url])

  if (url) return <PdfFrame src={url} />
  if (pdf.error)
    return <Fallback bucketId={bucketId} entry={entry} file={file} />
  return <Preparing />
}

/** The conversion can take a few seconds; after that it is kept. */
function Preparing() {
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 2500)
    return () => clearTimeout(timer)
  }, [])
  return (
    <div className="absolute inset-0 flex items-center justify-center p-6">
      <div className="grid w-full max-w-sm justify-items-center gap-4">
        <div className="grid aspect-[8.5/11] w-40 content-start gap-2 rounded-md bg-white p-4 shadow-sm dark:bg-zinc-800">
          <Skeleton className="h-3 w-3/4" />
          <Skeleton className="h-2 w-full" />
          <Skeleton className="h-2 w-full" />
          <Skeleton className="h-2 w-5/6" />
          <Skeleton className="mt-2 h-2 w-full" />
          <Skeleton className="h-2 w-2/3" />
        </div>
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {slow
            ? "Preparing a preview. The first time takes a few seconds…"
            : "Opening the document…"}
        </p>
      </div>
    </div>
  )
}

/** A file the page cannot show: the server's picture of it when there is one, and a way to get it. */
function Fallback({
  bucketId,
  entry,
  file,
}: {
  bucketId: string
  entry: Entry
  file: FileDetails
}) {
  const picture = hasThumbnail(entry.key)
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-5 p-6 text-center">
      <FileThumb
        bucketId={bucketId}
        objectKey={entry.key}
        etag={file.etag}
        width={picture ? 640 : 320}
        className={
          picture ? "flex h-[min(24rem,60%)] w-full max-w-md" : "flex h-40 w-32"
        }
      />
      <div className="grid gap-1">
        <p className="text-sm font-medium">No preview for this file</p>
        <p className="text-sm text-muted-foreground">
          Download it to open it in an app that reads it.
        </p>
      </div>
    </div>
  )
}

function Message({
  icon: Icon,
  title,
  children,
}: {
  icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>
  title: string
  children: React.ReactNode
}) {
  return (
    <div className="absolute inset-0 flex items-center justify-center p-6">
      <div className="grid max-w-sm justify-items-center gap-2 text-center">
        <Icon className="mb-1 size-8 text-muted-foreground" aria-hidden />
        <p className="text-sm font-medium">{title}</p>
        <p className="text-sm text-muted-foreground">{children}</p>
      </div>
    </div>
  )
}

function DetailsSkeleton() {
  return (
    <div className="grid gap-3">
      <Skeleton className="h-3 w-24" />
      {[70, 45, 60, 55, 40, 50, 80].map((w, i) => (
        <div key={i} className="grid grid-cols-[5.5rem_1fr] gap-3">
          <Skeleton className="h-4 w-16" />
          <Skeleton className="h-4" style={{ width: `${w}%` }} />
        </div>
      ))}
      <Skeleton className="mt-4 h-24 w-full rounded-lg" />
      <Skeleton className="h-32 w-full rounded-lg" />
    </div>
  )
}
