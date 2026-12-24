"use client"

import { useMemo } from "react"
import { History, Trash2 } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import { toast } from "@workspace/ui/components/toast"
import { LoadError } from "@/components/common/load-error"
import { useConfirm } from "@/components/common/use-confirm"
import { DataTable } from "@/components/data-table/data-table"
import type { Col } from "@/components/data-table/features"
import {
  useDataTable,
  type SortDef,
} from "@/components/data-table/use-data-table"
import {
  useDeletedFiles,
  useEmptyDeleted,
  usePurgeVersions,
  useRestoreVersion,
} from "@/hooks/use-objects"
import type { DeletedFile } from "@/lib/api/storage.api"
import { sayFailed } from "@/lib/fail"
import { baseName, formatBytes, formatDateTime } from "@/lib/format"
import { useCan } from "@/hooks/use-account"

const SORTS: readonly SortDef<DeletedFile>[] = [
  {
    id: "name",
    compare: (a, b) => a.key.localeCompare(b.key, undefined, { numeric: true }),
  },
  { id: "size", compare: (a, b) => a.size - b.size },
  {
    id: "deleted",
    compare: (a, b) => (a.deletedAt ?? "").localeCompare(b.deletedAt ?? ""),
  },
]

/** Files a bucket that keeps versions only hid when they were deleted. */
export function DeletedFiles({ bucketId }: { bucketId: string }) {
  const {
    data,
    isPending,
    error,
    refetch,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
  } = useDeletedFiles(bucketId)
  const { mutate: restore, isPending: restoring } = useRestoreVersion(bucketId)
  const { mutate: purge, isPending: purging } = usePurgeVersions(bucketId)
  const { mutate: empty, isPending: emptying } = useEmptyDeleted(bucketId)
  const [confirm, confirmDialog] = useConfirm()
  const canPurge = useCan("files.purge")
  const busy = restoring || purging || emptying
  const files = useMemo(
    () => (data?.pages ?? []).flatMap((p) => p.files),
    [data]
  )
  const table = useDataTable({
    rows: files,
    searchOf: (f) => f.key,
    sorts: SORTS,
    pageSize: 20,
  })

  const columns = useMemo<Col<DeletedFile>[]>(() => {
    const remove = async (f: DeletedFile) => {
      const ok = await confirm({
        title: `Delete ${baseName(f.key)} for good?`,
        description: "Every version of it is deleted. This cannot be undone.",
        action: "Delete for good",
        destructive: true,
      })
      if (ok)
        purge(
          { key: f.key },
          { onError: (e) => sayFailed("Could not delete", e) }
        )
    }
    const putBack = (f: DeletedFile) =>
      restore(
        { key: f.key, versionId: f.versionId },
        {
          onSuccess: () =>
            void toast.add({
              type: "success",
              title: `${baseName(f.key)} restored`,
            }),
          onError: (e) => sayFailed("Could not restore", e),
        }
      )
    return [
      {
        id: "name",
        header: "Name",
        enableHiding: false,
        size: 480,
        cell: ({ row: { original: f } }) => (
          <span
            className="block max-w-[min(34rem,60vw)] truncate font-medium"
            title={f.key}
          >
            {f.key}
          </span>
        ),
      },
      {
        id: "size",
        header: "Size",
        cell: ({ row: { original: f } }) => (
          <span className="text-muted-foreground tabular-nums">
            {formatBytes(f.size)}
          </span>
        ),
      },
      {
        id: "deleted",
        header: "Deleted",
        cell: ({ row: { original: f } }) => (
          <span className="text-muted-foreground">
            {f.deletedAt ? formatDateTime(f.deletedAt) : "–"}
          </span>
        ),
      },
      {
        id: "actions",
        header: () => <span className="sr-only">Actions</span>,
        enableHiding: false,
        cell: ({ row: { original: f } }) => (
          <span className="flex justify-end gap-1">
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              aria-label={`Restore ${baseName(f.key)}`}
              onClick={() => putBack(f)}
            >
              <History aria-hidden="true" /> Restore
            </Button>
            {canPurge && (
              <Button
                variant="ghost"
                size="icon-sm"
                disabled={busy}
                aria-label={`Delete ${baseName(f.key)} for good`}
                onClick={() => void remove(f)}
              >
                <Trash2 aria-hidden="true" />
              </Button>
            )}
          </span>
        ),
      },
    ]
  }, [busy, canPurge, confirm, purge, restore])

  if (error && !data)
    return (
      <LoadError
        title="The deleted files could not be loaded"
        error={error}
        onRetry={() => void refetch()}
      />
    )
  const emptyAll = async () => {
    const shown = files.length
    const ok = await confirm({
      title: "Empty recently deleted?",
      description: `${hasNextPage ? `All ${shown}+` : shown === 1 ? "The 1" : `All ${shown}`} deleted ${shown === 1 ? "file" : "files"} of this bucket, with every version of ${shown === 1 ? "it" : "them"}, are deleted for good. Files in the bucket now are not touched. This cannot be undone.`,
      action: "Empty for good",
      destructive: true,
    })
    if (ok)
      empty(undefined, {
        onSuccess: (r) =>
          void toast.add({
            type: "success",
            title: r.files
              ? `${r.files === 1 ? "1 file" : `${r.files} files`} deleted for good`
              : "Nothing was left to delete",
          }),
        onError: (e) => sayFailed("Recently deleted could not be emptied", e),
      })
  }

  return (
    <>
      {canPurge && files.length > 0 && (
        <div className="flex justify-end">
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => void emptyAll()}
            className="text-destructive hover:text-destructive"
          >
            <Trash2 aria-hidden="true" />
            {emptying ? "Emptying…" : "Empty recently deleted"}
          </Button>
        </div>
      )}
      <DataTable
        columns={columns}
        rows={table.pageRows}
        allRows={table.filtered}
        getRowId={(f) => f.key}
        total={table.total}
        pagination={table.pagination}
        onPaginationChange={table.setPagination}
        pageSizes={[20, 50, 100]}
        sort={table.sort}
        onSortChange={table.setSort}
        sortable={SORTS.map((s) => s.id)}
        isLoading={isPending}
        noun="file"
        empty={
          table.hasActiveFilters
            ? "No deleted file has that name."
            : "Nothing here. Files you delete can be brought back from this page."
        }
        toolbar={{
          searchPlaceholder: "Search deleted files…",
          search: table.search,
          onSearchChange: table.onSearchChange,
          onReset: table.onReset,
          hasActiveFilters: table.hasActiveFilters,
        }}
      />
      {hasNextPage && (
        <div className="mt-4 text-center">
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
      {confirmDialog}
    </>
  )
}
