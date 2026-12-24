"use client"

// A bucket as a folder: the configurator's project folder, with what a bucket holds drawn on its sheets.
import { Boxes, FileText, History, Lock } from "lucide-react"
import {
  AnimatedFolder,
  type SheetSpec,
} from "@/components/folders/animated-folder"
import { KeyArt, NodesArt } from "@/components/folders/folder-art"
import { useBucketPreviews } from "@/hooks/use-buckets"
import {
  storageApi,
  type Bucket,
  type FolderPreview,
} from "@/lib/api/storage.api"
import { formatBytes, plural, timeAgo } from "@/lib/format"
import { BucketActions } from "./columns"

const BUCKET_SHEETS: readonly SheetSpec[] = [
  {
    label: "Files",
    icon: FileText,
    tint: "from-rose-50 to-white",
    closed: "-14%,6%,-5deg",
    open: "-62%,-58%,-10deg",
  },
  {
    label: "Versions",
    icon: History,
    tint: "from-slate-50 to-white",
    closed: "0%,0%,0deg",
    open: "0%,-82%,0deg",
    art: NodesArt,
    pattern: true,
  },
  {
    label: "Encryption",
    icon: Lock,
    tint: "from-sky-50 to-white",
    closed: "14%,8%,5deg",
    open: "62%,-58%,10deg",
    art: KeyArt,
  },
]

/** The sheets of a folder: its newest files' pictures where it has them, the drawings where it does not. */
export function previewSheets(
  bucketId: string,
  files: FolderPreview["files"]
): SheetSpec[] {
  return BUCKET_SHEETS.map((sheet, i) => {
    const p = files[i]
    // Its name without the folders it is in: shown on the sheet when the picture cannot be drawn
    return p
      ? {
          ...sheet,
          label: p.key.split("/").pop() || p.key,
          image: storageApi.thumbnailUrl(bucketId, p.key, p.etag, 320),
        }
      : sheet
  })
}

export function BucketFolder({
  bucket,
  onRemove,
}: {
  bucket: Bucket
  onRemove: (bucket: Bucket, action: "empty" | "delete") => void
}) {
  // Its newest files, drawn on the sheets as a file manager's folder shows them; an empty bucket keeps the drawings
  const previews =
    useBucketPreviews(bucket.id, bucket.updatedAt, bucket.objectCount > 0).data
      ?.files ?? []
  const sheets = previewSheets(bucket.id, previews)
  const limit =
    bucket.maxSizeGb > 0
      ? ` of ${formatBytes(bucket.maxSizeGb * 1024 ** 3)}`
      : ""
  return (
    <AnimatedFolder
      title={bucket.name}
      subtitle={`Changed ${timeAgo(bucket.updatedAt)}`}
      caption={`${formatBytes(bucket.sizeBytes)}${limit}`}
      captionLabel={plural(bucket.objectCount, "file")}
      href={`/buckets/${bucket.id}`}
      actions={<BucketActions bucket={bucket} onRemove={onRemove} />}
      sheets={sheets}
      badgeIcon={Boxes}
      seed={bucket.id}
    />
  )
}
