// components/data-table/data-table.tsx
//
// One table for the whole dashboard: toolbar, bordered table with a sticky header and
// skeleton rows while loading, then the pagination footer. Columns live in a file of their own next to each page.
// Rows may be all in memory (see useDataTable) or come a page at a time from the server (see the activity table): this
// only draws the page it is given.

"use client"

import { Fragment, useMemo, useState, type ReactNode } from "react"
import {
  flexRender,
  useTable,
  type PaginationState,
  type RowData,
} from "@tanstack/react-table"
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  Columns3,
} from "lucide-react"

import { Button } from "@workspace/ui/components/button"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu"
import { Skeleton } from "@workspace/ui/components/skeleton"
import {
  Table,
  TableBody,
  TableFrame,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table"
import { ExportDropdown, type ExportColumn } from "./export"
import { _features, type Col } from "./features"
import { TablePagination } from "./pagination"
import { TableToolbar, type TableToolbarProps } from "./toolbar"

export interface DataTableProps<T extends RowData> {
  columns: Col<T>[]
  /** The rows on this page. */
  rows: readonly T[]
  /** Everything that passes the search and filters (for Export). Defaults to this page. */
  allRows?: readonly T[]
  getRowId: (row: T) => string
  total: number
  pagination: PaginationState
  onPaginationChange: (next: PaginationState) => void
  toolbar: Omit<TableToolbarProps, "children">
  isLoading?: boolean
  /** Shown when there are no rows. */
  empty?: ReactNode
  /** Names the export file and the count ("project(s)"). */
  noun?: string
  /** Sorting: which column is sorted, and how to change it. Columns whose id is in `sortable` get a clickable header. */
  sort?: { id: string; desc: boolean } | null
  onSortChange?: (next: { id: string; desc: boolean } | null) => void
  sortable?: readonly string[]
  /** Export columns, when the table's own columns are not what a spreadsheet should hold. */
  exportColumns?: readonly ExportColumn<T>[]
  /** What Export calls the rows it holds, when that is not all of them. */
  exportLabel?: string
  /** At the right end of the toolbar, after Export and Columns (the Folders / List switch). */
  toolbarEnd?: ReactNode
  /** Open a row when it is clicked (not when a button or link inside it is). */
  onRowClick?: (row: T) => void
  pageSizes?: readonly number[]
  /** Content shown in a full-width row under a row (webhook deliveries); null for none. */
  renderExpanded?: (row: T) => ReactNode | null
  /** What can be done with the selected rows. Shown above the table while there are any. */
  selectionActions?: (selected: T[], clear: () => void) => ReactNode
  /**
   * Show the page's rows as tiles instead of the table: the toolbar, selection and pages stay the same. Each tile is
   * told whether its row is selected and how to change that.
   */
  grid?: (
    rows: { row: T; selected: boolean; toggle: (on: boolean) => void }[]
  ) => ReactNode
}

const NOT_EXPORTED = new Set(["select", "actions", "drag"])

export function DataTable<T extends RowData>({
  columns,
  rows,
  allRows,
  getRowId,
  total,
  pagination,
  onPaginationChange,
  toolbar,
  isLoading = false,
  empty = "No results found.",
  noun = "row",
  sort,
  onSortChange,
  sortable = [],
  exportColumns,
  exportLabel,
  toolbarEnd,
  onRowClick,
  pageSizes,
  renderExpanded,
  selectionActions,
  grid,
}: DataTableProps<T>) {
  const [rowSelection, setRowSelection] = useState({})
  const [columnVisibility, setColumnVisibility] = useState({})
  const pageCount = Math.max(1, Math.ceil(total / pagination.pageSize))

  const table = useTable<typeof _features, T>({
    features: _features,
    data: rows as T[],
    columns,
    pageCount,
    state: { pagination, rowSelection, columnVisibility },
    manualPagination: true,
    manualSorting: true,
    enableRowSelection: true,
    onPaginationChange: (updater) =>
      onPaginationChange(
        typeof updater === "function" ? updater(pagination) : updater
      ),
    onRowSelectionChange: setRowSelection,
    onColumnVisibilityChange: setColumnVisibility,
    getRowId,
  })

  const tableRows = table.getRowModel().rows
  const selected = tableRows
    .filter((r) => r.getIsSelected())
    .map((r) => r.original)

  // What Export writes: the visible columns, unless the page gave its own.
  const toExport = useMemo<readonly ExportColumn<T>[]>(() => {
    if (exportColumns) return exportColumns
    return table
      .getVisibleLeafColumns()
      .filter((c) => !NOT_EXPORTED.has(c.id))
      .map((c) => {
        const def = c.columnDef as {
          header?: unknown
          accessorKey?: string
          accessorFn?: (row: T, i: number) => unknown
        }
        return {
          header: typeof def.header === "string" ? def.header : c.id,
          value: (row: T) => {
            const v = def.accessorFn
              ? def.accessorFn(row, 0)
              : def.accessorKey
                ? (row as Record<string, unknown>)[def.accessorKey]
                : ""
            return typeof v === "object" && v !== null
              ? JSON.stringify(v)
              : (v as string | number | boolean | null | undefined)
          },
        }
      })
    // visibility changes the visible columns
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exportColumns, columns, columnVisibility])

  const hideable = table.getAllLeafColumns().filter((c) => c.getCanHide())

  return (
    <div className="space-y-4">
      <TableToolbar {...toolbar} isLoading={isLoading || toolbar.isLoading}>
        <ExportDropdown
          columns={toExport}
          rows={allRows ?? rows}
          selected={selected}
          filename={`${noun}s`}
          label={exportLabel}
        />
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button variant="outline" size="sm" className="h-9">
                <Columns3 aria-hidden="true" className="size-4 lg:mr-2" />
                <span className="hidden lg:inline">Columns</span>
                <ChevronDown
                  aria-hidden="true"
                  className="ml-1 hidden size-4 lg:inline"
                />
              </Button>
            }
          />
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuGroup>
              <DropdownMenuLabel>Show columns</DropdownMenuLabel>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            {hideable.map((c) => (
              <DropdownMenuCheckboxItem
                key={c.id}
                className="capitalize"
                checked={c.getIsVisible()}
                onCheckedChange={(v) => c.toggleVisibility(!!v)}
              >
                {typeof c.columnDef.header === "string"
                  ? c.columnDef.header
                  : c.id}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        {toolbarEnd}
      </TableToolbar>

      {selectionActions && selected.length > 0 && (
        <div
          className="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/60 px-3 py-2"
          role="region"
          aria-label="Selected rows"
        >
          <span className="mr-auto text-sm font-medium">
            {selected.length} selected
          </span>
          {selectionActions(selected, () => setRowSelection({}))}
          <Button variant="ghost" size="sm" onClick={() => setRowSelection({})}>
            Clear
          </Button>
        </div>
      )}

      {grid ? (
        tableRows.length > 0 ? (
          grid(
            tableRows.map((r) => ({
              row: r.original,
              selected: r.getIsSelected(),
              toggle: (on: boolean) => r.toggleSelected(on),
            }))
          )
        ) : (
          <div className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
            {isLoading ? "Loading…" : empty}
          </div>
        )
      ) : (
        <TableFrame>
          <Table>
            <TableHeader className="sticky top-0 z-10 bg-muted">
              {table.getHeaderGroups().map((group) => (
                <TableRow key={group.id}>
                  {group.headers.map((header) => {
                    const canSort =
                      sortable.includes(header.column.id) && !!onSortChange
                    const active = sort?.id === header.column.id ? sort : null
                    const label = header.isPlaceholder
                      ? null
                      : flexRender(
                          header.column.columnDef.header,
                          header.getContext()
                        )
                    return (
                      <TableHead
                        key={header.id}
                        style={{ width: header.getSize() }}
                        aria-sort={
                          active
                            ? active.desc
                              ? "descending"
                              : "ascending"
                            : undefined
                        }
                      >
                        {canSort ? (
                          <button
                            type="button"
                            className="-ml-1 inline-flex items-center gap-1 rounded px-1 py-0.5 hover:bg-background/60"
                            onClick={() =>
                              onSortChange!(
                                !active
                                  ? { id: header.column.id, desc: false }
                                  : !active.desc
                                    ? { id: header.column.id, desc: true }
                                    : null
                              )
                            }
                          >
                            {label}
                            {active ? (
                              active.desc ? (
                                <ArrowDown
                                  aria-hidden="true"
                                  className="size-3.5"
                                />
                              ) : (
                                <ArrowUp
                                  aria-hidden="true"
                                  className="size-3.5"
                                />
                              )
                            ) : (
                              <ArrowUpDown
                                aria-hidden="true"
                                className="size-3.5 opacity-50"
                              />
                            )}
                          </button>
                        ) : (
                          label
                        )}
                      </TableHead>
                    )
                  })}
                </TableRow>
              ))}
            </TableHeader>
            <TableBody>
              {isLoading ? (
                Array.from({
                  length: Math.min(pagination.pageSize || 10, 8),
                }).map((_, i) => (
                  <TableRow key={i}>
                    <TableCell colSpan={columns.length}>
                      <Skeleton className="h-10 w-full" />
                    </TableCell>
                  </TableRow>
                ))
              ) : tableRows.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={columns.length}
                    className="h-24 text-center text-sm text-muted-foreground"
                  >
                    {empty}
                  </TableCell>
                </TableRow>
              ) : (
                tableRows.map((row) => {
                  const expanded = renderExpanded?.(row.original)
                  return (
                    <Fragment key={row.id}>
                      <TableRow
                        data-state={row.getIsSelected() && "selected"}
                        className={onRowClick ? "cursor-pointer" : undefined}
                        onClick={
                          onRowClick
                            ? (e) => {
                                // a click on a checkbox, button or link inside the row is that control's, not the row's
                                if (
                                  (e.target as HTMLElement).closest(
                                    "button, a, input, [role=checkbox], [role=menuitem]"
                                  )
                                )
                                  return
                                onRowClick(row.original)
                              }
                            : undefined
                        }
                      >
                        {row.getVisibleCells().map((cell) => (
                          <TableCell key={cell.id}>
                            {flexRender(
                              cell.column.columnDef.cell,
                              cell.getContext()
                            )}
                          </TableCell>
                        ))}
                      </TableRow>
                      {expanded ? (
                        <TableRow>
                          <TableCell
                            colSpan={row.getVisibleCells().length}
                            className="bg-muted/30 p-0"
                          >
                            {expanded}
                          </TableCell>
                        </TableRow>
                      ) : null}
                    </Fragment>
                  )
                })
              )}
            </TableBody>
          </Table>
        </TableFrame>
      )}

      <TablePagination
        totalItems={total}
        selectedCount={selected.length}
        selectable={columns.some((c) => c.id === "select")}
        pageIndex={pagination.pageIndex}
        pageSize={pagination.pageSize}
        pageCount={pageCount}
        onPageIndexChange={(pageIndex) =>
          onPaginationChange({ ...pagination, pageIndex })
        }
        onPageSizeChange={(pageSize) =>
          onPaginationChange({ pageIndex: 0, pageSize })
        }
        pageSizes={pageSizes}
        noun={noun}
      />
    </div>
  )
}
