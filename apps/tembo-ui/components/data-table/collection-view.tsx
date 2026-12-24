// components/data-table/collection-view.tsx
//
// Rows held in memory, shown the ormify way: toolbar (search, filters, export, columns), the table, the pagination
// footer. When a page also has a folder look for the same rows, pass `renderFolder` and a Folders / List switch
// appears; the search, filters and pages are the same in both. Without `renderFolder` it is simply the table.

"use client"

import { type ReactNode } from "react"
import type { RowData } from "@tanstack/react-table"

import { DataTable } from "./data-table"
import { ExportDropdown, type ExportColumn } from "./export"
import type { Col } from "./features"
import { TablePagination } from "./pagination"
import { TableToolbar } from "./toolbar"
import { useDataTable, type FilterDef, type SortDef } from "./use-data-table"
import { ViewToggle, useViewMode, type ViewMode } from "./view-toggle"

/**
 * Folders keep a folder's size (12-14rem wide) on any screen: more of them fit on a wide one and the space left over
 * stays empty, rather than a few folders stretching to fill it. A phone shows one at a time, centred.
 */
export const BUCKET_GRID =
  "grid grid-cols-[repeat(auto-fill,minmax(12rem,14rem))] justify-center gap-4 border-t pt-4 sm:justify-start sm:gap-6"

const FOLDER_SIZES = [8, 12, 24, 48] as const
const LIST_SIZES = [10, 20, 30, 50] as const

export interface CollectionViewProps<T extends RowData> {
  rows: readonly T[]
  getRowId: (row: T) => string
  columns: Col<T>[]
  /** What the search box looks in. */
  searchOf: (row: T) => string
  searchPlaceholder: string
  filters?: readonly FilterDef<T>[]
  sorts?: readonly SortDef<T>[]
  /** Column ids with a clickable header. Defaults to the ids in `sorts`. */
  sortable?: readonly string[]
  initialSort?: { id: string; desc: boolean }
  /** Names the export file and the count: "flow" gives "flow(s)". */
  noun: string
  /** The folder for one row. Leave out for a list-only page. */
  renderFolder?: (row: T) => ReactNode
  /** Where the Folders / List choice is remembered. */
  viewKey?: string
  /** Open a row of the list when it is clicked. */
  onRowClick?: (row: T) => void
  /** Export columns, when the table's own are not right. */
  exportColumns?: readonly ExportColumn<T>[]
  /** Shown instead of the rows when there are none at all (not when a search matches nothing). */
  emptyAll?: ReactNode
  isLoading?: boolean
  /** Content in a full-width row under a row of the list (webhook deliveries). */
  renderExpanded?: (row: T) => ReactNode | null
  /** Extra controls at the right end of the toolbar. */
  toolbarEnd?: ReactNode
  /**
   * The search, filters, sort and page are kept in the address (see `useDataTable`). A prefix when a page has several
   * tables; `false` for a table that is not the page itself (in a dialog).
   */
  urlKey?: string | false
}

export function CollectionView<T extends RowData>({
  rows,
  getRowId,
  columns,
  searchOf,
  searchPlaceholder,
  filters,
  sorts,
  sortable,
  initialSort,
  noun,
  renderFolder,
  viewKey,
  onRowClick,
  exportColumns,
  emptyAll,
  isLoading,
  renderExpanded,
  toolbarEnd,
  urlKey,
}: CollectionViewProps<T>) {
  const hasFolders = !!renderFolder
  const [stored, setStored] = useViewMode(viewKey ?? `tembo.${noun}.view`)
  const view: ViewMode = hasFolders ? stored : "list"

  const table = useDataTable<T>({
    rows,
    searchOf,
    filters,
    sorts,
    initialSort,
    urlKey,
    pageSize: view === "list" ? LIST_SIZES[0] : FOLDER_SIZES[0],
  })
  const changeView = (next: ViewMode) => {
    setStored(next)
    table.setPagination({
      pageIndex: 0,
      pageSize: next === "list" ? LIST_SIZES[0] : FOLDER_SIZES[0],
    })
  }

  if (!isLoading && rows.length === 0 && emptyAll) return <>{emptyAll}</>

  const toolbar = {
    searchPlaceholder,
    search: table.search,
    onSearchChange: table.onSearchChange,
    filters,
    applied: table.applied,
    onApplyFilters: table.onApplyFilters,
    onReset: table.onReset,
    hasActiveFilters: table.hasActiveFilters,
  }
  const switcher = hasFolders ? (
    <ViewToggle value={view} onChange={changeView} />
  ) : null

  if (view === "list") {
    return (
      <DataTable<T>
        columns={columns}
        rows={table.pageRows}
        allRows={table.filtered}
        getRowId={getRowId}
        total={table.total}
        pagination={table.pagination}
        onPaginationChange={table.setPagination}
        pageSizes={LIST_SIZES}
        noun={noun}
        empty={
          table.hasActiveFilters ? `No ${noun}s match.` : `No ${noun}s yet.`
        }
        sort={table.sort}
        onSortChange={table.setSort}
        sortable={sortable ?? sorts?.map((s) => s.id)}
        exportColumns={exportColumns}
        onRowClick={onRowClick}
        renderExpanded={renderExpanded}
        isLoading={isLoading}
        toolbar={toolbar}
        toolbarEnd={
          <>
            {toolbarEnd}
            {switcher}
          </>
        }
      />
    )
  }

  return (
    <div className="space-y-4">
      <TableToolbar {...toolbar} isLoading={isLoading}>
        {exportColumns && (
          <ExportDropdown
            columns={exportColumns}
            rows={table.filtered}
            selected={[]}
            filename={noun}
          />
        )}
        {toolbarEnd}
        {switcher}
      </TableToolbar>

      {table.total > 0 ? (
        <div className={BUCKET_GRID}>
          {table.pageRows.map((row) => (
            <div key={getRowId(row)}>{renderFolder!(row)}</div>
          ))}
        </div>
      ) : (
        <p
          role="status"
          className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground"
        >
          No {noun}s match.{" "}
          <button
            type="button"
            onClick={table.onReset}
            className="text-primary underline-offset-4 hover:underline"
          >
            Clear the search
          </button>
        </p>
      )}

      <TablePagination
        totalItems={table.total}
        selectedCount={0}
        selectable={false}
        noun={noun}
        pageIndex={table.pagination.pageIndex}
        pageSize={table.pagination.pageSize}
        pageCount={table.pageCount}
        pageSizes={FOLDER_SIZES}
        onPageIndexChange={(pageIndex) =>
          table.setPagination({ ...table.pagination, pageIndex })
        }
        onPageSizeChange={(pageSize) =>
          table.setPagination({ pageIndex: 0, pageSize })
        }
      />
    </div>
  )
}
