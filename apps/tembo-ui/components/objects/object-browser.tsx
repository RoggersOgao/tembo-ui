"use client"

import { useCallback, useMemo, useRef, useState, type DragEvent } from "react"
import { useRouter } from "next/navigation"
import {
  ChevronDown,
  FileUp,
  FolderPlus,
  FolderUp,
  LayoutGrid,
  Trash2,
  Upload,
} from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu"
import { toast } from "@workspace/ui/components/toast"
import { LoadError } from "@/components/common/load-error"
import { useConfirm } from "@/components/common/use-confirm"
import { DataTable } from "@/components/data-table/data-table"
import { useDataTable } from "@/components/data-table/use-data-table"
import { ViewToggle, useViewMode } from "@/components/data-table/view-toggle"
import { Checkbox } from "@workspace/ui/components/checkbox"
import { cn } from "@workspace/ui/lib/utils"
import {
  downloadObject,
  useDeleteObjects,
  useObjects,
} from "@/hooks/use-objects"
import type { Bucket } from "@/lib/api/storage.api"
import { fromDrop, fromPicker, type PickedFile } from "@/lib/dropped-files"
import { sayFailed } from "@/lib/fail"
import { baseName, formatNumber, plural } from "@/lib/format"
import { useUploadStore } from "@/stores/upload-store"
import {
  entryColumns,
  entryExport,
  entrySorts,
  type Entry,
  type EntryAction,
} from "./columns"
import { FileThumb } from "./file-thumb"
import { FolderTile } from "./folder-tile"
import { NewFolderDialog } from "./new-folder-dialog"
import { ObjectSheet } from "./object-sheet"
import { PathBar } from "./path-bar"
import { ShareDialog } from "./share-dialog"

const isFolder = (e: Entry) => e.kind === "folder"

