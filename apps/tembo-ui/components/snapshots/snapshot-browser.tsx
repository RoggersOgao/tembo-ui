"use client"

// A bucket as one of its snapshots has it: the same file list as the Files tab, to look at, download from and restore
// from, never to change.

import { useCallback, useMemo, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { ArchiveRestore, ArrowLeft } from "lucide-react"
import { Badge } from "@workspace/ui/components/badge"
import { Button, buttonVariants } from "@workspace/ui/components/button"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { LoadError } from "@/components/common/load-error"
import { DataTable } from "@/components/data-table/data-table"
import { useDataTable } from "@/components/data-table/use-data-table"
import {
  entryColumns,
  entryExport,
  entrySorts,
  type Entry,
  type EntryAction,
} from "@/components/objects/columns"
import { PathBar } from "@/components/objects/path-bar"
import { useCan } from "@/hooks/use-account"
import {
  downloadSnapshotFile,
  useSnapshotFiles,
  useSnapshots,
} from "@/hooks/use-snapshots"
import type { Bucket } from "@/lib/api/storage.api"
import { sayFailed } from "@/lib/fail"
import { baseName, formatDateTime, formatNumber, timeAgo } from "@/lib/format"
import { RestoreSnapshotDialog, type RestoreWhat } from "./snapshot-dialogs"
import { snapshotName, whereText } from "./snapshot-text"

const isFolder = (e: Entry) => e.kind === "folder"

/** Where a snapshot's folder is in the address. */
export const snapshotHref = (
  bucketId: string,
  snapshotId?: string,
  path = ""
) =>
  `/buckets/${bucketId}?tab=snapshots${snapshotId ? `&snapshot=${encodeURIComponent(snapshotId)}` : ""}${path ? `&spath=${encodeURIComponent(path)}` : ""}`

export function SnapshotBrowser({
  bucket,
  snapshotId,
  path,
}: {
  bucket: Bucket
  snapshotId: string
  path: string
}) {
  const router = useRouter()
  const overview = useSnapshots(bucket.id)
  const snapshot = overview.data?.snapshots.find((s) => s.id === snapshotId)
  const files = useSnapshotFiles(bucket.id, snapshotId, path)
  const canRestore = useCan("buckets.update")
  const [restoring, setRestoring] = useState<RestoreWhat | null>(null)

  const href = useCallback(
    (to: string) => snapshotHref(bucket.id, snapshotId, to),
    [bucket.id, snapshotId]
  )
  const entries = useMemo<Entry[]>(
    () =>
      (files.data?.pages ?? []).flatMap((page) => [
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
    [files.data]
  )
  const table = useDataTable({
    rows: entries,
    searchOf: (e) => e.name,
    sorts: entrySorts,
    first: isFolder,
    pageSize: 20,
  })

  const act = useCallback(
    (entry: Entry, action: EntryAction) => {
      if (action === "restore")
        setRestoring(
          isFolder(entry) ? { prefix: entry.key } : { key: entry.key }
        )
      else if (action === "open" || action === "download")
        downloadSnapshotFile(bucket.id, snapshotId, entry.key).catch((e) =>
          sayFailed("Could not download", e)
        )
    },
    [bucket.id, snapshotId, setRestoring]
  )
  const columns = useMemo(
    () =>
      entryColumns(
        bucket.id,
        href,
        act,
        {
          share: false,
          update: false,
          delete: false,
          details: false,
          restore: canRestore,
        },
        { thumbs: false, select: false }
      ),
    [bucket.id, href, act, canRestore]
  )

  // Gone, or never there
  if (overview.data && !snapshot)
    return (
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed px-6 py-14 text-center">
        <p className="font-medium">This snapshot is not there any more</p>
        <p className="max-w-md text-sm text-muted-foreground">
          It may have been deleted, or its time ran out.
        </p>
        <Link
          href={snapshotHref(bucket.id)}
          className={buttonVariants({ variant: "outline" })}
        >
          All snapshots
        </Link>
      </div>
    )
  if (files.error && !files.data)
    return (
      <LoadError
        title="The files could not be loaded"
        error={files.error}
        onRetry={() => void files.refetch()}
      />
    )

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            href={snapshotHref(bucket.id)}
            aria-label="All snapshots"
            className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
          >
            <ArrowLeft aria-hidden="true" />
          </Link>
          {snapshot ? (
            <div className="min-w-0">
              <p className="flex flex-wrap items-center gap-2 font-medium">
                <span className="truncate">{snapshotName(snapshot)}</span>
                <Badge variant="secondary">Read only</Badge>
              </p>
              <p className="text-sm text-muted-foreground">
                As it was on {formatDateTime(snapshot.createdAt)} (
                {timeAgo(snapshot.createdAt)})
                {snapshot.prefix && ` · only ${whereText(snapshot.prefix)}`}
              </p>
            </div>
          ) : (
            <Skeleton className="h-10 w-64" />
          )}
        </div>
        {canRestore && snapshot && (
          <Button
            variant="outline"
            onClick={() => setRestoring({ prefix: path })}
          >
            <ArchiveRestore aria-hidden="true" />{" "}
            {path ? "Restore this folder" : "Restore everything"}
          </Button>
        )}
      </div>

      <PathBar root="All files" path={path} href={href} />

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
        isLoading={files.isPending}
        onRowClick={(e) =>
          isFolder(e) ? router.push(href(e.key)) : act(e, "download")
        }
        noun="file"
        empty={
          table.hasActiveFilters
            ? "Nothing here has that name."
            : path
              ? "This folder was empty then."
              : "The bucket was empty then."
        }
        toolbar={{
          searchPlaceholder: "Search this folder…",
          search: table.search,
          onSearchChange: table.onSearchChange,
          onReset: table.onReset,
          hasActiveFilters: table.hasActiveFilters,
        }}
      />

      {files.hasNextPage && (
        <div className="flex flex-wrap items-center justify-center gap-3 text-sm text-muted-foreground">
          The first {formatNumber(entries.length)} are loaded. Search and
          sorting only cover these.
          <Button
            variant="outline"
            size="sm"
            disabled={files.isFetchingNextPage}
            onClick={() => void files.fetchNextPage()}
          >
            {files.isFetchingNextPage ? "Loading…" : "Load more"}
          </Button>
        </div>
      )}

      <RestoreSnapshotDialog
        bucket={bucket}
        snapshot={snapshot ?? null}
        what={restoring}
        onClose={() => setRestoring(null)}
        onStarted={() => router.push(snapshotHref(bucket.id))}
      />
    </div>
  )
}
