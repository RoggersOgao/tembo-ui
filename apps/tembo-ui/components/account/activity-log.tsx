"use client"

import { useMemo } from "react"
import { useSearchParams } from "next/navigation"
import { Badge } from "@workspace/ui/components/badge"
import { LoadError } from "@/components/common/load-error"
import { DataTable } from "@/components/data-table/data-table"
import type { ExportColumn } from "@/components/data-table/export"
import type { Col } from "@/components/data-table/features"
import { PageHeader } from "@/components/layout/page-header"
import { useActivity } from "@/hooks/use-account"
import type { Activity } from "@/lib/api/account.api"
import { formatDateTime, timeAgo } from "@/lib/format"
import { patchParams } from "@/lib/url-params"
import { ActionText, actionOf } from "./activity-line"

const HOW = { session: "Dashboard", key: "REST API", s3: "S3" } as const
const filters = [
  {
    id: "entityType",
    label: "About",
    options: [
      { value: "bucket", label: "Buckets" },
      { value: "object", label: "Files" },
      { value: "key", label: "Access keys" },
    ],
  },
  {
    id: "days",
    label: "When",
    options: [
      { value: "1", label: "Last 24 hours" },
      { value: "7", label: "Last 7 days" },
      { value: "30", label: "Last 30 days" },
      { value: "90", label: "Last 90 days" },
    ],
  },
] as const

const columns: Col<Activity>[] = [
  {
    id: "what",
    header: "What happened",
    enableHiding: false,
    cell: ({ row }) => (
      <div className="max-w-[min(32rem,70vw)]">
        <ActionText activity={row.original} />
      </div>
    ),
  },
  {
    id: "via",
    header: "How",
    cell: ({ row }) => (
      <Badge variant="secondary">
        {HOW[row.original.metadata?.via ?? "session"]}
      </Badge>
    ),
  },
  {
    id: "from",
    header: "From",
    cell: ({ row: { original: a } }) => (
      <span className="text-muted-foreground">
        {[a.ipAddress, a.userAgent].filter(Boolean).join(", ") || "–"}
      </span>
    ),
  },
  {
    id: "when",
    header: "When",
    cell: ({ row }) => (
      <time
        dateTime={row.original.createdAt}
        title={formatDateTime(row.original.createdAt)}
        className="text-muted-foreground"
      >
        {timeAgo(row.original.createdAt)}
      </time>
    ),
  },
]
const exported: readonly ExportColumn<Activity>[] = [
  { header: "When", value: (a) => a.createdAt },
  { header: "What", value: (a) => actionOf(a.action).label },
  { header: "Name", value: (a) => a.metadata?.name },
  { header: "How", value: (a) => a.metadata?.via },
  { header: "IP address", value: (a) => a.ipAddress },
  { header: "Browser", value: (a) => a.userAgent },
]

interface View {
  search: string
  applied: Record<string, string>
  desc: boolean
  pageIndex: number
  pageSize: number
}
const SIZES = [20, 50, 100]

function viewFrom(params: { get: (name: string) => string | null }): View {
  const size = Number(params.get("size"))
  return {
    search: params.get("q") ?? "",
    applied: Object.fromEntries(
      filters.flatMap((f) => {
        const value = params.get(f.id)
        return value && f.options.some((o) => o.value === value)
          ? [[f.id, value]]
          : []
      })
    ),
    desc: params.get("sort") !== "oldest",
    pageIndex: Math.max(
      0,
      (Number.parseInt(params.get("page") ?? "", 10) || 1) - 1
    ),
    pageSize: SIZES.includes(size) ? size : SIZES[0]!,
  }
}

/** The history comes a page at a time from the API, which also does the search, the filters and the sorting. */
export function ActivityLog() {
  // The address is the state: it can be shared, and Back works
  const params = useSearchParams()
  const view = useMemo(() => viewFrom(params), [params])
  const change = (next: Partial<View>) => {
    // Anything but turning the page starts again at the first
    const now = { ...view, pageIndex: 0, ...next }
    patchParams({
      q: now.search.trim() || null,
      ...Object.fromEntries(
        filters.map((f) => [f.id, now.applied[f.id] ?? null])
      ),
      sort: now.desc ? null : "oldest",
      page: now.pageIndex ? String(now.pageIndex + 1) : null,
      size: now.pageSize === SIZES[0] ? null : String(now.pageSize),
    })
  }
  const { data, isPending, isPlaceholderData, error, refetch } = useActivity({
    page: view.pageIndex + 1,
    limit: view.pageSize,
    search: view.search.trim(),
    sortOrder: view.desc ? "desc" : "asc",
    ...view.applied,
  })
  const active =
    view.search.trim() !== "" || Object.keys(view.applied).length > 0
  const pagination = useMemo(
    () => ({ pageIndex: view.pageIndex, pageSize: view.pageSize }),
    [view.pageIndex, view.pageSize]
  )

  return (
    <>
      <PageHeader
        title="Activity"
        description="Who did what in your account, and from where."
      />
      {error && !data ? (
        <LoadError
          title="The activity could not be loaded"
          error={error}
          onRetry={() => void refetch()}
        />
      ) : (
        <DataTable
          columns={columns}
          rows={data?.rows ?? []}
          exportColumns={exported}
          exportLabel="This page"
          getRowId={(a) => a.id}
          total={data?.pagination.total ?? 0}
          pagination={pagination}
          onPaginationChange={change}
          pageSizes={SIZES}
          sort={{ id: "when", desc: view.desc }}
          onSortChange={() => change({ desc: !view.desc })}
          sortable={["when"]}
          isLoading={isPending}
          noun="event"
          empty={active ? "Nothing matches." : "Nothing has happened yet."}
          toolbar={{
            searchPlaceholder: "Search by name or address…",
            search: view.search,
            onSearchChange: (search) => change({ search }),
            filters,
            applied: view.applied,
            onApplyFilters: (applied) => change({ applied }),
            onReset: () => change({ search: "", applied: {} }),
            hasActiveFilters: active,
            isLoading: isPlaceholderData,
          }}
        />
      )}
    </>
  )
}
