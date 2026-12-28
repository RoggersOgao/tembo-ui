"use client"

// "Where is this file?": a bucket and a key in, the nodes that hold it out, with its shards when it is erasure coded.

import { useState, type FormEvent, type ReactNode } from "react"
import { Search } from "lucide-react"
import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card"
import { Field, FieldLabel } from "@workspace/ui/components/field"
import { Input } from "@workspace/ui/components/input"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { cn } from "@workspace/ui/lib/utils"
import { useBuckets } from "@/hooks/use-buckets"
import { useLocateFile } from "@/hooks/use-cluster"
import type { ClusterReport, FileLocation } from "@/lib/api/cluster.api"
import { formatBytes, formatNumber } from "@/lib/format"
import { Facts } from "./parts"

function Nodes({
  ids,
  report,
  coordinator,
}: {
  ids: number[]
  report: ClusterReport
  coordinator?: number | null
}) {
  if (ids.length === 0)
    return <span className="text-muted-foreground">None</span>
  return (
    <span className="flex flex-wrap gap-1.5">
      {ids.map((id) => {
        const m = report.members.find((x) => x.id === id)
        return (
          <Badge
            key={id}
            variant={m?.alive ? "secondary" : "destructive"}
            title={
              m ? `${m.addr}${m.alive ? "" : ", not answering"}` : undefined
            }
          >
            node {id}
            {id === coordinator && " · coordinates"}
            {m && !m.alive && " · down"}
          </Badge>
        )
      })}
    </span>
  )
}

function Answer({
  found,
  report,
}: {
  found: FileLocation
  report: ClusterReport
}) {
  const p = found.placement
  const k = found.keeping
  const coded = k && "primary" in k ? k : null
  return (
    <div className="grid gap-4">
      {found.problem ? (
        <p className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm">
          Whether the file is there could not be found out:{" "}
          {found.problem.replace(/\.$/, "")}. It belongs on the nodes below.
        </p>
      ) : (
        !found.found && (
          <p className="rounded-lg border bg-muted/40 p-3 text-sm">
            There is no file {found.bucket}/{found.key}. A file of that name
            would be kept on the nodes below.
          </p>
        )
      )}
      <Facts
        rows={[
          [
            coded ? "Its record" : "Copies on",
            <Nodes
              key="o"
              ids={p.owners}
              report={report}
              coordinator={p.coordinator}
            />,
          ],
          ...(p.earlierOwners.length > 0
            ? ([
                [
                  "Still also on",
                  <span key="e" className="grid gap-1">
                    <Nodes ids={p.earlierOwners} report={report} />
                    <span className="text-xs font-normal text-muted-foreground">
                      Data is moving; these held it before, and are asked too
                    </span>
                  </span>,
                ],
              ] as [string, ReactNode][])
            : []),
          [
            "Shard",
            `${formatNumber(p.vshard)} of ${formatNumber(report.placement.vshards)}`,
          ],
          ...(found.found
            ? ([
                [
                  "Kept as",
                  coded
                    ? `${coded.scheme}, erasure coded${found.cold ? ", in the cold store" : ""}`
                    : `${report.copies} copies${found.cold ? ", in the cold store" : ""}`,
                ],
              ] as [string, ReactNode][])
            : []),
        ]}
      />
      {coded && <Shards coded={coded} report={report} />}
    </div>
  )
}

function Shards({
  coded,
  report,
}: {
  coded: Extract<NonNullable<FileLocation["keeping"]>, { primary: number[] }>
  report: ClusterReport
}) {
  const width = coded.primary.length
  const missing = Array.from({ length: width }, (_, i) => i).filter(
    (i) => !(coded.holders[String(i)]?.length > 0)
  )
  return (
    <div className="grid gap-3">
      <p className="text-sm">
        {formatBytes(coded.size)} in {width} shards
        {missing.length === 0 ? (
          <span className="text-muted-foreground">, every one found</span>
        ) : (
          <span className="text-destructive">
            , {missing.length} not found where they belong
          </span>
        )}
      </p>
      <ul className="grid gap-1.5 text-sm sm:grid-cols-2">
        {Array.from({ length: width }, (_, i) => {
          const holders = coded.holders[String(i)] ?? []
          return (
            <li
              key={i}
              className={cn(
                "flex items-center justify-between gap-3 rounded-md border px-3 py-1.5",
                holders.length === 0 && "border-destructive/40 bg-destructive/5"
              )}
            >
              <span className="text-muted-foreground">Shard {i + 1}</span>
              {holders.length > 0 ? (
                <Nodes ids={holders} report={report} />
              ) : (
                <span className="text-destructive">
                  Missing (belongs on node {coded.primary[i]})
                </span>
              )}
            </li>
          )
        })}
      </ul>
      {coded.spares.length > 0 && (
        <p className="text-xs text-muted-foreground">
          Stand-ins when a node is down:{" "}
          {coded.spares.map((n) => `node ${n}`).join(", ")}
        </p>
      )}
    </div>
  )
}

export function WhereIsFile({ report }: { report: ClusterReport }) {
  const buckets = useBuckets()
  const [bucket, setBucket] = useState("")
  const [key, setKey] = useState("")
  const [ask, setAsk] = useState<{ bucket: string; key: string } | null>(null)
  const located = useLocateFile(ask)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const b = bucket.trim()
    const k = key.replace(/^\/+/, "")
    if (b && k) setAsk({ bucket: b, key: k })
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Where is this file?</CardTitle>
        <CardDescription>
          The nodes that hold a file, and its shards when it is erasure coded
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <form
          onSubmit={submit}
          className="grid gap-3 sm:grid-cols-[1fr_2fr_auto] sm:items-end"
        >
          <Field>
            <FieldLabel htmlFor="locate-bucket">Bucket</FieldLabel>
            <Input
              id="locate-bucket"
              list="locate-buckets"
              value={bucket}
              onChange={(e) => setBucket(e.target.value)}
              placeholder="photos"
              autoComplete="off"
              required
            />
            <datalist id="locate-buckets">
              {buckets.data?.map((b) => (
                <option key={b.id} value={b.name} />
              ))}
            </datalist>
          </Field>
          <Field>
            <FieldLabel htmlFor="locate-key">File</FieldLabel>
            <Input
              id="locate-key"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder="2026/holiday/beach.jpg"
              autoComplete="off"
              required
            />
          </Field>
          <Button type="submit" variant="outline" disabled={located.isFetching}>
            <Search aria-hidden="true" /> Find
          </Button>
        </form>
        {located.isFetching && !located.data ? (
          <Skeleton className="h-20 w-full" />
        ) : located.error ? (
          <p className="text-sm text-destructive">
            {located.error instanceof Error
              ? located.error.message
              : "It could not be found out."}
          </p>
        ) : located.data ? (
          <Answer found={located.data} report={report} />
        ) : null}
      </CardContent>
    </Card>
  )
}
