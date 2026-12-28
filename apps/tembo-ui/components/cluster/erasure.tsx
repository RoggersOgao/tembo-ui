"use client"

// Erasure coding: the cluster's default, each bucket's own policy (changed here), and how the coded objects are doing
// on every node (crates/tembo-s3-api/src/cluster/erasure/admin.rs `report()`).

import { useState, type FormEvent } from "react"
import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card"
import {
  Field,
  FieldDescription,
  FieldLabel,
} from "@workspace/ui/components/field"
import { Input } from "@workspace/ui/components/input"
import {
  NativeSelect,
  NativeSelectOption,
} from "@workspace/ui/components/native-select"
import { Skeleton } from "@workspace/ui/components/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableFrame,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table"
import { toast } from "@workspace/ui/components/toast"
import { LoadError } from "@/components/common/load-error"
import { useConfirm } from "@/components/common/use-confirm"
import { useBuckets } from "@/hooks/use-buckets"
import { useSetBucketPolicy } from "@/hooks/use-cluster"
import type {
  ClusterReport,
  ErasureReport,
  ErasureScheme,
  ErasureView,
} from "@/lib/api/cluster.api"
import { formatBytes, formatNumber, plural } from "@/lib/format"
import { Dot, Facts, sayRefused, seconds, Tile, whenMs } from "./parts"

const PRESETS = ["EC:2+1", "EC:4+2", "EC:6+3", "EC:8+3", "EC:10+4"]

const schemeText = (s: ErasureScheme) =>
  s === "replicated"
    ? "Copies"
    : `${s.scheme} (survives ${plural(s.toleratesDown, "node")} lost)`

/** `EC:4+2` -> [4, 2]; [0, 0] for anything else. */
const shardsOf = (policy: string): [number, number] => {
  const m = /^EC:(\d+)\+(\d+)$/i.exec(policy)
  return m ? [Number(m[1]), Number(m[2])] : [0, 0]
}

/** Turning it on, off, or changing it for one bucket. */
function SetPolicy({
  erasure,
  upNodes,
}: {
  erasure: ErasureReport
  upNodes: number
}) {
  const buckets = useBuckets()
  const set = useSetBucketPolicy()
  const [confirm, confirmDialog] = useConfirm()
  const [bucket, setBucket] = useState("")
  const [choice, setChoice] = useState("EC:4+2")
  const [k, setK] = useState("4")
  const [m, setM] = useState("2")
  const policy = choice === "custom" ? `EC:${k.trim()}+${m.trim()}` : choice
  const [data, parity] = shardsOf(policy)
  const width = data + parity
  const valid =
    policy === "replicated" ||
    (/^EC:\d{1,2}\+\d{1,2}$/.test(policy) &&
      data >= 1 &&
      parity >= 1 &&
      width <= 64)
  const tooWide = width > upNodes

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const name = bucket.trim()
    if (!name || !valid) return
    const ok = await confirm(
      policy === "replicated"
        ? {
            title: `Keep ${name} as copies?`,
            description: `Its erasure-coded files are turned back into ${erasure.stubCopies} whole copies each, in the background. That takes more disk.`,
            action: "Keep as copies",
          }
        : {
            title: `Code ${name} as ${policy}?`,
            description: `Its files of ${formatBytes(erasure.minSize)} and more are kept as ${data} data and ${parity} parity shards on ${width} nodes, and survive any ${plural(parity, "node")} lost. Files already there are converted in the background; smaller ones stay as copies.${tooWide ? ` The cluster has only ${plural(upNodes, "node")} up, so files stay as copies until it has ${width}.` : ""}`,
            action: "Change",
          }
    )
    if (!ok) return
    set.mutate(
      { bucket: name, policy },
      {
        onSuccess: () =>
          toast.add({ type: "success", title: `${name} changed` }),
        onError: (err) => sayRefused(`${name} could not be changed`, err),
      }
    )
  }

  return (
    <form
      onSubmit={(e) => void submit(e)}
      className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-start"
    >
      {confirmDialog}
      <Field>
        <FieldLabel htmlFor="ec-bucket">Bucket</FieldLabel>
        <Input
          id="ec-bucket"
          list="ec-buckets"
          value={bucket}
          onChange={(e) => setBucket(e.target.value)}
          placeholder="videos"
          autoComplete="off"
          required
        />
        <datalist id="ec-buckets">
          {buckets.data?.map((b) => (
            <option key={b.id} value={b.name} />
          ))}
        </datalist>
      </Field>
      <Field>
        <FieldLabel htmlFor="ec-policy">Keep its files as</FieldLabel>
        <NativeSelect
          id="ec-policy"
          className="w-full"
          value={choice}
          onChange={(e) => setChoice(e.target.value)}
        >
          <NativeSelectOption value="replicated">
            {erasure.stubCopies} copies
          </NativeSelectOption>
          {PRESETS.map((p) => (
            <NativeSelectOption key={p} value={p}>
              {p}
            </NativeSelectOption>
          ))}
          <NativeSelectOption value="custom">Other…</NativeSelectOption>
        </NativeSelect>
        {choice === "custom" && (
          <div className="flex items-center gap-2 text-sm">
            <Input
              aria-label="Data shards"
              inputMode="numeric"
              className="w-16"
              value={k}
              onChange={(e) => setK(e.target.value)}
            />
            data +
            <Input
              aria-label="Parity shards"
              inputMode="numeric"
              className="w-16"
              value={m}
              onChange={(e) => setM(e.target.value)}
            />
            parity
          </div>
        )}
        <FieldDescription>
          {!valid
            ? "At least 1 data and 1 parity shard, 64 in all"
            : policy === "replicated"
              ? "Whole copies of every file"
              : tooWide
                ? `Needs ${width} nodes; ${upNodes} are up`
                : `${(width / data).toFixed(2)}× the bytes, on ${width} nodes`}
        </FieldDescription>
      </Field>
      <Button
        type="submit"
        className="sm:mt-6"
        disabled={!valid || set.isPending}
      >
        Change
      </Button>
    </form>
  )
}

