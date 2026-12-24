// components/data-table/export.tsx
//
// Export menu: the rows that pass the current search and filters, or just the
// selected ones, as CSV or JSON. Plain data in, a download out.

"use client"

import { Download, FileJson, FileSpreadsheet } from "lucide-react"

import { Button } from "@workspace/ui/components/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu"

export interface ExportColumn<T> {
  header: string
  value: (row: T) => string | number | boolean | null | undefined
}

export function toCsv<T>(
  columns: readonly ExportColumn<T>[],
  rows: readonly T[]
): string {
  const cell = (v: unknown) => {
    const text = v === null || v === undefined ? "" : String(v)
    // A leading = + - @ would run as a formula when the file is opened in a spreadsheet.
    const safe = /^[=+\-@]/.test(text) ? `'${text}` : text
    return `"${safe.replace(/"/g, '""')}"`
  }
  return [
    columns.map((c) => cell(c.header)).join(","),
    ...rows.map((r) => columns.map((c) => cell(c.value(r))).join(",")),
  ].join("\n")
}

function download(content: string, filename: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }))
  const a = document.createElement("a")
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

const stamp = () => new Date().toISOString().slice(0, 10)

export function ExportDropdown<T>({
  columns,
  rows,
  selected,
  filename,
  label = "All rows",
}: {
  columns: readonly ExportColumn<T>[]
  /** Everything that passes the search and filters, not only this page. */
  rows: readonly T[]
  selected: readonly T[]
  filename: string
  /** What "all" is, for a table that only has one page of its rows. */
  label?: string
}) {
  const asCsv = (list: readonly T[], tag = "") =>
    download(
      toCsv(columns, list),
      `${filename}${tag}-${stamp()}.csv`,
      "text/csv"
    )
  const asJson = (list: readonly T[], tag = "") => {
    const data = list.map((r) =>
      Object.fromEntries(columns.map((c) => [c.header, c.value(r) ?? null]))
    )
    download(
      JSON.stringify(data, null, 2),
      `${filename}${tag}-${stamp()}.json`,
      "application/json"
    )
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="outline" size="sm" className="h-9">
            <Download aria-hidden="true" className="size-4 lg:mr-2" />
            <span className="hidden lg:inline">Export</span>
          </Button>
        }
      />
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuItem onClick={() => asCsv(rows)}>
          <FileSpreadsheet aria-hidden="true" className="size-4" /> {label}{" "}
          (CSV)
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => asJson(rows)}>
          <FileJson aria-hidden="true" className="size-4" /> {label} (JSON)
        </DropdownMenuItem>
        {selected.length > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => asCsv(selected, "-selected")}>
              <FileSpreadsheet aria-hidden="true" className="size-4" /> Selected
              (CSV)
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => asJson(selected, "-selected")}>
              <FileJson aria-hidden="true" className="size-4" /> Selected (JSON)
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
