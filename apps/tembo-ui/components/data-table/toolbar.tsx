// components/data-table/toolbar.tsx
//
// The bar above every table and list: search on the left, a "More Filters"
// panel with Apply and Reset, then on the right whatever the view adds: Export, Columns.
// Search applies as you type; filters apply when you press Apply (or Enter), so a half-chosen filter never reloads.

"use client"

import { useEffect, useRef, useState, type ReactNode } from "react"
import { ChevronDown, Filter, Loader2, Search, X } from "lucide-react"

import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workspace/ui/components/popover"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"
import type { FilterValues } from "./use-data-table"

export interface ToolbarFilter {
  id: string
  label: string
  options: readonly { value: string; label: string }[]
}

export interface TableToolbarProps {
  searchPlaceholder: string
  search: string
  onSearchChange: (q: string) => void
  filters?: readonly ToolbarFilter[]
  applied?: FilterValues
  onApplyFilters?: (values: FilterValues) => void
  onReset: () => void
  hasActiveFilters: boolean
  isLoading?: boolean
  /** Export, Columns, view switch: whatever sits at the right end. */
  children?: ReactNode
  /** Wait this long after typing before searching. */
  searchDelayMs?: number
}

const NONE: FilterValues = {}

export function TableToolbar({
  searchPlaceholder,
  search,
  onSearchChange,
  filters = [],
  applied = NONE,
  onApplyFilters,
  onReset,
  hasActiveFilters,
  isLoading = false,
  children,
  searchDelayMs = 300,
}: TableToolbarProps) {
  const [localSearch, setLocalSearch] = useState(search)
  const [draft, setDraft] = useState<FilterValues>(applied)
  const [open, setOpen] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  // The last text we sent out. The outside echoing it back must not overwrite letters typed since.
  const sent = useRef(search)

  // Follow the outside when it changes (Reset, a ?q= in the address).
  useEffect(() => {
    if (search === sent.current) return
    sent.current = search
    setLocalSearch(search)
  }, [search])
  const [seen, setSeen] = useState(applied)
  if (seen !== applied) {
    setSeen(applied)
    setDraft(applied)
  }
  useEffect(() => () => clearTimeout(timer.current), [])

  const valueOf = (id: string) => draft[id] ?? "all"
  const changed = filters.some(
    (f) => valueOf(f.id) !== (applied[f.id] ?? "all")
  )
  const appliedCount = filters.filter(
    (f) => (applied[f.id] ?? "all") !== "all"
  ).length

  const typed = (value: string) => {
    setLocalSearch(value)
    clearTimeout(timer.current)
    const send = () => {
      sent.current = value
      onSearchChange(value)
    }
    if (searchDelayMs <= 0) send()
    else timer.current = setTimeout(send, searchDelayMs)
  }
  const apply = () => {
    onApplyFilters?.(
      Object.fromEntries(
        Object.entries(draft).filter(([, v]) => v && v !== "all")
      )
    )
    setOpen(false)
  }
  const reset = () => {
    clearTimeout(timer.current)
    sent.current = ""
    setLocalSearch("")
    setDraft({})
    onReset()
    setOpen(false)
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-1 flex-wrap items-center gap-2">
        <div className="relative">
          <Input
            type="search"
            aria-label={searchPlaceholder}
            placeholder={searchPlaceholder}
            value={localSearch}
            onChange={(e) => typed(e.target.value)}
            className="h-9 w-[200px] pr-8 sm:w-[250px]"
          />
          {isLoading && (
            <Loader2
              aria-hidden="true"
              className="absolute top-2.5 right-2 size-4 animate-spin text-muted-foreground"
            />
          )}
        </div>

        {filters.length > 0 && (
          <>
            <Popover open={open} onOpenChange={setOpen}>
              <PopoverTrigger
                render={
                  <Button
                    variant="outline"
                    size="sm"
                    className={`relative h-9 gap-1.5 ${appliedCount > 0 ? "border-primary" : ""}`}
                  >
                    <Filter aria-hidden="true" className="size-4" />
                    <span>Filters</span>
                    {appliedCount > 0 && (
                      <span className="ml-1 flex size-4 items-center justify-center rounded-full bg-primary text-[10px] font-medium text-primary-foreground">
                        {appliedCount}
                      </span>
                    )}
                    <ChevronDown
                      aria-hidden="true"
                      className="size-3.5 opacity-60"
                    />
                  </Button>
                }
              />
              <PopoverContent align="start" className="w-[300px] p-4">
                <p className="pb-2 text-sm font-medium">Filters</p>
                <div className="space-y-4 border-t pt-3">
                  {filters.map((f) => (
                    <div key={f.id} className="space-y-1.5">
                      <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                        {f.label}
                      </span>
                      <Select
                        items={[{ value: "all", label: "Any" }, ...f.options]}
                        value={valueOf(f.id)}
                        onValueChange={(v) =>
                          setDraft((d) => ({ ...d, [f.id]: v ?? "all" }))
                        }
                      >
                        <SelectTrigger
                          aria-label={f.label}
                          className="h-9 w-full"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="all">Any</SelectItem>
                          {f.options.map((o) => (
                            <SelectItem key={o.value} value={o.value}>
                              {o.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  ))}
                </div>
                <div className="mt-4 flex gap-2 border-t pt-3">
                  <Button
                    onClick={apply}
                    disabled={!changed}
                    size="sm"
                    className="flex-1"
                  >
                    <Search aria-hidden="true" className="mr-1.5 size-4" />{" "}
                    Apply
                  </Button>
                  {(hasActiveFilters || changed) && (
                    <Button
                      variant="outline"
                      onClick={reset}
                      size="sm"
                      className="flex-1"
                    >
                      Reset <X aria-hidden="true" className="ml-1.5 size-3.5" />
                    </Button>
                  )}
                </div>
              </PopoverContent>
            </Popover>
          </>
        )}

        {hasActiveFilters && (
          <Button
            variant="ghost"
            onClick={reset}
            size="sm"
            className="h-9 px-2"
          >
            Reset <X aria-hidden="true" className="ml-1.5 size-4" />
          </Button>
        )}
      </div>
      {children ? (
        <div className="flex shrink-0 items-center gap-2">{children}</div>
      ) : null}
    </div>
  )
}
