"use client"

import { useMemo, useState } from "react"
import Link from "next/link"
import { CodeXml, KeyRound, Trash2 } from "lucide-react"
import { Badge } from "@workspace/ui/components/badge"
import { Button, buttonVariants } from "@workspace/ui/components/button"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@workspace/ui/components/empty"
import { toast } from "@workspace/ui/components/toast"
import { CopyButton } from "@/components/common/copy-button"
import { LoadError } from "@/components/common/load-error"
import {
  useConfirm,
  type ConfirmOptions,
} from "@/components/common/use-confirm"
import { DataTable } from "@/components/data-table/data-table"
import type { ExportColumn } from "@/components/data-table/export"
import type { Col } from "@/components/data-table/features"
import {
  useDataTable,
  type FilterDef,
  type SortDef,
} from "@/components/data-table/use-data-table"
import { PageHeader } from "@/components/layout/page-header"
import { useAccessKeys, useRevokeAccessKey } from "@/hooks/use-account"
import { SCOPES, type AccessKey } from "@/lib/api/account.api"
import { sayFailed } from "@/lib/fail"
import { formatDate, timeAgo } from "@/lib/format"
import { CreateKeyDialog } from "./create-key-dialog"
import { useCan } from "@/hooks/use-account"

const NONE: AccessKey[] = []
const expired = (k: AccessKey) =>
  !!k.expiresAt && new Date(k.expiresAt) < new Date()
const scopeLabel = (scope: string) =>
  SCOPES.find((s) => s.value === scope)?.label ?? scope

const sorts: readonly SortDef<AccessKey>[] = [
  { id: "name", compare: (a, b) => a.name.localeCompare(b.name) },
  { id: "created", compare: (a, b) => a.createdAt.localeCompare(b.createdAt) },
  {
    id: "lastUsed",
    compare: (a, b) => (a.lastUsedAt ?? "").localeCompare(b.lastUsedAt ?? ""),
  },
]
const filters: readonly FilterDef<AccessKey>[] = [
  {
    id: "status",
    label: "Status",
    options: [
      { value: "active", label: "Works" },
      { value: "expired", label: "Expired" },
    ],
    match: (k, v) => expired(k) === (v === "expired"),
  },
]
const exported: readonly ExportColumn<AccessKey>[] = [
  { header: "Name", value: (k) => k.name },
  { header: "Access key ID", value: (k) => k.s3AccessKeyId },
  { header: "Token starts with", value: (k) => k.keyPrefix },
  { header: "Permissions", value: (k) => k.scopes.join(" ") },
  { header: "Last used", value: (k) => k.lastUsedAt },
  { header: "Expires", value: (k) => k.expiresAt },
  { header: "Created", value: (k) => k.createdAt },
]

