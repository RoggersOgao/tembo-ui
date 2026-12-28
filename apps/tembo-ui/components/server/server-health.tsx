"use client"

// The storage engine as a whole: whether it is well, io_uring, the zero-copy subsystem's live numbers, the check for
// damaged files, every setting it runs with and every feature it has. Asked again every 5 seconds.

import { useEffect, useState, type ReactNode } from "react"
import Link from "next/link"
import { Line, LineChart, CartesianGrid, XAxis, YAxis } from "recharts"
import {
  Activity,
  CircleAlert,
  CircleCheck,
  Cpu,
  HardDrive,
  Layers,
  Network,
  RefreshCw,
  ShieldCheck,
  Zap,
} from "lucide-react"
import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card"
import {
  ChartContainer,
  ChartTooltip,
  type ChartConfig,
} from "@workspace/ui/components/chart"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { cn } from "@workspace/ui/lib/utils"
import { LoadError } from "@/components/common/load-error"
import { PageHeader } from "@/components/layout/page-header"
import { useServerHealth, useStartIntegrityCheck } from "@/hooks/use-buckets"
import { useCluster } from "@/hooks/use-cluster"
import type { ServerHealth } from "@/lib/api/storage.api"
import { WORKS } from "@/lib/docs/examples"
import { formatBytes, formatDateTime, formatNumber, plural } from "@/lib/format"
import { EngineStreams } from "./live-events"

/** How many readings the live charts keep: 5 minutes, one every 5 seconds. */
const KEEP = 60

interface Sample {
  at: number
  rss: number | null
  iops: number | null
}

