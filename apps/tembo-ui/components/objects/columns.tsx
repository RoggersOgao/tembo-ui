import Link from "next/link"
import {
  Download,
  Folder,
  FolderInput,
  History,
  PenLine,
  Info,
  Link2,
  MoreHorizontal,
  Trash2,
} from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu"
import type { ExportColumn } from "@/components/data-table/export"
import type { Col } from "@/components/data-table/features"
import { selectColumn } from "@/components/data-table/select-column"
import type { SortDef } from "@/components/data-table/use-data-table"
import { formatBytes, formatDateTime } from "@/lib/format"
import { iconFor } from "./file-kind"
import { FileThumb } from "./file-thumb"

/** A line in the file list. A folder's key ends in a slash. */
export interface Entry {
  kind: "folder" | "file"
  key: string
  name: string
  size: number
  modifiedAt: string | null
  /** A file's version, for its picture; empty for a folder. */
  etag: string
}
export type EntryAction =
  | "open"
  | "download"
  | "share"
  | "move"
  | "rename"
  | "delete"
  | "restore"

export const entrySorts: readonly SortDef<Entry>[] = [
  {
    id: "name",
    compare: (a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true }),
  },
  { id: "size", compare: (a, b) => a.size - b.size },
  {
    id: "modified",
    compare: (a, b) => (a.modifiedAt ?? "").localeCompare(b.modifiedAt ?? ""),
  },
]
export const entryExport: readonly ExportColumn<Entry>[] = [
  { header: "Path", value: (e) => e.key },
  { header: "Kind", value: (e) => e.kind },
  { header: "Size (bytes)", value: (e) => (e.kind === "file" ? e.size : null) },
  { header: "Modified", value: (e) => e.modifiedAt },
]

export const entryColumns = (
  bucketId: string,
  folderHref: (key: string) => string,
  act: (entry: Entry, action: EntryAction) => void,
  /** What the person's role allows: the menu leaves out the rest */
  may: {
    share: boolean
    update: boolean
    delete: boolean
    /** Put back from a snapshot */
    restore?: boolean
    /** The Details item: a file of the past has no details to show */
    details?: boolean
  },
  /** A snapshot's files: no pictures (they would be of the files there now), nothing to select */
  look: { thumbs?: boolean; select?: boolean } = {}
): Col<Entry>[] => [
  ...(look.select === false ? [] : [selectColumn<Entry>()]),
  {
    id: "name",
    header: "Name",
    enableHiding: false,
    size: 480,
    cell: ({ row: { original: e } }) => {
      const Icon = e.kind === "folder" ? Folder : iconFor(e.name)
      const className =
        "flex max-w-[min(34rem,60vw)] items-center gap-2.5 text-left font-medium hover:underline"
      const inside = (
        <>
          {e.kind === "folder" || e.size === 0 || look.thumbs === false ? (
            <Icon
              aria-hidden="true"
              className={`size-4 shrink-0 ${e.kind === "folder" ? "fill-chart-storage/20 text-chart-storage" : "text-muted-foreground"}`}
            />
          ) : (
            <FileThumb
              bucketId={bucketId}
              objectKey={e.key}
              etag={e.etag}
              className="-my-1.5 size-8"
            />
          )}
          <span className="truncate" title={e.name}>
            {e.name}
          </span>
        </>
      )
      return e.kind === "folder" ? (
        <Link href={folderHref(e.key)} className={className}>
          {inside}
        </Link>
      ) : (
        <button
          type="button"
          onClick={() => act(e, "open")}
          className={className}
        >
          {inside}
        </button>
      )
    },
  },
  {
    id: "size",
    header: "Size",
    cell: ({ row: { original: e } }) => (
      <span className="text-muted-foreground tabular-nums">
        {e.kind === "file" ? formatBytes(e.size) : "–"}
      </span>
    ),
  },
  {
    id: "modified",
    header: "Modified",
    cell: ({ row: { original: e } }) => (
      <span className="text-muted-foreground">
        {e.modifiedAt ? formatDateTime(e.modifiedAt) : "–"}
      </span>
    ),
  },
  {
    id: "actions",
    header: () => <span className="sr-only">Actions</span>,
    enableHiding: false,
    size: 48,
    cell: ({ row: { original: e } }) => (
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Actions for ${e.name}`}
            >
              <MoreHorizontal aria-hidden="true" />
            </Button>
          }
        />
        <DropdownMenuContent align="end" className="w-44">
          {e.kind === "file" && (
            <>
              {may.details !== false && (
                <DropdownMenuItem onClick={() => act(e, "open")}>
                  <Info aria-hidden="true" /> Details
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onClick={() => act(e, "download")}>
                <Download aria-hidden="true" /> Download
              </DropdownMenuItem>
              {may.share && (
                <DropdownMenuItem onClick={() => act(e, "share")}>
                  <Link2 aria-hidden="true" /> Share link
                </DropdownMenuItem>
              )}
            </>
          )}
          {may.restore && (
            <DropdownMenuItem onClick={() => act(e, "restore")}>
              <History aria-hidden="true" /> Restore…
            </DropdownMenuItem>
          )}
          {may.update && (
            <>
              {e.kind === "folder" && (
                <DropdownMenuItem onClick={() => act(e, "rename")}>
                  <PenLine aria-hidden="true" /> Rename
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onClick={() => act(e, "move")}>
                <FolderInput aria-hidden="true" /> Move to…
              </DropdownMenuItem>
            </>
          )}
          {may.delete && (e.kind === "file" || may.update) && (
            <DropdownMenuSeparator />
          )}
          {may.delete && (
            <DropdownMenuItem
              variant="destructive"
              onClick={() => act(e, "delete")}
            >
              <Trash2 aria-hidden="true" /> Delete
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    ),
  },
]
