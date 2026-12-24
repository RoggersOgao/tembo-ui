import Link from "next/link"
import { ArchiveX, MoreHorizontal, Settings, Trash2 } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu"
import type { Col } from "@/components/data-table/features"
import type { ExportColumn } from "@/components/data-table/export"
import type { FilterDef, SortDef } from "@/components/data-table/use-data-table"
import { formatDate, formatNumber } from "@/lib/format"
import type { Bucket } from "@/lib/api/storage.api"
import { UsageBar } from "./usage-bar"
import { useCan } from "@/hooks/use-account"

export const bucketSorts: readonly SortDef<Bucket>[] = [
  { id: "name", compare: (a, b) => a.name.localeCompare(b.name) },
  { id: "files", compare: (a, b) => a.objectCount - b.objectCount },
  { id: "storage", compare: (a, b) => a.sizeBytes - b.sizeBytes },
  { id: "created", compare: (a, b) => a.createdAt.localeCompare(b.createdAt) },
]
/** How full a bucket is, against the larger of its two limits. */
const fullness = (b: Bucket) =>
  Math.max(
    b.maxSizeGb > 0 ? b.sizeBytes / (b.maxSizeGb * 1024 ** 3) : 0,
    b.objectLimit > 0 ? b.objectCount / b.objectLimit : 0
  )

export const bucketFilters: readonly FilterDef<Bucket>[] = [
  {
    id: "contents",
    label: "Contents",
    options: [
      { value: "files", label: "Holds files" },
      { value: "empty", label: "Empty" },
    ],
    match: (b, v) => (v === "empty" ? b.objectCount === 0 : b.objectCount > 0),
  },
  {
    id: "usage",
    label: "Usage",
    options: [
      { value: "near", label: "Over 80% of a limit" },
      { value: "room", label: "Under 80%" },
    ],
    match: (b, v) => (v === "near" ? fullness(b) >= 0.8 : fullness(b) < 0.8),
  },
]

export const bucketExport: readonly ExportColumn<Bucket>[] = [
  { header: "Name", value: (b) => b.name },
  { header: "Files", value: (b) => b.objectCount },
  { header: "Size (bytes)", value: (b) => b.sizeBytes },
  { header: "Size limit (GB)", value: (b) => b.maxSizeGb },
  { header: "File limit", value: (b) => b.objectLimit },
  { header: "Created", value: (b) => b.createdAt },
]

export const bucketColumns = (
  onRemove: (bucket: Bucket, action: "empty" | "delete") => void
): Col<Bucket>[] => [
  {
    id: "name",
    header: "Name",
    enableHiding: false,
    cell: ({ row }) => (
      <Link
        href={`/buckets/${row.original.id}`}
        className="font-medium hover:underline"
      >
        {row.original.name}
      </Link>
    ),
  },
  {
    id: "files",
    header: "Files",
    cell: ({ row }) => (
      <span className="tabular-nums">
        {formatNumber(row.original.objectCount)}
      </span>
    ),
  },
  {
    id: "storage",
    header: "Storage",
    size: 280,
    cell: ({ row }) => (
      <div className="min-w-56">
        <UsageBar bucket={row.original} />
      </div>
    ),
  },
  {
    id: "created",
    header: "Created",
    cell: ({ row }) => (
      <span className="text-muted-foreground">
        {formatDate(row.original.createdAt)}
      </span>
    ),
  },
  {
    id: "actions",
    header: () => <span className="sr-only">Actions</span>,
    enableHiding: false,
    size: 48,
    cell: ({ row: { original: bucket } }) => (
      <BucketActions bucket={bucket} onRemove={onRemove} />
    ),
  },
]

/** What can be done with a bucket, from its row in the list or its folder. */
export function BucketActions({
  bucket,
  onRemove,
}: {
  bucket: Bucket
  onRemove: (bucket: Bucket, action: "empty" | "delete") => void
}) {
  // Emptying and deleting only for a role that may
  const removable = useCan("buckets.delete")
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Actions for ${bucket.name}`}
          >
            <MoreHorizontal aria-hidden="true" />
          </Button>
        }
      />
      <DropdownMenuContent align="end" className="w-44">
        <DropdownMenuItem
          render={<Link href={`/buckets/${bucket.id}?tab=settings`} />}
        >
          <Settings aria-hidden="true" /> Settings
        </DropdownMenuItem>
        {removable && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              disabled={bucket.objectCount === 0}
              onClick={() => onRemove(bucket, "empty")}
            >
              <ArchiveX aria-hidden="true" /> Empty
            </DropdownMenuItem>
            <DropdownMenuItem
              variant="destructive"
              onClick={() => onRemove(bucket, "delete")}
            >
              <Trash2 aria-hidden="true" /> Delete
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
