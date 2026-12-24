// components/data-table/use-data-table.ts
//
// The state behind a table or a grid that holds all its rows in memory: search text, filters, sorting, page. It
// returns the rows to show on the current page and the total after filtering. (A table whose rows come a page at a
// time from the server keeps this state itself and passes it to <DataTable> the same way: see the activity table.)

import { useCallback, useEffect, useMemo, useState } from "react"

import { patchParams, readParams } from "@/lib/url-params"

export interface FilterDef<T> {
  id: string
  label: string
  options: readonly { value: string; label: string }[]
  /** Whether a row passes when this filter is set to `value` (never called for "all"). */
  match: (row: T, value: string) => boolean
}

export interface SortDef<T> {
  /** Column id this sorts, as in the column definition. */
  id: string
  compare: (a: T, b: T) => number
}

export interface UseDataTableOptions<T> {
  rows: readonly T[]
  /** The text a search looks in. Leave out when the search is done elsewhere (the server). */
  searchOf?: (row: T) => string
  filters?: readonly FilterDef<T>[]
  sorts?: readonly SortDef<T>[]
  /** Rows that stay above the others whatever the sort, like folders above files. */
  first?: (row: T) => boolean
  pageSize?: number
  /** A starting sort, e.g. newest first. */
  initialSort?: { id: string; desc: boolean }
  /**
   * Keep the table's state in the address: `q` (when the hook owns the search), `f_<filter id>`, `sort` (`name` or
   * `-name` for descending), `page` (from 1) and `size`. A value equal to its default is left out. A string prefixes
   * every key (`runs.q`, `runs.page`) for a page with several tables; `false` keeps the state in memory only
   * (a table in a dialog).
   */
  urlKey?: string | false
}

export type FilterValues = Record<string, string>