export function ObjectBrowser({
  bucket,
  path,
  keepsVersions,
}: {
  bucket: Bucket
  path: string
  keepsVersions: boolean
}) {
  const router = useRouter()
  const upload = useUploadStore((s) => s.add)
  const {
    data,
    isPending,
    error,
    refetch,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
  } = useObjects(bucket.id, path)
  const { mutate: remove, isPending: isDeleting } = useDeleteObjects(bucket.id)
  const [confirm, confirmDialog] = useConfirm()
  const [opened, setOpened] = useState<string | null>(null)
  const [sharing, setSharing] = useState<string | null>(null)
  const [newFolder, setNewFolder] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [view, setView] = useViewMode("tembo.files.view", "list")
  const depth = useRef(0)
  const files = useRef<HTMLInputElement>(null)
  const folder = useRef<HTMLInputElement>(null)

  const href = (to: string) =>
    `/buckets/${bucket.id}${to ? `?path=${encodeURIComponent(to)}` : ""}`

  const entries = useMemo<Entry[]>(
    () =>
      (data?.pages ?? []).flatMap((page) => [
        ...page.folders.map(
          (key): Entry => ({
            kind: "folder",
            key,
            name: baseName(key),
            size: 0,
            modifiedAt: null,
            etag: "",
          })
        ),
        ...page.objects.map(
          (o): Entry => ({
            kind: "file",
            key: o.key,
            name: baseName(o.key),
            size: o.size,
            modifiedAt: o.modifiedAt,
            etag: o.etag,
          })
        ),
      ]),
    [data]
  )
  const table = useDataTable({
    rows: entries,
    searchOf: (e) => e.name,
    sorts: entrySorts,
    first: isFolder,
    pageSize: 20,
  })

  const deleteEntries = useCallback(
    async (chosen: Entry[], done?: () => void) => {
      const folders = chosen.filter(isFolder)
      const one = chosen.length === 1 ? chosen[0]! : null
      const ok = await confirm({
        title: one ? `Delete ${one.name}?` : `Delete ${chosen.length} items?`,
        description: `${folders.length ? `Everything inside ${folders.length === 1 ? "the folder" : "the folders"} is deleted too. ` : ""}${keepsVersions ? "You can bring it back from the Deleted tab." : "This cannot be undone."}`,
        action: "Delete",
        destructive: true,
      })
      if (!ok) return
      remove(
        {
          keys: chosen.filter((e) => !isFolder(e)).map((e) => e.key),
          folders: folders.map((e) => e.key),
        },
        {
          onSuccess: ({ deleted, refused }) => {
            if (refused.length)
              toast.add({
                type: "error",
                title: `${plural(refused.length, "file")} could not be deleted`,
                description: refused[0]!.message,
              })
            else
              toast.add({
                type: "success",
                title: one
                  ? `${one.name} deleted`
                  : `${formatNumber(deleted)} deleted`,
              })
            setOpened(null)
            done?.()
          },
          onError: (e) => sayFailed("Could not delete", e),
        }
      )
    },
    [confirm, remove, keepsVersions]
  )

  const act = useCallback(
    (entry: Entry, action: EntryAction) => {
      if (action === "open") setOpened(entry.key)
      else if (action === "share") setSharing(entry.key)
      else if (action === "download")
        downloadObject(bucket.id, entry.key).catch((e) =>
          sayFailed("Could not download", e)
        )
      else void deleteEntries([entry])
    },
    [bucket.id, deleteEntries]
  )
  const columns = useMemo(
    () =>
      entryColumns(
        bucket.id,
        (key) => `/buckets/${bucket.id}?path=${encodeURIComponent(key)}`,
        act
      ),
    [bucket.id, act]
  )

  const send = async (picked: PickedFile[]) => {
    if (!picked.length) return
    const existing = new Set(
      entries.filter((e) => !isFolder(e)).map((e) => e.key)
    )
    const items = picked.map(({ file, path: below }) => ({
      file,
      key: path + below,
    }))
    const replaced = items.filter((i) => existing.has(i.key))
    if (replaced.length) {
      const ok = await confirm({
        title:
          replaced.length === 1
            ? `Replace ${baseName(replaced[0]!.key)}?`
            : `Replace ${replaced.length} files?`,
        description: `This folder already has a file with that name. The new one takes its place${keepsVersions ? ", and the old one is kept as a version" : ""}.`,
        action: "Replace",
      })
      if (!ok) return
    }
    upload(bucket, items)
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    depth.current = 0
    setDragging(false)
    fromDrop(e.dataTransfer).then(send, () =>
      sayFailed("Could not read what you dropped", null)
    )
  }
  const hasFiles = (e: DragEvent) => e.dataTransfer.types.includes("Files")

  if (error && !data)
    return (
      <LoadError
        title="The files could not be loaded"
        error={error}
        onRetry={() => void refetch()}
      />
    )

  return (
    <div
      className="relative"
      onDragEnter={(e) => {
        if (!hasFiles(e)) return
        e.preventDefault()
        // One event per element passed over: count them to know when the files have left
        depth.current++
        setDragging(true)
      }}
      onDragOver={(e) => hasFiles(e) && e.preventDefault()}
      onDragLeave={(e) =>
        hasFiles(e) && --depth.current <= 0 && setDragging(false)
      }
      onDrop={onDrop}
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <PathBar root="All files" path={path} href={href} />
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={() => setNewFolder(true)}>
            <FolderPlus aria-hidden="true" /> New folder
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button>
                  <Upload aria-hidden="true" /> Upload{" "}
                  <ChevronDown aria-hidden="true" />
                </Button>
              }
            />
            <DropdownMenuContent align="end" className="w-40">
              <DropdownMenuItem onClick={() => files.current?.click()}>
                <FileUp aria-hidden="true" /> Files
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => folder.current?.click()}>
                <FolderUp aria-hidden="true" /> A folder
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      {[
        { ref: files, label: "Choose files to upload", extra: {} },
        {
          ref: folder,
          label: "Choose a folder to upload",
          extra: { webkitdirectory: "" },
        },
      ].map(({ ref, label, extra }) => (
        <input
          key={label}
          ref={ref}
          type="file"
          multiple
          hidden
          aria-label={label}
          {...extra}
          onChange={(e) => {
            const picked = fromPicker(e.target.files)
            // Choosing the same file again should count as a choice
            e.target.value = ""
            void send(picked)
          }}
        />
      ))}

      <DataTable
        columns={columns}
        rows={table.pageRows}
        allRows={table.filtered}
        exportColumns={entryExport}
        getRowId={(e) => e.key}
        total={table.total}
        pagination={table.pagination}
        onPaginationChange={table.setPagination}
        pageSizes={[20, 50, 100]}
        sort={table.sort}
        onSortChange={table.setSort}
        sortable={entrySorts.map((s) => s.id)}
        isLoading={isPending}
        onRowClick={(e) =>
          isFolder(e) ? router.push(href(e.key)) : setOpened(e.key)
        }
        noun="file"
        empty={
          table.hasActiveFilters ? (
            "Nothing here has that name."
          ) : (
            <div className="flex flex-col items-center gap-3 py-12">
              <p className="text-base font-medium text-foreground">
                {path ? "This folder is empty" : "This bucket is empty"}
              </p>
              <p>Drop files here, or choose them from your computer.</p>
              <Button variant="outline" onClick={() => files.current?.click()}>
                <Upload aria-hidden="true" /> Choose files
              </Button>
            </div>
          )
        }
        toolbarEnd={
          <ViewToggle
            value={view}
            onChange={setView}
            foldersLabel="Grid"
            foldersIcon={LayoutGrid}
          />
        }
        grid={
          view === "folders"
            ? (tiles) => {
                return (
                  // Folders first, then files, in one grid at one size, as Finder's icon view shows them
                  <ul className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-x-2 gap-y-4">
                    {tiles.map(({ row: e, selected, toggle }) =>
                      isFolder(e) ? (
                        <li key={e.key}>
                          <FolderTile
                            bucket={bucket}
                            folderKey={e.key}
                            name={e.name}
                            href={href(e.key)}
                            selected={selected}
                            onSelect={toggle}
                          />
                        </li>
                      ) : (
                        <li key={e.key} className="group relative">
                          <button
                            type="button"
                            onClick={() => setOpened(e.key)}
                            className="flex w-full flex-col items-center gap-1.5 rounded-lg p-1.5 text-center focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                          >
                            <FileThumb
                              bucketId={bucket.id}
                              objectKey={e.key}
                              etag={e.etag}
                              width={320}
                              className={cn(
                                "flex aspect-square w-full rounded-lg transition-colors",
                                selected
                                  ? "bg-muted"
                                  : "group-hover:bg-muted/50"
                              )}
                            />
                            <span
                              className={cn(
                                "line-clamp-2 max-w-full rounded-[5px] px-1.5 text-sm leading-snug [overflow-wrap:anywhere]",
                                selected && "bg-primary text-primary-foreground"
                              )}
                              title={e.name}
                            >
                              {e.name}
                            </span>
                          </button>
                          <Checkbox
                            aria-label={`Select ${e.name}`}
                            checked={selected}
                            onCheckedChange={(on) => toggle(!!on)}
                            className={cn(
                              "absolute top-2 left-2 bg-background/90",
                              !selected &&
                                "opacity-0 group-focus-within:opacity-100 group-hover:opacity-100"
                            )}
                          />
                        </li>
                      )
                    )}
                  </ul>
                )
              }
            : undefined
        }
        selectionActions={(selected, clear) => (
          <Button
            variant="destructive"
            size="sm"
            disabled={isDeleting}
            onClick={() => void deleteEntries(selected, clear)}
          >
            <Trash2 aria-hidden="true" /> {isDeleting ? "Deleting…" : "Delete"}
          </Button>
        )}
        toolbar={{
          searchPlaceholder: "Search this folder…",
          search: table.search,
          onSearchChange: table.onSearchChange,
          onReset: table.onReset,
          hasActiveFilters: table.hasActiveFilters,
        }}
      />

      {hasNextPage && (
        <div className="mt-4 flex flex-wrap items-center justify-center gap-3 text-sm text-muted-foreground">
          The first {formatNumber(entries.length)} are loaded. Search and
          sorting only cover these.
          <Button
            variant="outline"
            size="sm"
            disabled={isFetchingNextPage}
            onClick={() => void fetchNextPage()}
          >
            {isFetchingNextPage ? "Loading…" : "Load more"}
          </Button>
        </div>
      )}

      {dragging && (
        <div className="border-chart-storage pointer-events-none absolute -inset-2 z-10 flex items-center justify-center rounded-2xl border-2 border-dashed bg-background/85">
          <p className="flex items-center gap-2 text-lg font-medium">
            <Upload aria-hidden="true" className="size-5" /> Drop to upload to{" "}
            {path ? baseName(path) : bucket.name}
          </p>
        </div>
      )}

      <NewFolderDialog
        bucketId={bucket.id}
        path={path}
        open={newFolder}
        onClose={() => setNewFolder(false)}
      />
      <ObjectSheet
        bucketId={bucket.id}
        entry={entries.find((e) => e.key === opened) ?? null}
        onClose={() => setOpened(null)}
        onAction={act}
      />
      <ShareDialog
        bucketId={bucket.id}
        objectKey={sharing}
        onClose={() => setSharing(null)}
      />
      {confirmDialog}
    </div>
  )
}
