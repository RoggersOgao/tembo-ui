"use client"

// The records of the audit log, a page at a time. The engine pages with a cursor (it reads a bounded number of
// objects per answer), so this keeps the cursors of the pages before to go back.

import { useState } from "react"
import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog"
import { Skeleton } from "@workspace/ui/components/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table"
import { LoadError } from "@/components/common/load-error"
import { useAuditRecords } from "@/hooks/use-audit"
import type { AuditFilter, AuditRecord } from "@/lib/api/audit.api"
import { formatBytes, formatNumber } from "@/lib/format"
import { Facts, formatMs, Mono } from "./parts"

function Result({ r }: { r: AuditRecord }) {
  if (r.gap) return <Badge variant="destructive">Lost</Badge>
  return (
    <Badge variant={r.status >= 400 ? "destructive" : "secondary"}>
      {r.status}
      {r.error_code ? ` ${r.error_code}` : ""}
    </Badge>
  )
}

const who = (r: AuditRecord) => {
  const name =
    r.principalName ??
    r.principal ??
    r.access_key_id ??
    (r.gap ? "—" : "Anonymous")
  // Made by this dashboard for the person signed in
  return r.via === "operator" ? `${name} · via the dashboard` : name
}

const where = (r: AuditRecord) =>
  r.bucket ? `${r.bucket}${r.key ? `/${r.key}` : ""}` : "—"

function Details({ r }: { r: AuditRecord }) {
  return (
    <Facts
      rows={[
        ["When", formatMs(r.time)],
        ["Action", r.action],
        ["Result", <Result key="r" r={r} />],
        ["Who", who(r)],
        ...(r.member ? [["Member", r.member] as [string, string]] : []),
        ...(r.access_key_id
          ? [
              ["Access key", <Mono key="k">{r.access_key_id}</Mono>] as [
                string,
                React.ReactNode,
              ],
            ]
          : []),
        ["From", [r.source_ip, r.user_agent].filter(Boolean).join(", ") || "—"],
        ["Bucket", r.bucket ?? "—"],
        ["File", r.key ? <Mono key="f">{r.key}</Mono> : "—"],
        ...(r.version_id
          ? [
              ["Version", <Mono key="v">{r.version_id}</Mono>] as [
                string,
                React.ReactNode,
              ],
            ]
          : []),
        [
          "Sent and received",
          `${formatBytes(r.bytes_in)} in, ${formatBytes(r.bytes_out)} out`,
        ],
        ["Took", `${formatNumber(Math.round(r.duration_us / 1000))} ms`],
        ...(r.gap
          ? [
              [
                "Lost",
                `${formatNumber(r.gap.dropped)} records between ${formatMs(r.gap.from)} and ${formatMs(r.gap.to)}: ${r.gap.reason}`,
              ] as [string, string],
            ]
          : []),
        ["Tenant", r.tenant],
        ["Node", r.node],
        ["Place in chain", formatNumber(r.seq)],
        ["Request", <Mono key="q">{r.request_id}</Mono>],
        ["Hash", <Mono key="h">{r.hash}</Mono>],
        ["Hash before", <Mono key="p">{r.prev}</Mono>],
      ]}
    />
  )
}

export function AuditRecords({ filter }: { filter: AuditFilter }) {
  // The cursors of the pages so far; the last is the page shown. Kept per filter: a new one starts again.
  const [pages, setPages] = useState<{
    for: AuditFilter
    cursors: (string | undefined)[]
  }>({
    for: filter,
    cursors: [undefined],
  })
  const cursors = pages.for === filter ? pages.cursors : [undefined]
  const cursor = cursors.at(-1)
  const { data, error, isPending, isPlaceholderData, refetch } =
    useAuditRecords(filter, cursor, true)
  const [open, setOpen] = useState<AuditRecord | null>(null)

  if (error && !data)
    return (
      <LoadError
        title="The audit log could not be read"
        error={error}
        onRetry={() => void refetch()}
      />
    )

  // The engine pages hour by hour and, within an hour, who by who: in time order on the page
  const rows = [...(data?.items ?? [])].sort((a, b) => a.time - b.time)
  return (
    <div className="grid gap-3">
      <div className="overflow-x-auto rounded-lg border">
        <Table aria-busy={isPlaceholderData}>
          <TableHeader>
            <TableRow>
              <TableHead>When</TableHead>
              <TableHead>Who</TableHead>
              <TableHead>Action</TableHead>
              <TableHead>Where</TableHead>
              <TableHead>Result</TableHead>
              <TableHead>From</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isPending ? (
              Array.from({ length: 5 }, (_, i) => (
                <TableRow key={i}>
                  <TableCell colSpan={6}>
                    <Skeleton className="h-5 w-full" />
                  </TableCell>
                </TableRow>
              ))
            ) : rows.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={6}
                  className="py-10 text-center text-muted-foreground"
                >
                  {data?.next
                    ? "Nothing in this part of the log. Look further with Next."
                    : "Nothing matches."}
                </TableCell>
              </TableRow>
            ) : (
              rows.map((r) => (
                <TableRow
                  key={`${r.node}-${r.tenant}-${r.seq}-${r.hash}`}
                  className="cursor-pointer"
                  tabIndex={0}
                  onClick={() => setOpen(r)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault()
                      setOpen(r)
                    }
                  }}
                >
                  <TableCell className="whitespace-nowrap text-muted-foreground tabular-nums">
                    {formatMs(r.time)}
                  </TableCell>
                  <TableCell className="max-w-48 truncate">{who(r)}</TableCell>
                  <TableCell className="font-medium">{r.action}</TableCell>
                  <TableCell className="max-w-72 truncate" title={where(r)}>
                    {where(r)}
                  </TableCell>
                  <TableCell>
                    <Result r={r} />
                  </TableCell>
                  <TableCell className="max-w-40 truncate text-muted-foreground">
                    {r.source_ip ?? "—"}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
      <div className="flex items-center justify-between gap-3 text-sm">
        <span className="text-muted-foreground">
          Page {cursors.length}
          {rows.length > 0 && ` · ${formatNumber(rows.length)} records`}
        </span>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            disabled={cursors.length < 2}
            onClick={() =>
              setPages({ for: filter, cursors: cursors.slice(0, -1) })
            }
          >
            Previous
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={!data?.next || isPlaceholderData}
            onClick={() =>
              setPages({ for: filter, cursors: [...cursors, data!.next!] })
            }
          >
            Next
          </Button>
        </div>
      </div>

      <Dialog open={!!open} onOpenChange={(next) => !next && setOpen(null)}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{open?.action}</DialogTitle>
            <DialogDescription>
              One record of the audit log, as the engine keeps it
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-[65vh] overflow-y-auto">
            {open && <Details r={open} />}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