function Buckets({ erasure }: { erasure: ErasureReport }) {
  const set = useSetBucketPolicy()
  const [confirm, confirmDialog] = useConfirm()
  const rows = Object.entries(erasure.buckets)
  const conversions = erasure.nodes.flatMap((n) =>
    Object.entries(n.progress.converting).map(([where, c]) => ({
      // The engine names one "{bucket} in space {n}"
      bucket: where.split(" in space ")[0] ?? where,
      ...c,
    }))
  )

  const reset = async (bucket: string) => {
    const ok = await confirm({
      title: `Use the default for ${bucket}?`,
      description: `It goes back to the cluster's default: ${schemeText(erasure.default)}. Its files are converted in the background if that differs.`,
      action: "Use the default",
    })
    if (ok)
      set.mutate(
        { bucket, policy: null },
        {
          onSuccess: () =>
            toast.add({ type: "success", title: `${bucket} uses the default` }),
          onError: (err) => sayRefused(`${bucket} could not be changed`, err),
        }
      )
  }

  if (rows.length === 0)
    return (
      <p className="text-sm text-muted-foreground">
        No bucket has a policy of its own: every one follows the default.
      </p>
    )
  return (
    <>
      {confirmDialog}
      <TableFrame>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Bucket</TableHead>
              <TableHead>Kept as</TableHead>
              <TableHead>Since</TableHead>
              <TableHead>Converting</TableHead>
              <TableHead className="text-right">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map(([bucket, p]) => {
              const mine = conversions.filter(
                (c) => c.bucket === bucket && c.generation === p.generation
              )
              const scanned = mine.reduce((s, c) => s + c.scanned, 0)
              const converted = mine.reduce((s, c) => s + c.converted, 0)
              const done = mine.length === 0 || mine.every((c) => c.done)
              return (
                <TableRow key={bucket}>
                  <TableCell className="font-medium">{bucket}</TableCell>
                  <TableCell>
                    {p.policy === "replicated"
                      ? `${erasure.stubCopies} copies`
                      : p.policy}
                    {p.toleratesDown != null && (
                      <span className="text-muted-foreground">
                        {" "}
                        · survives {plural(p.toleratesDown, "node")} lost
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {whenMs(p.setMs)}
                  </TableCell>
                  <TableCell>
                    {done ? (
                      <Dot good>Done</Dot>
                    ) : (
                      <Dot good={null}>
                        {formatNumber(converted)} of {formatNumber(scanned)} so
                        far
                      </Dot>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={set.isPending}
                      onClick={() => void reset(bucket)}
                    >
                      Use the default
                    </Button>
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </TableFrame>
    </>
  )
}

function Nodes({ erasure }: { erasure: ErasureReport }) {
  if (erasure.nodes.length === 0)
    return <p className="text-sm text-muted-foreground">No node answered.</p>
  return (
    <TableFrame>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Node</TableHead>
            <TableHead>Coded files checked</TableHead>
            <TableHead>Whole</TableHead>
            <TableHead>Missing shards</TableHead>
            <TableHead>Lost</TableHead>
            <TableHead>Last check</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {erasure.nodes.map((n) => {
            const p = n.progress
            return (
              <TableRow key={n.node}>
                <TableCell className="font-medium">node {n.node}</TableCell>
                <TableCell className="tabular-nums">
                  {formatNumber(p.objectsChecked)}
                </TableCell>
                <TableCell className="tabular-nums">
                  {formatNumber(p.objectsHealthy)}
                </TableCell>
                <TableCell
                  className={
                    p.objectsDegraded > 0
                      ? "text-destructive tabular-nums"
                      : "tabular-nums"
                  }
                >
                  {formatNumber(p.objectsDegraded)}
                </TableCell>
                <TableCell
                  className={
                    p.objectsUnrecoverable > 0
                      ? "font-semibold text-destructive tabular-nums"
                      : "tabular-nums"
                  }
                >
                  {formatNumber(p.objectsUnrecoverable)}
                </TableCell>
                <TableCell className="max-w-64 text-sm">
                  {p.running ? "Checking now" : whenMs(p.lastFinishedMs)}
                  {p.lastError && (
                    <div className="text-xs break-words text-destructive">
                      {p.lastError}
                    </div>
                  )}
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </TableFrame>
  )
}

export function Erasure({
  view,
  error,
  onRetry,
  report,
}: {
  view: ErasureView | undefined
  error: unknown
  onRetry: () => void
  report: ClusterReport
}) {
  if (error && !view)
    return (
      <LoadError
        title="Erasure coding could not be read"
        error={error}
        onRetry={onRetry}
      />
    )
  if (!view) return <Skeleton className="h-64 w-full" />
  if (view.mode !== "cluster") return null
  const t = view.totals
  const upNodes = report.members.filter((m) => m.state === "Up").length
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          Erasure coding
          {view.objectsUnrecoverable > 0 ? (
            <Badge variant="destructive">
              {plural(view.objectsUnrecoverable, "file")} lost
            </Badge>
          ) : view.objectsDegraded > 0 ? (
            <Badge variant="outline">
              {plural(view.objectsDegraded, "file")} being repaired
            </Badge>
          ) : (
            <Badge variant="secondary">Every shard in place</Badge>
          )}
        </CardTitle>
        <CardDescription>
          Large files kept as data and parity shards on several nodes instead of
          whole copies: less disk for the same safety.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-6">
        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border md:grid-cols-4">
          <Tile
            label="Default"
            value={
              view.default === "replicated" ? "Copies" : view.default.scheme
            }
            hint={
              view.default === "replicated"
                ? `${view.stubCopies} whole copies`
                : `survives ${plural(view.default.toleratesDown, "node")} lost`
            }
          />
          <Tile
            label="Cold store"
            value={view.cold === "replicated" ? "Copies" : view.cold.scheme}
          />
          <Tile
            label="Missing shards"
            value={formatNumber(view.objectsDegraded)}
            hint="files readable, being repaired"
            warn={view.objectsDegraded > 0}
          />
          <Tile
            label="Lost"
            value={formatNumber(view.objectsUnrecoverable)}
            hint="files with too few shards left"
            warn={view.objectsUnrecoverable > 0}
          />
        </dl>

        <div className="grid gap-6 lg:grid-cols-2">
          <Facts
            rows={[
              ["Files below this stay copies", formatBytes(view.minSize)],
              ["Block", formatBytes(view.block)],
              [
                "A write waits for",
                `the data shards and ${plural(view.writeShardsBeyondK, "more")}`,
              ],
              [
                "Repair may move",
                view.repairBytesPerSec
                  ? `${formatBytes(view.repairBytesPerSec)}/s per node`
                  : "No limit",
              ],
              ["A node down is rebuilt after", seconds(view.rebuildAfterSecs)],
              ["Checked every", seconds(view.sweepEverySecs)],
              [
                "Every shard read back every",
                view.scrubEverySecs
                  ? seconds(view.scrubEverySecs)
                  : "Only when read",
              ],
            ]}
          />
          <Facts
            rows={[
              ["Shards rebuilt", formatNumber(t.shardsRebuilt ?? 0)],
              ["Shards moved", formatNumber(t.shardsMoved ?? 0)],
              ["Damaged blocks found", formatNumber(t.corruptBlocks ?? 0)],
              [
                "Reads that had to decode",
                formatNumber(t.degradedStripes ?? 0),
              ],
              ["Bytes repaired", formatBytes(t.bytesRepaired ?? 0)],
              ["Bytes read back to check", formatBytes(t.bytesScrubbed ?? 0)],
              ["Coded writes refused", formatNumber(t.writesRefused ?? 0)],
            ]}
          />
        </div>

        <div className="grid gap-3">
          <h3 className="text-sm font-semibold">
            Buckets with their own policy
          </h3>
          <Buckets erasure={view} />
          <SetPolicy erasure={view} upNodes={upNodes} />
        </div>

        <div className="grid gap-3">
          <h3 className="text-sm font-semibold">
            Coded files, by the node that looks after them
          </h3>
          <Nodes erasure={view} />
        </div>
      </CardContent>
    </Card>
  )
}
