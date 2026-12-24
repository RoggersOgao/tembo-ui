"use client"

import { CircleAlert, Download, Link2, Trash2 } from "lucide-react"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@workspace/ui/components/alert"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@workspace/ui/components/sheet"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { CopyButton } from "@/components/common/copy-button"
import { useObjectDetails, useObjectText } from "@/hooks/use-objects"
import { storageApi } from "@/lib/api/storage.api"
import { formatBytes, formatDateTime } from "@/lib/format"
import type { Entry, EntryAction } from "./columns"
import { hasThumbnail, previewOf } from "./file-kind"
import { FileThumb } from "./file-thumb"
import { ObjectStorage } from "./object-storage"
import { Versions } from "./versions"
import { Can } from "@/components/common/can"

interface Props {
  bucketId: string
  entry: Entry | null
  onClose: () => void
  onAction: (entry: Entry, action: EntryAction) => void
}

export function ObjectSheet({ bucketId, entry, onClose, onAction }: Props) {
  return (
    <Sheet open={!!entry} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="w-full gap-0 sm:max-w-lg">
        {entry && (
          <>
            <SheetHeader className="border-b pr-12">
              <SheetTitle className="break-all">{entry.name}</SheetTitle>
              <SheetDescription>{formatBytes(entry.size)}</SheetDescription>
            </SheetHeader>
            <Body
              key={entry.key}
              bucketId={bucketId}
              entry={entry}
              onRenamed={onClose}
            />
            <SheetFooter className="flex-row flex-wrap border-t">
              <Button onClick={() => onAction(entry, "download")}>
                <Download aria-hidden="true" /> Download
              </Button>
              <Can permission="files.share">
                <Button
                  variant="outline"
                  onClick={() => onAction(entry, "share")}
                >
                  <Link2 aria-hidden="true" /> Share link
                </Button>
              </Can>
              <Can permission="files.delete">
                <Button
                  variant="destructive"
                  className="ml-auto"
                  onClick={() => onAction(entry, "delete")}
                >
                  <Trash2 aria-hidden="true" /> Delete
                </Button>
              </Can>
            </SheetFooter>
          </>
        )}
      </SheetContent>
    </Sheet>
  )
}

function Body({
  bucketId,
  entry,
  onRenamed,
}: {
  bucketId: string
  entry: Entry
  onRenamed: () => void
}) {
  const { data, error } = useObjectDetails(bucketId, entry.key)
  const facts = data && [
    { label: "Path", value: data.key },
    { label: "Type", value: data.contentType },
    {
      label: "Size",
      value: `${formatBytes(data.size)} (${data.size.toLocaleString("en")} bytes)`,
    },
    {
      label: "Modified",
      value: entry.modifiedAt ? formatDateTime(entry.modifiedAt) : "Unknown",
    },
    { label: "ETag", value: data.etag },
    ...(Object.keys(data.tags).length
      ? [
          {
            label: "Tags",
            value: Object.entries(data.tags)
              .map(([k, v]) => `${k}: ${v}`)
              .join(", "),
          },
        ]
      : []),
  ]
  return (
    <div className="flex-1 overflow-y-auto p-4">
      {error ? (
        <p className="text-sm text-destructive">{error.message}</p>
      ) : !facts ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <div className="grid gap-5">
          {data.damaged && (
            <Alert variant="destructive">
              <CircleAlert aria-hidden="true" />
              <AlertTitle>This file is damaged</AlertTitle>
              <AlertDescription>
                A check on {formatDateTime(data.damaged.foundAt)} found that its
                bytes changed on the disk after it was written. Upload a good
                copy, or restore an older version if there is one.
              </AlertDescription>
            </Alert>
          )}
          {(!["GLACIER", "DEEP_ARCHIVE"].includes(data.storageClass) ||
            data.readableUntil) && (
            <Preview
              bucketId={bucketId}
              objectKey={entry.key}
              size={data.size}
              contentType={data.contentType}
              etag={data.etag}
            />
          )}
          <dl className="grid gap-3 text-sm">
            {facts.map((f) => (
              <div key={f.label} className="grid grid-cols-[5.5rem_1fr] gap-3">
                <dt className="text-muted-foreground">{f.label}</dt>
                <dd className="break-all">{f.value}</dd>
              </div>
            ))}
          </dl>
          {data.publicUrl && (
            <div className="grid gap-2 rounded-lg border bg-muted/50 p-3 text-sm">
              <p className="font-medium">Anyone can open this file</p>
              <div className="flex gap-2">
                <Input
                  readOnly
                  value={data.publicUrl}
                  aria-label="Public address"
                  onFocus={(e) => e.target.select()}
                  className="font-mono text-xs"
                />
                <CopyButton text={data.publicUrl} />
              </div>
            </div>
          )}
          <Can permission="files.update">
            <ObjectStorage
              bucketId={bucketId}
              file={data}
              onRenamed={onRenamed}
            />
          </Can>
          <Versions bucketId={bucketId} objectKey={entry.key} />
        </div>
      )}
    </div>
  )
}

const frame = "max-h-96 w-full rounded-lg border bg-muted/50"

function Preview({
  bucketId,
  objectKey,
  size,
  contentType,
  etag,
}: {
  bucketId: string
  objectKey: string
  size: number
  contentType: string
  etag: string
}) {
  const kind = size > 0 ? previewOf(contentType) : null
  const text = useObjectText(bucketId, objectKey, kind === "text")
  const src = storageApi.contentUrl(bucketId, objectKey, { preview: true })
  if (kind === "image") {
    // Private and any size: the image optimizer can neither read nor help it
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" className={`${frame} object-contain`} />
  }
  if (kind === "video")
    return <video src={src} controls preload="metadata" className={frame} />
  if (kind === "audio")
    return <audio src={src} controls preload="metadata" className="w-full" />
  if (kind === "pdf")
    return <iframe src={src} title="Preview" className={`${frame} h-96`} />
  if (kind === "text") {
    if (text.error) return null
    return text.data === undefined ? (
      <Skeleton className="h-40 w-full" />
    ) : (
      <pre className={`${frame} overflow-auto p-3 font-mono text-xs`}>
        {text.data}
      </pre>
    )
  }
  // The browser cannot open it (an office document, a video it does not play): the server's picture of it
  if (size > 0 && hasThumbnail(objectKey)) {
    return (
      <FileThumb
        bucketId={bucketId}
        objectKey={objectKey}
        etag={etag}
        width={640}
        className={`${frame} flex aspect-[4/3] py-4`}
      />
    )
  }
  return null
}
