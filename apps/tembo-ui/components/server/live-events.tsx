"use client"

// Two cards for the Server page: the engine's live event streams (GET /{bucket}?tembo-events, Server-Sent Events or
// a WebSocket), and its counters for monitoring systems. Asked through the Tembo API; the control token stays there.

import { useEffect, useState } from "react"
import Link from "next/link"
import { Gauge, Radio } from "lucide-react"
import { Badge } from "@workspace/ui/components/badge"
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { cn } from "@workspace/ui/lib/utils"
import { Facts } from "@/components/audit/parts"
import { useEngineMetrics, useLiveEvents } from "@/hooks/use-audit"
import type { LiveStatus } from "@/lib/api/audit.api"
import { formatNumber } from "@/lib/format"

type On = Extract<LiveStatus, { enabled: true }>

/** Events a second, from the count of events seen at the last two answers. */
function useRate(status: On | undefined, at: number): number | null {
  const [seen, setSeen] = useState<{
    last: { at: number; queued: number } | null
    rate: number | null
  }>({ last: null, rate: null })
  useEffect(() => {
    if (!status) return
    // eslint-disable-next-line react-hooks/set-state-in-effect -- a reading per answer from the server
    setSeen((before) => {
      const last = before.last
      if (last?.at === at) return before
      const secs = last ? (at - last.at) / 1000 : 0
      // A restart starts the count again: no rate from that
      const rate =
        last && secs > 0 && status.queued >= last.queued
          ? (status.queued - last.queued) / secs
          : before.rate
      return { last: { at, queued: status.queued }, rate }
    })
  }, [status, at])
  return seen.rate
}

const n = (v: number | string | undefined) =>
  typeof v === "number" ? formatNumber(v) : (v ?? "—")

function Warn({ value }: { value: number }) {
  return (
    <span className={cn(value > 0 && "text-destructive")}>
      {formatNumber(value)}
    </span>
  )
}

export function LiveEvents() {
  const { data, error, dataUpdatedAt } = useLiveEvents()
  const on = data?.enabled ? data : undefined
  const rate = useRate(on, dataUpdatedAt)
  const c = on?.cluster

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Radio aria-hidden="true" className="size-4" /> Live events
        </CardTitle>
        <CardDescription>
          Changes to a bucket streamed to apps as they happen, on this node.
          Counted since the engine started.
        </CardDescription>
        <CardAction>
          {data && (
            <Badge variant={data.enabled ? "secondary" : "outline"}>
              {data.enabled ? "On" : "Off"}
            </Badge>
          )}
        </CardAction>
      </CardHeader>
      <CardContent>
        {error && !data ? (
          <p className="text-sm text-destructive">{error.message}</p>
        ) : !data ? (
          <Skeleton className="h-40 w-full" />
        ) : !data.enabled ? (
          <p className="text-sm text-muted-foreground">
            The engine runs with TEMBO_EVENTS_LIVE=off, so apps cannot follow
            buckets as they change. Remove that setting and restart the engine
            to turn them on.
          </p>
        ) : (
          <Facts
            rows={[
              ["Node", data.node],
              ["Streams open", formatNumber(data.connections)],
              ["Buckets watched", formatNumber(data.watchedBuckets)],
              [
                "Events / s",
                rate == null ? "Measuring…" : rate.toFixed(rate < 10 ? 1 : 0),
              ],
              ["Events seen", formatNumber(data.queued)],
              ["Kept for resuming", formatNumber(data.written)],
              ["Missed (queue full)", <Warn key="d" value={data.dropped} />],
              ["Write failures", <Warn key="w" value={data.writeFailures} />],
              [
                "Clients cut off for not reading",
                <Warn key="s" value={data.stalled} />,
              ],
              [
                "Streams ended, too far behind",
                <Warn key="o" value={data.overflows} />,
              ],
              [
                "Streams refused past a limit",
                <Warn key="r" value={data.refused} />,
              ],
              ...(data.stalledWrites != null
                ? [
                    [
                      "Connections closed, nothing read",
                      <Warn key="sw" value={data.stalledWrites} />,
                    ] as [string, React.ReactNode],
                  ]
                : []),
              [
                "Home moved, lease not renewed",
                <Warn key="h" value={data.staleHome} />,
              ],
              ...(c
                ? ([
                    ["In the cluster as", n(c.nodeId)],
                    ["Watching for other nodes", n(c.watchersHeld)],
                    [
                      "Sent to a bucket's home node",
                      `${n(c.forwardedTotal)} (${n(c.forwardFailuresTotal)} failed, ${n(c.forwardDroppedTotal)} dropped)`,
                    ],
                    [
                      "Pushed to other nodes",
                      `${n(c.pushEventsSentTotal)} events (${n(c.pushFailuresTotal)} failed)`,
                    ],
                    [
                      "Received from other nodes",
                      `${n(c.pushEventsReceivedTotal)} events`,
                    ],
                    ["Gaps between nodes", n(c.gapsTotal)],
                  ] as [string, React.ReactNode][])
                : []),
            ]}
          />
        )}
      </CardContent>
    </Card>
  )
}

/** The counters most worth a glance, first; the rest after. */
const FIRST = [
  "tembo_limits_throttled_total",
  "tembo_limits_paced_seconds_total",
  "tembo_limits_tenants",
]

export function EngineMetrics() {
  const { data, error } = useEngineMetrics()
  const shown = [...(data ?? [])]
    .sort(
      (a, b) =>
        (FIRST.indexOf(a.name) + 1 || 99) - (FIRST.indexOf(b.name) + 1 || 99)
    )
    .slice(0, 10)
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Gauge aria-hidden="true" className="size-4" /> Metrics
        </CardTitle>
        <CardDescription>
          For Prometheus and other monitoring systems
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 text-sm">
        <p className="text-muted-foreground">
          The engine answers <code>GET /_tembo/metrics</code> and{" "}
          <code>GET /_tembo/live/metrics</code> in Prometheus&apos; text format.
          Both need the engine&apos;s control token (TEMBO_CONTROL_TOKEN) in the
          header <code>x-tembo-control-token</code>: keep it out of shared
          files.
        </p>
        <pre className="overflow-x-auto rounded-lg bg-muted p-3 text-xs">
          {`scrape_configs:
  - job_name: tembo
    metrics_path: /_tembo/metrics
    static_configs:
      - targets: ["<engine address>"]
    http_headers:
      x-tembo-control-token:
        files: ["/etc/prometheus/tembo-token"]`}
        </pre>
        {error && !data ? (
          <p className="text-destructive">{error.message}</p>
        ) : !data ? (
          <Skeleton className="h-24 w-full" />
        ) : shown.length === 0 ? (
          <p className="text-muted-foreground">
            Nothing counted yet: limits are off and this is not a cluster.
          </p>
        ) : (
          <ul className="grid gap-2">
            {shown.map((m) => (
              <li
                key={m.name}
                className="flex items-baseline justify-between gap-4"
              >
                <span className="min-w-0">
                  <code className="text-xs break-all">{m.name}</code>
                  {m.help && (
                    <span className="block text-xs text-muted-foreground">
                      {m.help}
                    </span>
                  )}
                </span>
                <span className="font-medium tabular-nums">
                  {formatNumber(Math.round(m.value * 100) / 100)}
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="text-muted-foreground">
          Who did what is in the{" "}
          <Link href="/audit" className="font-medium hover:underline">
            audit log
          </Link>
          .
        </p>
      </CardContent>
    </Card>
  )
}

/** Both, side by side: the one place the Server page shows them. */
export function EngineStreams() {
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <LiveEvents />
      <EngineMetrics />
    </div>
  )
}
