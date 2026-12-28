"use client"

// The engine's audit log: a signed, hash-chained record of who did what on the engine. Its state, its records, a check
// that nothing was changed, files for auditors, and how long it keeps. Only for the people who run the server.

import { useMemo, useState } from "react"
import { RefreshCw, ScrollText } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@workspace/ui/components/empty"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { cn } from "@workspace/ui/lib/utils"
import { CopyButton } from "@/components/common/copy-button"
import { LoadError } from "@/components/common/load-error"
import { PageHeader } from "@/components/layout/page-header"
import { useAuditStatus } from "@/hooks/use-audit"
import type { AuditFilter, AuditStatus } from "@/lib/api/audit.api"
import { formatNumber, plural } from "@/lib/format"
import { AuditDownloads } from "./audit-downloads"
import { AuditFilterForm, EMPTY, toFilter, type Draft } from "./audit-filter"
import { AuditRecords } from "./audit-records"
import { AuditRetention } from "./audit-retention"
import { AuditVerify } from "./audit-verify"
import { Facts, formatMs, Mono, OnOff, Tile, Tiles } from "./parts"

/** Tenants the engine names itself (audit.rs): requests to /_tembo/, nobody signed, and the log's own losses. */
const BUILT_IN = ["_admin", "_anonymous", "_audit"]

function Off({ message }: { message: string }) {
  return (
    <Empty className="flex-none border border-dashed py-16">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <ScrollText aria-hidden="true" />
        </EmptyMedia>
        <EmptyTitle>The audit log is off</EmptyTitle>
        <EmptyDescription>
          The engine says: {message}. It is on unless the engine runs with
          TEMBO_AUDIT=off. Remove that setting, or set TEMBO_AUDIT=on, and
          restart the engine. Reads are written down too with
          TEMBO_AUDIT_READS=1.
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  )
}

const signingSource = (source: string) =>
  source === "data folder"
    ? "Made by the engine and kept in its data folder"
    : `From ${source}`

function Status({ s }: { s: Extract<AuditStatus, { enabled: true }> }) {
  const others = (s.keys?.published ?? []).filter(
    (k) => k.publicKey !== s.publicKey
  )
  return (
    <>
      <Tiles>
        <Tile label="Audit log" value={<OnOff on />} hint={`node ${s.node}`} />
        <Tile
          label="Written"
          value={formatNumber(s.written)}
          hint={`${plural(s.batches, "batch", "batches")} since the engine started`}
        />
        <Tile
          label="Lost"
          value={formatNumber(s.dropped)}
          warn={s.dropped > 0}
          hint={`${plural(s.gapsRecorded, "gap")} written in the log`}
        />
        <Tile
          label="Waiting"
          value={formatNumber(s.queueDepth)}
          hint={`room for ${formatNumber(s.capacity)}`}
        />
        <Tile
          label="Kept"
          value={plural(s.retentionDays, "day")}
          hint={[
            s.retentionOverrides > 0
              ? `${plural(s.retentionOverrides, "tenant")} with its own time`
              : "for every tenant",
            // Engines before it was reported leave it out
            s.oldestMs != null &&
              `records since ${new Date(s.oldestMs).toLocaleDateString(undefined, { dateStyle: "medium" })}`,
          ]
            .filter(Boolean)
            .join(", ")}
        />
        <Tile
          label="Write errors"
          value={formatNumber(s.flushErrors)}
          warn={s.flushErrors > 0}
          hint={`${formatNumber(s.deliveryFailures)} failed copies`}
        />
      </Tiles>

      <Card>
        <CardHeader>
          <CardTitle>How it is kept</CardTitle>
          <CardDescription>
            Each record holds the hash of the one before; every hour of a chain
            is signed with Ed25519. Counts are since the engine started.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Facts
            rows={[
              [
                "Reads",
                s.reads ? "Written down too" : "Only changes are written down",
              ],
              ["Writers", formatNumber(s.writers)],
              [
                "Copies to",
                [s.webhook && "a webhook", s.bucket && `bucket ${s.bucket}`]
                  .filter(Boolean)
                  .join(" and ") || "None",
              ],
              ["Signing key", signingSource(s.signingKeySource)],
              [
                "Public key",
                <span key="k" className="flex items-start gap-2">
                  <Mono>{s.publicKey}</Mono>
                  <CopyButton
                    text={s.publicKey}
                    label="Copy the public key"
                    iconOnly
                    size="icon-xs"
                    variant="ghost"
                  />
                </span>,
              ],
              ...(others.length > 0
                ? [
                    [
                      "Other keys",
                      <ul key="o" className="grid gap-1">
                        {others.map((k) => (
                          <li key={`${k.node}-${k.publicKey}`}>
                            <span className="text-muted-foreground">
                              {k.node}:
                            </span>{" "}
                            <Mono>{k.publicKey}</Mono>
                          </li>
                        ))}
                      </ul>,
                    ] as [string, React.ReactNode],
                  ]
                : []),
            ]}
          />
        </CardContent>
      </Card>
    </>
  )
}

const rangeLabelOf = (f: AuditFilter) =>
  f.from && f.to
    ? `${formatMs(Date.parse(f.from))} to ${formatMs(Date.parse(f.to))}`
    : "the last 24 hours"

export function AuditLogPage() {
  const { data, error, refetch, isFetching } = useAuditStatus()
  const [draft, setDraft] = useState<Draft>(EMPTY)
  const [filter, setFilter] = useState<AuditFilter>(
    () => toFilter(EMPTY) as AuditFilter
  )
  const tenants = useMemo(() => {
    const known = new Set(BUILT_IN)
    if (data?.enabled)
      for (const t of Object.keys(data.retention.tenants)) known.add(t)
    return [...known].sort()
  }, [data])

  const header = (
    <PageHeader
      title="Audit log"
      description="Who did what on the storage engine, signed so that nothing can be changed unseen."
    >
      <Button
        variant="outline"
        onClick={() => {
          void refetch()
          // Ranges like "the last hour" end now
          const again = toFilter(draft)
          if (typeof again !== "string") setFilter(again)
        }}
        disabled={isFetching}
      >
        <RefreshCw
          aria-hidden="true"
          className={cn(
            isFetching && "animate-spin motion-reduce:animate-none"
          )}
        />{" "}
        Refresh
      </Button>
    </PageHeader>
  )

  if (error && !data)
    return (
      <>
        {header}
        <LoadError
          title="The audit log could not be asked how it is"
          error={error}
          onRetry={() => void refetch()}
        />
      </>
    )
  if (!data)
    return (
      <>
        {header}
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-64 w-full" />
      </>
    )
  if (!data.enabled)
    return (
      <>
        {header}
        <Off message={data.message} />
      </>
    )

  const rangeLabel = rangeLabelOf(filter)
  return (
    <>
      {header}
      <Status s={data} />

      <Card>
        <CardHeader>
          <CardTitle>Records</CardTitle>
          <CardDescription>
            Oldest first, an hour at a time. Open one to see all it holds.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-5">
          <AuditFilterForm
            initial={draft}
            tenants={tenants}
            onApply={(d, f) => {
              setDraft(d)
              setFilter(f)
            }}
          />
          <AuditRecords filter={filter} />
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <AuditVerify
          key={JSON.stringify([filter.from, filter.to, filter.tenant])}
          filter={filter}
          rangeLabel={rangeLabel}
        />
        <AuditDownloads filter={filter} rangeLabel={rangeLabel} />
      </div>

      <AuditRetention retention={data.retention} tenants={tenants} />
    </>
  )
}