export function useDataTable<T>({
  rows,
  searchOf,
  filters = [],
  sorts = [],
  first,
  pageSize: initialSize = 10,
  initialSort,
  urlKey = "",
}: UseDataTableOptions<T>) {
  const [search, setSearch] = useState("")
  const [applied, setApplied] = useState<FilterValues>({})
  const [sort, setSort] = useState<{ id: string; desc: boolean } | null>(
    initialSort ?? null
  )
  const [asked, setPagination] = useState({
    pageIndex: 0,
    pageSize: initialSize,
  })

  // ── The address ─────────────────────────────────────────────────────────────
  const synced = urlKey !== false
  // Only whether there is a search matters here: callers pass `searchOf` as an inline function, new on every render.
  const hasSearch = !!searchOf
  const prefix = urlKey === false || urlKey === "" ? "" : `${urlKey}.`
  const key = useCallback((name: string) => `${prefix}${name}`, [prefix])
  // Nothing is written until what the address held has been read, or the defaults would wipe it.
  const [hydrated, setHydrated] = useState(!synced)

  const fromUrl = useCallback(() => {
    const params = readParams()
    const q = hasSearch ? (params.get(key("q")) ?? "") : ""
    const next: FilterValues = {}
    for (const f of filters) {
      const v = params.get(key(`f_${f.id}`))
      if (v && v !== "all" && f.options.some((o) => o.value === v))
        next[f.id] = v
    }
    const rawSort = params.get(key("sort"))
    const sortId = rawSort?.replace(/^-/, "")
    const nextSort =
      rawSort && sortId && sorts.some((s) => s.id === sortId)
        ? { id: sortId, desc: rawSort.startsWith("-") }
        : (initialSort ?? null)
    const page = Math.max(
      1,
      Number.parseInt(params.get(key("page")) ?? "", 10) || 1
    )
    const size = Number.parseInt(params.get(key("size")) ?? "", 10)
    setSearch(q)
    setApplied(next)
    setSort(nextSort)
    setPagination({
      pageIndex: page - 1,
      pageSize: size > 0 && size <= 200 ? size : initialSize,
    })
    // `filters`, `sorts` and `initialSort` are definitions made once by the caller
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, hasSearch, initialSize])

  // On load, and when the address changes by itself (back / forward), take its state.
  useEffect(() => {
    if (!synced) return
    // Not read while rendering: Next puts the new address in place only after the first render of a page
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fromUrl()
    setHydrated(true)
    window.addEventListener("popstate", fromUrl)
    return () => window.removeEventListener("popstate", fromUrl)
  }, [synced, fromUrl])

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase()
    let out = rows.filter((row) => {
      if (needle && searchOf && !searchOf(row).toLowerCase().includes(needle))
        return false
      return filters.every((f) => {
        const value = applied[f.id]
        return !value || value === "all" || f.match(row, value)
      })
    })
    const by = sort && sorts.find((s) => s.id === sort.id)
    if (by && sort) {
      const dir = sort.desc ? -1 : 1
      out = [...out].sort((a, b) => dir * by.compare(a, b))
    }
    if (first) out = [...out.filter(first), ...out.filter((row) => !first(row))]
    return out
    // `filters`, `sorts` and `first` are definitions made once by the caller
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, search, applied, sort])

  const total = filtered.length
  const pageCount = Math.max(1, Math.ceil(total / asked.pageSize))

  // Searching, filtering or deleting rows can leave the page past the end: step back. (Not while there are no rows
  // at all: they may still be loading, and a page held in the address must survive until they arrive.)
  const pageIndex =
    rows.length === 0
      ? asked.pageIndex
      : Math.min(asked.pageIndex, pageCount - 1)
  const pagination = useMemo(
    () => ({ pageIndex, pageSize: asked.pageSize }),
    [pageIndex, asked.pageSize]
  )

  // State into the address. Typing settles for a moment first; everything else is at once.
  useEffect(() => {
    if (!synced || !hydrated) return
    const write = () => {
      const patch: Record<string, string | null> = {}
      if (hasSearch) patch[key("q")] = search.trim() || null
      for (const f of filters) {
        const v = applied[f.id]
        patch[key(`f_${f.id}`)] = v && v !== "all" ? v : null
      }
      const isDefaultSort =
        (sort?.id ?? null) === (initialSort?.id ?? null) &&
        (sort?.desc ?? false) === (initialSort?.desc ?? false)
      patch[key("sort")] =
        sort && !isDefaultSort ? `${sort.desc ? "-" : ""}${sort.id}` : null
      patch[key("page")] =
        pagination.pageIndex > 0 ? String(pagination.pageIndex + 1) : null
      patch[key("size")] =
        pagination.pageSize !== initialSize ? String(pagination.pageSize) : null
      patchParams(patch)
    }
    const t = setTimeout(write, search ? 250 : 0)
    return () => clearTimeout(t)
    // `filters` and `initialSort` are definitions made once by the caller
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    synced,
    hydrated,
    key,
    hasSearch,
    search,
    applied,
    sort,
    pagination,
    initialSize,
  ])

  const pageRows = useMemo(
    () =>
      filtered.slice(
        pagination.pageIndex * pagination.pageSize,
        (pagination.pageIndex + 1) * pagination.pageSize
      ),
    [filtered, pagination]
  )

  const onSearchChange = useCallback((q: string) => {
    setSearch(q)
    setPagination((p) => ({ ...p, pageIndex: 0 }))
  }, [])
  const onApplyFilters = useCallback((next: FilterValues) => {
    setApplied(next)
    setPagination((p) => ({ ...p, pageIndex: 0 }))
  }, [])
  const onReset = useCallback(() => {
    setSearch("")
    setApplied({})
    setPagination((p) => ({ ...p, pageIndex: 0 }))
  }, [])

  const activeFilterCount = Object.values(applied).filter(
    (v) => v && v !== "all"
  ).length

  return {
    /** Every row that passes search and filters, in order. Export uses this, not just the page. */
    filtered,
    /** The rows on the current page. */
    pageRows,
    total,
    pageCount,
    pagination,
    setPagination,
    search,
    onSearchChange,
    applied,
    onApplyFilters,
    onReset,
    hasActiveFilters: search.trim() !== "" || activeFilterCount > 0,
    activeFilterCount,
    sort,
    setSort,
  }
}

export type DataTableState<T> = ReturnType<typeof useDataTable<T>>