function uptime(secs: number | null): string {
  if (secs == null) return "—"
  const d = Math.floor(secs / 86_400)
  const h = Math.floor((secs % 86_400) / 3_600)
  const m = Math.floor((secs % 3_600) / 60)
  return d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m}m` : `${m}m ${secs % 60}s`
}

/** A count the engine reports, or a dash from an engine too old to. */
const count = (
  n: number | undefined,
  say: (n: number) => string = formatNumber
) => (n === undefined ? "—" : say(n))
const micros = (us: number) =>
  us >= 1_000
    ? `${(us / 1_000).toFixed(1)} ms`
    : `${formatNumber(Math.round(us))} µs`
const percent = (n: number) =>
  `${(n * 100).toFixed(n > 0 && n < 0.01 ? 2 : 0)}%`

function OnOff({
  on,
  yes = "On",
  no = "Off",
}: {
  on: boolean | null | undefined
  yes?: string
  no?: string
}) {
  if (on == null) return <span className="text-muted-foreground">—</span>
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 font-medium",
        on ? "text-foreground" : "text-muted-foreground"
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "size-2 rounded-full",
          on ? "bg-[var(--chart-storage)]" : "bg-muted-foreground/40"
        )}
      />
      {on ? yes : no}
    </span>
  )
}

/** A part of a whole, as a bar with its number beside it. */
function Meter({
  label,
  value,
  max,
  text,
  warnAt = 0.85,
}: {
  label: string
  value: number
  max: number
  text: string
  warnAt?: number
}) {
  const share = max > 0 ? Math.min(1, value / max) : 0
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-medium tabular-nums">{text}</span>
      </div>
      <div
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={value}
        className="h-2 overflow-hidden rounded-full bg-muted"
      >
        <div
          className={cn(
            "h-full rounded-full",
            share >= warnAt ? "bg-destructive" : "bg-[var(--chart-storage)]"
          )}
          style={{ width: `${share * 100}%` }}
        />
      </div>
    </div>
  )
}

function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[auto_1fr]">
      {rows.map(([term, value]) => (
        <div key={term} className="contents">
          <dt className="text-muted-foreground">{term}</dt>
          <dd className="min-w-0 font-medium break-words">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

function Tile({
  label,
  value,
  hint,
  className,
}: {
  label: string
  value: ReactNode
  hint?: string
  className?: string
}) {
  return (
    <div className={cn("bg-card px-4 py-4 sm:px-5", className)}>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">
        {value}
      </dd>
      {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

const clock = new Intl.DateTimeFormat("en", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
})

/** One measure over the last minutes, one line, one axis. */
function LiveChart({
  samples,
  field,
  label,
  format,
}: {
  samples: Sample[]
  field: "rss" | "iops"
  label: string
  format: (n: number) => string
}) {
  const config = {
    [field]: { label, color: "var(--chart-storage)" },
  } satisfies ChartConfig
  const points = samples.filter((s) => s[field] != null)
  if (points.length < 2)
    return (
      <p className="flex h-48 items-center justify-center text-sm text-muted-foreground">
        Gathering readings…
      </p>
    )
  const last = points.at(-1)![field]!
  return (
    <ChartContainer
      config={config}
      className="aspect-auto h-48 w-full"
      role="img"
      aria-label={`${label}, last ${points.length} readings, now ${format(last)}`}
    >
      <LineChart
        data={points}
        margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
      >
        <CartesianGrid vertical={false} />
        <XAxis
          dataKey="at"
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          minTickGap={48}
          tickFormatter={(v: number) => clock.format(v)}
        />
        <YAxis
          width={64}
          tickLine={false}
          axisLine={false}
          domain={[0, "auto"]}
          tickFormatter={format}
        />
        <ChartTooltip
          content={({ active, payload }) => {
            const point = active
              ? (payload?.[0]?.payload as Sample | undefined)
              : undefined
            if (!point || point[field] == null) return null
            return (
              <div className="rounded-lg border bg-popover px-3 py-2 text-popover-foreground shadow-md">
                <p className="text-sm font-semibold tabular-nums">
                  {format(point[field]!)}
                </p>
                <p className="text-xs text-muted-foreground">
                  {clock.format(point.at)}
                </p>
              </div>
            )
          }}
        />
        <Line
          dataKey={field}
          type="monotone"
          stroke={`var(--color-${field})`}
          strokeWidth={2}
          dot={false}
          activeDot={{ r: 4, stroke: "var(--card)", strokeWidth: 2 }}
          isAnimationActive={false}
        />
      </LineChart>
    </ChartContainer>
  )
}

/** Each answer adds a reading, so the charts fill while the page is open. */
function useSamples(
  health: ServerHealth | undefined,
  updatedAt: number
): Sample[] {
  const [samples, setSamples] = useState<Sample[]>([])
  useEffect(() => {
    if (!health) return
    const sample = {
      at: updatedAt,
      rss: health.process?.rssBytes ?? null,
      iops: health.zeroCopy?.operations.iops ?? null,
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a reading per answer from the server
    setSamples((before) =>
      before.at(-1)?.at === sample.at
        ? before
        : [...before, sample].slice(-KEEP)
    )
  }, [health, updatedAt])
  return samples
}

export function ServerHealthPage() {
  const { data, error, refetch, isFetching, dataUpdatedAt } = useServerHealth()
  const check = useStartIntegrityCheck()
  const samples = useSamples(data, dataUpdatedAt)
  // Only asked for those who run the server
  const cluster = useCluster()

  if (error && !data)
    return (
      <LoadError
        title="The storage engine could not be asked how it is"
        error={error}
        onRetry={() => void refetch()}
      />
    )

  const zc = data?.zeroCopy
  const ring = data?.ioUring ?? { available: false }
  const s = data?.settings
  const last = data?.integrity?.last

  return (
    <>
      <PageHeader
        title="Server"
        description="How the storage engine is doing, live, and everything it runs with."
      >
        <Button
          variant="outline"
          onClick={() => void refetch()}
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

      {!data ? (
        <Skeleton className="h-24 w-full" />
      ) : (
        <div
          role="status"
          className={cn(
            "flex flex-wrap items-start gap-x-6 gap-y-3 rounded-xl border px-5 py-4",
            data.status === "ok"
              ? "bg-card"
              : "border-destructive/40 bg-destructive/5"
          )}
        >
          <div className="flex items-center gap-3">
            {data.status === "ok" ? (
              <CircleCheck
                aria-hidden="true"
                className="size-6 text-[var(--chart-storage)]"
              />
            ) : (
              <CircleAlert
                aria-hidden="true"
                className="size-6 text-destructive"
              />
            )}
            <div>
              <p className="font-semibold">
                {data.status === "ok"
                  ? "Everything is working"
                  : "Something needs a look"}
              </p>
              <p className="text-sm text-muted-foreground">
                Version {data.version} · region {data.region} · up{" "}
                {uptime(data.uptimeSecs)}
              </p>
            </div>
          </div>
          {data.concerns.length > 0 && (
            <ul className="grid gap-1 text-sm sm:ml-auto">
              {data.concerns.map((c) => (
                <li key={c} className="flex items-center gap-2">
                  <CircleAlert
                    aria-hidden="true"
                    className="size-4 shrink-0 text-destructive"
                  />{" "}
                  {c}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border md:grid-cols-3 xl:grid-cols-7">
        <Tile
          label="Operations / s"
          value={zc ? formatNumber(Math.round(zc.operations.iops)) : "—"}
          hint={
            zc ? `${zc.operations.bandwidthMbps.toFixed(1)} MB/s` : undefined
          }
        />
        <Tile
          label="Latency p50"
          value={zc ? micros(zc.operations.latencyP50Us) : "—"}
          hint={zc ? `p99 ${micros(zc.operations.latencyP99Us)}` : undefined}
        />
        <Tile
          label="Latency p99.9"
          value={zc ? micros(zc.operations.latencyP999Us) : "—"}
          hint={zc ? `${percent(zc.operations.errorRate)} errors` : undefined}
        />
        <Tile
          label="Cache hit rate"
          value={zc ? percent(zc.cache.hitRate) : "—"}
          hint={
            zc
              ? `${formatNumber(zc.cache.entries)} files kept in memory`
              : undefined
          }
        />
        <Tile
          label="Server memory"
          value={
            data?.process?.rssBytes != null
              ? formatBytes(data.process.rssBytes)
              : "—"
          }
          hint={
            data?.process?.peakRssBytes
              ? `peak ${formatBytes(data.process.peakRssBytes)}`
              : data && !data.admin
                ? "for those who run it"
                : undefined
          }
        />
        <Tile
          label="Open files"
          value={
            zc
              ? formatNumber(zc.openFiles)
              : data?.process?.openFiles != null
                ? formatNumber(data.process.openFiles)
                : "—"
          }
          hint={
            data?.process?.threads
              ? `${formatNumber(data.process.threads)} engine ${data.process.threads === 1 ? "thread" : "threads"}`
              : undefined
          }
        />
        <Tile
          label="Machine"
          className="col-span-2 md:col-span-3 xl:col-span-1"
          value={
            data?.process?.cpus != null
              ? `${formatNumber(data.process.cpus)} ${data.process.cpus === 1 ? "CPU" : "CPUs"}`
              : "—"
          }
          hint={
            data?.process?.machineMemoryBytes != null
              ? `${formatBytes(data.process.machineMemoryBytes)} memory`
              : data && !data.admin
                ? "for those who run it"
                : undefined
          }
        />
      </dl>

      {cluster.data?.mode === "cluster" && (
        <Link
          href="/cluster"
          className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border bg-card px-5 py-3 text-sm hover:bg-muted/40"
        >
          <Network aria-hidden="true" className="size-4" />
          <span className="font-medium">
            Part of cluster {cluster.data.clusterId}
          </span>
          <span className="text-muted-foreground">
            This is node {cluster.data.node} of{" "}
            {cluster.data.members.filter((m) => m.state !== "Left").length}. The
            numbers here are this node&apos;s own.
          </span>
          <span className="font-medium underline-offset-4 sm:ml-auto">
            See the cluster
          </span>
        </Link>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Operations per second</CardTitle>
            <CardDescription>
              Reads and writes through the zero-copy subsystem, since this page
              was opened
            </CardDescription>
          </CardHeader>
          <CardContent>
            {zc ? (
              <LiveChart
                samples={samples}
                field="iops"
                label="Operations per second"
                format={(n) => formatNumber(Math.round(n))}
              />
            ) : (
              <p className="text-sm text-muted-foreground">
                Only the zero-copy store counts its operations.
              </p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Server memory</CardTitle>
            <CardDescription>
              What the engine&apos;s process holds, since this page was opened
            </CardDescription>
          </CardHeader>
          <CardContent>
            {data?.process ? (
              <LiveChart
                samples={samples}
                field="rss"
                label="Server memory"
                format={formatBytes}
              />
            ) : (
              <p className="text-sm text-muted-foreground">
                Shown to the people who run this server.
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2 2xl:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Zap aria-hidden="true" className="size-4" /> io_uring
            </CardTitle>
            <CardDescription>
              The Linux interface every file is read and written through: many
              pieces to the disk in one system call. Counted since the engine
              started.
            </CardDescription>
            <CardAction>
              {data && (
                <Badge
                  variant={data.ioUring.available ? "secondary" : "destructive"}
                >
                  {data.ioUring.available ? "In use" : "Not available"}
                </Badge>
              )}
            </CardAction>
          </CardHeader>
          <CardContent>
            {!data ? (
              <Skeleton className="h-32 w-full" />
            ) : (
              <Facts
                rows={[
                  [
                    "File reads and writes",
                    <OnOff
                      key="f"
                      on={data.ioUring.available}
                      yes="Through io_uring"
                      no="Plain system calls"
                    />,
                  ],
                  [
                    "Rings",
                    count(
                      ring.rings,
                      (n) =>
                        `${formatNumber(n)} ${n === 1 ? "thread" : "threads"}`
                    ),
                  ],
                  ["Reads and writes", count(ring.calls)],
                  ["Pieces done", count(ring.completed)],
                  ["In flight", count(ring.inFlight)],
                  ["Failed", count(ring.failed)],
                  ["With plain system calls", count(ring.plain)],
                ]}
              />
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Cpu aria-hidden="true" className="size-4" /> Zero-copy subsystem
            </CardTitle>
            <CardDescription>
              Its memory pool, queues and room for more work
            </CardDescription>
            <CardAction>
              {zc && (
                <Badge
                  variant={
                    zc.health === "Healthy" ? "secondary" : "destructive"
                  }
                >
                  {zc.health}
                </Badge>
              )}
            </CardAction>
          </CardHeader>
          <CardContent className="grid gap-4">
            {!data ? (
              <Skeleton className="h-32 w-full" />
            ) : !zc ? (
              <p className="text-sm text-muted-foreground">
                This server keeps files{" "}
                {s?.storage === "files" ? "as plain files" : "in memory"}. Set{" "}
                <code>TEMBO_STORAGE=zero-copy</code> to use it.
              </p>
            ) : (
              <>
                <Meter
                  label="Memory pool in use"
                  value={zc.memory.pressure}
                  max={1}
                  text={`${formatBytes(zc.memory.liveBytes)} · ${percent(zc.memory.pressure)}`}
                />
                <Meter
                  label="Operation slots in use"
                  value={zc.backpressure.capacity - zc.backpressure.available}
                  max={zc.backpressure.capacity}
                  text={`${formatNumber(zc.backpressure.capacity - zc.backpressure.available)} of ${formatNumber(zc.backpressure.capacity)}`}
                  warnAt={0.9}
                />
                <Facts
                  rows={[
                    [
                      "Queued / running",
                      `${formatNumber(zc.scheduler.queued)} / ${formatNumber(zc.scheduler.active)}`,
                    ],
                    [
                      "Waiting for a slot",
                      formatNumber(zc.backpressure.waiting),
                    ],
                    [
                      "Small buffers free",
                      formatNumber(zc.memory.smallBuffersFree),
                    ],
                    ["Allocated in all", formatBytes(zc.memory.allocatedBytes)],
                    [
                      "Cache",
                      `${formatBytes(zc.cache.sizeBytes)} · ${formatNumber(zc.cache.evictions)} evicted`,
                    ],
                  ]}
                />
              </>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck aria-hidden="true" className="size-4" /> Damaged
              files
            </CardTitle>
            <CardDescription>
              Every file is read back and compared with its Merkle tree
              {s?.integrityEveryHours
                ? `, every ${s.integrityEveryHours} hours`
                : ""}
            </CardDescription>
            <CardAction>
              {data?.admin && data.integrity && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={data.integrity.running || check.isPending}
                  onClick={() => check.mutate(undefined)}
                >
                  {data.integrity.running ? "Checking…" : "Check now"}
                </Button>
              )}
            </CardAction>
          </CardHeader>
          <CardContent>
            {!data ? (
              <Skeleton className="h-32 w-full" />
            ) : !data.integrity ? (
              <p className="text-sm text-muted-foreground">
                Files are not checked: they are not on disk, or
                TEMBO_INTEGRITY_CHECK is off.
              </p>
            ) : !last ? (
              <p className="text-sm text-muted-foreground">
                {data.integrity.running
                  ? "The first check is going on."
                  : "No check has run yet."}
              </p>
            ) : (
              <div className="grid gap-4">
                <Facts
                  rows={[
                    [
                      "Last check",
                      last.finishedMs
                        ? formatDateTime(
                            new Date(last.finishedMs).toISOString()
                          )
                        : "Going on now",
                    ],
                    ["Files read back", formatNumber(last.checked)],
                    ["Intact", formatNumber(last.intact)],
                    [
                      "Trees made for new files",
                      formatNumber(last.fingerprinted),
                    ],
                    ["Bytes read", formatBytes(last.bytes)],
                  ]}
                />
                {data.admin && last.damaged.length > 0 && (
                  <ul className="grid gap-1.5 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm">
                    {last.damaged.slice(0, 8).map((d) => (
                      <li key={`${d.bucket}/${d.key}`} className="truncate">
                        <span className="font-medium">
                          {d.bucket ? `${d.bucket}/` : ""}
                          {d.key}
                        </span>{" "}
                        — {d.reason}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Layers aria-hidden="true" className="size-4" /> Transactions
            </CardTitle>
            <CardDescription>
              Changes to many files that all happen or none do. One stays here
              only while it is made or taken back.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {!data ? (
              <Skeleton className="h-20 w-full" />
            ) : !data.transactions ? (
              <p className="text-sm text-muted-foreground">
                This engine does not say.
              </p>
            ) : (
              <div className="grid gap-4">
                <Facts
                  rows={[
                    ["In progress", formatNumber(data.transactions.inProgress)],
                    [
                      "Waiting for repair",
                      formatNumber(data.transactions.heldBack),
                    ],
                  ]}
                />
                {data.transactions.heldBack > 0 && (
                  <p className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm">
                    Taking back a failed transaction did not work. Its files
                    refuse changes until it does, which the engine tries every
                    30 seconds. Look at the engine&apos;s log for why.
                  </p>
                )}
                {data.admin && data.transactions.list.length > 0 && (
                  <ul className="grid gap-1.5 text-sm">
                    {data.transactions.list.map((t) => (
                      <li key={t.id} className="flex flex-wrap gap-x-2">
                        <span className="font-mono text-xs">{t.id}</span>
                        <span className="text-muted-foreground">
                          {plural(t.operations, "change")} ·{" "}
                          {t.heldBack
                            ? "waiting for repair"
                            : t.committed
                              ? "made, finishing"
                              : "being made"}{" "}
                          · since{" "}
                          {formatDateTime(
                            new Date(t.startedAtMs).toISOString()
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <HardDrive aria-hidden="true" className="size-4" /> Storage
            </CardTitle>
            <CardDescription>Where and how files are kept</CardDescription>
          </CardHeader>
          <CardContent>
            {!s ? (
              <Skeleton className="h-32 w-full" />
            ) : (
              <Facts
                rows={[
                  [
                    "Store",
                    s.storage === "zero-copy"
                      ? "Zero-copy"
                      : s.storage === "files"
                        ? "Plain files"
                        : s.storage === "memory"
                          ? "Memory (lost on restart)"
                          : "—",
                  ],
                  [
                    "Encrypted at rest",
                    <OnOff
                      key="e"
                      on={s.encryptedAtRest}
                      yes="Yes, with the server's key"
                      no="No"
                    />,
                  ],
                  [
                    "Colder storage classes",
                    <OnOff
                      key="c"
                      on={s.coldDir != null || undefined}
                      yes="On a disk of their own"
                      no="Beside the rest"
                    />,
                  ],
                  ...(data?.admin
                    ? ([
                        ["Data folder", s.dataDir ?? "—"],
                        ["Cold folder", s.coldDir ?? "—"],
                      ] as [string, ReactNode][])
                    : []),
                  [
                    "Largest request",
                    s.maxBodyBytes
                      ? `${formatBytes(s.maxBodyBytes)} (larger files: multipart, streamed)`
                      : "—",
                  ],
                ]}
              />
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Activity aria-hidden="true" className="size-4" /> Access and
              events
            </CardTitle>
            <CardDescription>Who may ask, and where events go</CardDescription>
          </CardHeader>
          <CardContent>
            {!s ? (
              <Skeleton className="h-32 w-full" />
            ) : (
              <Facts
                rows={[
                  [
                    "Signed requests (SigV4)",
                    <OnOff
                      key="sig"
                      on={s.sigv4}
                      yes="Required"
                      no="Not required (development)"
                    />,
                  ],
                  [
                    "Access keys",
                    <OnOff
                      key="ctl"
                      on={s.controlServer}
                      yes="People's keys, from this dashboard"
                      no="One fixed key"
                    />,
                  ],
                  [
                    "Event notifications",
                    <OnOff
                      key="wh"
                      on={s.webhooksSigned}
                      yes="Signed"
                      no="Not signed"
                    />,
                  ],
                  [
                    "Events to private networks",
                    <OnOff
                      key="pn"
                      on={s.webhooksToPrivateNetworks}
                      yes="Allowed"
                      no="Refused"
                    />,
                  ],
                  ["Port", s.port ?? "—"],
                  ...(data?.process
                    ? ([["Process", `pid ${data.process.pid}`]] as [
                        string,
                        ReactNode,
                      ][])
                    : []),
                ]}
              />
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Where to set things</CardTitle>
            <CardDescription>
              Settings that belong to a bucket or to you
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="grid gap-2 text-sm">
              {[
                [
                  "/buckets",
                  "Buckets",
                  "versions, locks, rules, moving to colder storage, encryption, copying, web sites, CORS, events",
                ],
                [
                  "/settings",
                  "Settings",
                  "KMS keys and the other servers buckets can be copied to",
                ],
                [
                  "/access-keys",
                  "Access keys",
                  "keys for the S3 API and the SDK",
                ],
                [
                  "/developers",
                  "Developers",
                  "the S3 API, the SDK, and what each call does",
                ],
              ].map(([href, label, what]) => (
                <li key={href}>
                  <Link href={href!} className="font-medium hover:underline">
                    {label}
                  </Link>{" "}
                  <span className="text-muted-foreground">— {what}</span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>

      {data?.admin && <EngineStreams />}

      <Card>
        <CardHeader>
          <CardTitle>What this server does</CardTitle>
          <CardDescription>
            Every S3 feature it answers, as the developer docs list them
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="grid gap-x-8 gap-y-2 text-sm md:grid-cols-2 2xl:grid-cols-3">
            {WORKS.map((w) => (
              <li key={w} className="flex gap-2">
                <CircleCheck
                  aria-hidden="true"
                  className="mt-0.5 size-4 shrink-0 text-[var(--chart-storage)]"
                />
                <span>{w}</span>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </>
  )
}
