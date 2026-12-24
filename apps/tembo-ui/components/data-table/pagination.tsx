// components/data-table/pagination.tsx
//
// The footer under every table and list: how many rows are selected, rows per page, page x of y, first / previous /
// next / last. Plain props, so it sits under a table or under a grid of folders alike.
"use client"

import { Button } from "@workspace/ui/components/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
} from "lucide-react"

interface TablePaginationProps {
  totalItems: number
  selectedCount: number
  pageIndex: number
  pageSize: number
  pageCount: number
  onPageIndexChange: (pageIndex: number) => void
  onPageSizeChange: (pageSize: number) => void
  /** Choices in "Rows per page". Folders use fewer than a table does. */
  pageSizes?: readonly number[]
  /** Hide the "x of y row(s) selected" text for views whose rows cannot be selected. */
  selectable?: boolean
  /** What a row is called in the count when nothing can be selected: "project(s)". */
  noun?: string
}

export function TablePagination({
  totalItems,
  selectedCount,
  pageIndex,
  pageSize,
  pageCount,
  onPageIndexChange,
  onPageSizeChange,
  pageSizes = [10, 20, 30, 50],
  selectable = true,
  noun = "row",
}: TablePaginationProps) {
  const lastPage = Math.max(0, pageCount - 1)
  const canPrevious = pageIndex > 0
  const canNext = pageIndex < lastPage

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-2">
      <div className="text-sm text-muted-foreground">
        {selectable
          ? `${selectedCount} of ${totalItems.toLocaleString()} selected`
          : `${totalItems.toLocaleString()} ${noun}${totalItems === 1 ? "" : "s"}`}
      </div>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 lg:gap-x-8">
        <div className="flex items-center space-x-2">
          <p className="text-sm font-medium">Rows per page</p>
          <Select
            value={`${pageSize}`}
            onValueChange={(value) => onPageSizeChange(Number(value))}
          >
            <SelectTrigger className="h-8 w-[70px]">
              <SelectValue placeholder={pageSize} />
            </SelectTrigger>
            <SelectContent side="top">
              {pageSizes.map((size) => (
                <SelectItem key={size} value={`${size}`}>
                  {size}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex w-[100px] items-center justify-center text-sm font-medium">
          Page {pageIndex + 1} of {Math.max(1, pageCount)}
        </div>
        <div className="flex items-center space-x-2">
          <Button
            variant="outline"
            className="hidden h-8 w-8 p-0 lg:flex"
            onClick={() => onPageIndexChange(0)}
            disabled={!canPrevious}
          >
            <span className="sr-only">Go to first page</span>
            <ChevronsLeft className="h-4 w-4" />
          </Button>
          <Button
            variant="outline"
            className="h-8 w-8 p-0"
            onClick={() => onPageIndexChange(pageIndex - 1)}
            disabled={!canPrevious}
          >
            <span className="sr-only">Go to previous page</span>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Button
            variant="outline"
            className="h-8 w-8 p-0"
            onClick={() => onPageIndexChange(pageIndex + 1)}
            disabled={!canNext}
          >
            <span className="sr-only">Go to next page</span>
            <ChevronRight className="h-4 w-4" />
          </Button>
          <Button
            variant="outline"
            className="hidden h-8 w-8 p-0 lg:flex"
            onClick={() => onPageIndexChange(lastPage)}
            disabled={!canNext}
          >
            <span className="sr-only">Go to last page</span>
            <ChevronsRight className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  )
}