const columnsFor = (
  revoke: (key: AccessKey) => void,
  canRevoke: boolean
): Col<AccessKey>[] => [
  {
    id: "name",
    header: "Name",
    enableHiding: false,
    cell: ({ row: { original: k } }) => (
      <div>
        <p className="font-medium">{k.name}</p>
        {k.s3AccessKeyId ? (
          <div className="flex items-center gap-0.5 text-xs text-muted-foreground">
            <span className="font-mono">{k.s3AccessKeyId}</span>
            <CopyButton
              text={k.s3AccessKeyId}
              iconOnly
              label={`Copy the access key ID of ${k.name}`}
              variant="ghost"
              size="icon-xs"
            />
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            <span className="font-mono">{k.keyPrefix}…</span>, REST API only
          </p>
        )}
      </div>
    ),
  },
  {
    id: "permissions",
    header: "Permissions",
    cell: ({ row }) => (
      <div className="flex max-w-80 flex-wrap gap-1">
        {row.original.scopes.map((s) => (
          <Badge key={s} variant="secondary">
            {scopeLabel(s)}
          </Badge>
        ))}
      </div>
    ),
  },
  {
    id: "lastUsed",
    header: "Last used",
    cell: ({ row }) => (
      <span className="text-muted-foreground">
        {row.original.lastUsedAt ? timeAgo(row.original.lastUsedAt) : "Never"}
      </span>
    ),
  },
  {
    id: "expires",
    header: "Expires",
    cell: ({ row: { original: k } }) =>
      expired(k) ? (
        <Badge variant="destructive">Expired</Badge>
      ) : (
        <span className="text-muted-foreground">
          {k.expiresAt ? formatDate(k.expiresAt) : "Never"}
        </span>
      ),
  },
  {
    id: "created",
    header: "Created",
    cell: ({ row }) => (
      <span className="text-muted-foreground">
        {formatDate(row.original.createdAt)}
      </span>
    ),
  },
  {
    id: "actions",
    header: () => <span className="sr-only">Actions</span>,
    enableHiding: false,
    size: 48,
    cell: ({ row }) =>
      canRevoke && (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Revoke ${row.original.name}`}
          onClick={() => revoke(row.original)}
        >
          <Trash2 aria-hidden="true" />
        </Button>
      ),
  },
]

const revokeWords = (k: AccessKey): ConfirmOptions => ({
  title: `Revoke ${k.name}?`,
  description:
    "Anything that uses this key stops working within a few seconds, links it signed included. This cannot be undone.",
  action: "Revoke key",
  destructive: true,
})

export function AccessKeys() {
  const { data, isPending, error, refetch } = useAccessKeys()
  const { mutate } = useRevokeAccessKey()
  const [creating, setCreating] = useState(false)
  const [confirm, confirmDialog] = useConfirm()
  const canRevoke = useCan("access-keys.revoke")
  const canCreate = useCan("access-keys.create")
  const table = useDataTable({
    rows: data ?? NONE,
    searchOf: (k) => `${k.name} ${k.keyPrefix} ${k.s3AccessKeyId ?? ""}`,
    sorts,
    filters,
  })

  const columns = useMemo(
    () =>
      columnsFor(async (key) => {
        if (!(await confirm(revokeWords(key)))) return
        mutate(key.id, {
          onSuccess: () =>
            void toast.add({ type: "success", title: `${key.name} revoked` }),
          onError: (e) => sayFailed("Could not revoke the key", e),
        })
      }, canRevoke),
    [confirm, mutate, canRevoke]
  )
  const button = canCreate && (
    <Button onClick={() => setCreating(true)}>
      <KeyRound aria-hidden="true" /> Create key
    </Button>
  )

  return (
    <>
      <PageHeader
        title="Access keys"
        description="Let a script or an app use your storage without your password."
      >
        <Link
          href="/developers"
          className={buttonVariants({ variant: "outline" })}
        >
          <CodeXml aria-hidden="true" /> How to use a key
        </Link>
        {button}
      </PageHeader>
      {error && !data ? (
        <LoadError
          title="Your access keys could not be loaded"
          error={error}
          onRetry={() => void refetch()}
        />
      ) : data?.length === 0 ? (
        <Empty className="flex-none border border-dashed py-20">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <KeyRound aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>No access keys</EmptyTitle>
            <EmptyDescription>
              Create one for each script or app, with only the permissions it
              needs.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>{button}</EmptyContent>
        </Empty>
      ) : (
        <DataTable
          columns={columns}
          rows={table.pageRows}
          allRows={table.filtered}
          exportColumns={exported}
          getRowId={(k) => k.id}
          total={table.total}
          pagination={table.pagination}
          onPaginationChange={table.setPagination}
          sort={table.sort}
          onSortChange={table.setSort}
          sortable={sorts.map((s) => s.id)}
          isLoading={isPending}
          noun="key"
          empty="No key matches."
          toolbar={{
            searchPlaceholder: "Search keys…",
            search: table.search,
            onSearchChange: table.onSearchChange,
            filters,
            applied: table.applied,
            onApplyFilters: table.onApplyFilters,
            onReset: table.onReset,
            hasActiveFilters: table.hasActiveFilters,
          }}
        />
      )}
      <CreateKeyDialog open={creating} onClose={() => setCreating(false)} />
      {confirmDialog}
    </>
  )
}
