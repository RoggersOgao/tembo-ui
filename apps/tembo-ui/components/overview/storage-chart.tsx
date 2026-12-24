"use client"

import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from "recharts"
import {
  ChartContainer,
  ChartTooltip,
  type ChartConfig,
} from "@workspace/ui/components/chart"
import { formatBytes } from "@/lib/format"

const config = {
  bytes: { label: "Stored", color: "var(--chart-storage)" },
} satisfies ChartConfig
const day = new Intl.DateTimeFormat("en", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
})
const fullDay = new Intl.DateTimeFormat("en", {
  weekday: "short",
  day: "numeric",
  month: "short",
  timeZone: "UTC",
})

/** Round steps in the units people read: 0, 5 GB, 10 GB, and not 0, 4.66 GB, 9.31 GB. */
function ticksFor(max: number): number[] {
  if (max <= 0) return [0]
  const unit = 1024 ** Math.max(0, Math.floor(Math.log2(max) / 10))
  const rough = max / unit / 4
  const power = 10 ** Math.floor(Math.log10(rough))
  const step =
    ([1, 2, 2.5, 5, 10].find((n) => n * power >= rough) ?? 10) * power * unit
  return Array.from({ length: Math.ceil(max / step) + 1 }, (_, i) => i * step)
}

export function StorageChart({
  history,
}: {
  history: { date: string; bytes: number }[]
}) {
  const ticks = ticksFor(Math.max(...history.map((h) => h.bytes), 0))
  const first = history[0]
  const last = history.at(-1)
  return (
    <ChartContainer
      config={config}
      className="aspect-auto h-64 w-full"
      role="img"
      aria-label={
        first && last
          ? `Storage over 30 days, from ${formatBytes(first.bytes)} to ${formatBytes(last.bytes)}`
          : undefined
      }
    >
      <AreaChart
        data={history}
        margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
      >
        <CartesianGrid vertical={false} />
        <XAxis
          dataKey="date"
          tickLine={false}
          axisLine={false}
          tickMargin={8}
          minTickGap={40}
          tickFormatter={(v: string) => day.format(new Date(v))}
        />
        <YAxis
          width={64}
          tickLine={false}
          axisLine={false}
          ticks={ticks}
          domain={[0, ticks.at(-1) || 1]}
          tickFormatter={formatBytes}
        />
        <ChartTooltip
          content={({ active, payload }) => {
            const point = active
              ? (payload?.[0]?.payload as
                  | { date: string; bytes: number }
                  | undefined)
              : undefined
            if (!point) return null
            return (
              <div className="rounded-lg border bg-popover px-3 py-2 text-popover-foreground shadow-md">
                <p className="text-sm font-semibold tabular-nums">
                  {formatBytes(point.bytes)}
                </p>
                <p className="text-xs text-muted-foreground">
                  {fullDay.format(new Date(point.date))}
                </p>
              </div>
            )
          }}
        />
        <Area
          dataKey="bytes"
          type="monotone"
          stroke="var(--color-bytes)"
          strokeWidth={2}
          fill="var(--color-bytes)"
          fillOpacity={0.1}
          activeDot={{ r: 4, stroke: "var(--card)", strokeWidth: 2 }}
          isAnimationActive={false}
        />
      </AreaChart>
    </ChartContainer>
  )
}
