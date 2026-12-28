"use client"

// "Add a node": the engine cannot start a machine, so this writes what to start the next one with. A node started with
// the cluster's settings and the others as seeds finds them by gossip; the Raft leader adds it to the layout, and the
// sweeps move its share to it (crates/tembo-s3-api/src/cluster/config.rs and node.rs).

import { useState } from "react"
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
import { Switch } from "@workspace/ui/components/switch"
import { CopyButton } from "@/components/common/copy-button"
import type { ClusterReport, ErasureView } from "@/lib/api/cluster.api"

const ADDR = /^(\d{1,3}(\.\d{1,3}){3}|\[[0-9a-fA-F:]+\]):\d{1,5}$/
/** Text that needs no quoting in a shell. */
const PLAIN = /^[A-Za-z0-9._:/=,+-]*$/

const quote = (v: string) =>
  PLAIN.test(v) ? v : `'${v.replace(/'/g, `'\\''`)}'`

/** An address for the example: on one machine, the port after the others'; on a network, theirs. */
function exampleAddr(report: ClusterReport, local: boolean): string {
  const ports = report.members
    .map((m) => Number(m.addr.split(":").at(-1)))
    .filter((p) => Number.isInteger(p) && p > 0)
  if (local) return `127.0.0.1:${ports.length ? Math.max(...ports) + 1 : 7100}`
  return `10.0.0.10:${ports[0] ?? 7100}`
}

export function AddNode({
  report,
  erasure,
}: {
  report: ClusterReport
  erasure: ErasureView | undefined
}) {
  const nextId = Math.max(0, ...report.members.map((m) => m.id)) + 1
  const active = report.members.filter((m) => m.state !== "Left")
  const local =
    active.length > 0 && active.every((m) => m.addr.startsWith("127."))
  const [addr, setAddr] = useState("")
  const [zone, setZone] = useState("")
  const [rack, setRack] = useState("")
  const [weight, setWeight] = useState("100")
  const [dataDir, setDataDir] = useState("/var/lib/tembo")
  const [tls, setTls] = useState(true)
  const [format, setFormat] = useState<"shell" | "env">("shell")

  const example = exampleAddr(report, local)
  const address = addr.trim() || example
  const addrOk = ADDR.test(address)
  const weightOk = /^\d{1,6}$/.test(weight.trim()) && Number(weight) > 0

  const vars = (() => {
    const seeds = active
      .slice()
      .sort((a, b) => a.id - b.id)
      .map((m) => `${m.id}=${m.addr}`)
      .join(",")
    const out: [string, string][] = [
      ["TEMBO_DATA_DIR", dataDir.trim() || "/var/lib/tembo"],
      ["TEMBO_CLUSTER_NODE_ID", String(nextId)],
      ["TEMBO_CLUSTER_ADDR", address],
      ["TEMBO_CLUSTER_SEEDS", seeds],
      ["TEMBO_CLUSTER_SECRET", "PASTE_THE_SECRET_OF_THE_OTHER_NODES"],
    ]
    if (tls)
      out.push(
        ["TEMBO_CLUSTER_TLS_CA", "ca.pem"],
        ["TEMBO_CLUSTER_TLS_CERT", `node-${nextId}.pem`],
        ["TEMBO_CLUSTER_TLS_KEY", `node-${nextId}.key`]
      )
    else out.push(["TEMBO_CLUSTER_INSECURE", "1"])
    if (report.clusterId !== "tembo")
      out.push(["TEMBO_CLUSTER_ID", report.clusterId])
    out.push(
      ["TEMBO_CLUSTER_COPIES", String(report.copies)],
      ["TEMBO_CLUSTER_WRITE_QUORUM", String(report.writeQuorum)]
    )
    if (erasure?.mode === "cluster") {
      if (erasure.default !== "replicated")
        out.push(["TEMBO_CLUSTER_EC", erasure.default.scheme])
      const cold =
        erasure.cold === "replicated" ? "replicated" : erasure.cold.scheme
      const main =
        erasure.default === "replicated" ? "replicated" : erasure.default.scheme
      if (cold !== main) out.push(["TEMBO_CLUSTER_EC_COLD", cold])
    }
    if (zone.trim()) out.push(["TEMBO_CLUSTER_ZONE", zone.trim()])
    if (rack.trim()) out.push(["TEMBO_CLUSTER_RACK", rack.trim()])
    if (weight.trim() && weight.trim() !== "100")
      out.push(["TEMBO_CLUSTER_WEIGHT", weight.trim()])
    if (local) out.push(["TEMBO_CLUSTER_GOSSIP", "local"])
    return out
  })()

  const text =
    format === "shell"
      ? `${vars.map(([k, v]) => `${k}=${quote(v)}`).join(" \\\n")} \\\ntembo-s3-server`
      : vars.map(([k, v]) => `${k}=${v}`).join("\n")

  return (
    <Card>
      <CardHeader>
        <CardTitle>Add a node</CardTitle>
        <CardDescription>
          Start the engine on another machine with these settings. It finds the
          others, joins as node {nextId}, and takes its share of the data.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="node-addr">Its address</FieldLabel>
            <Input
              id="node-addr"
              value={addr}
              onChange={(e) => setAddr(e.target.value)}
              placeholder={example}
              autoComplete="off"
              aria-invalid={!addrOk || undefined}
            />
            <FieldDescription>
              {addrOk
                ? "ip:port the other nodes reach it at, for the cluster port"
                : "Write it as ip:port, such as 10.0.0.10:7100"}
            </FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="node-dir">Data folder</FieldLabel>
            <Input
              id="node-dir"
              value={dataDir}
              onChange={(e) => setDataDir(e.target.value)}
              autoComplete="off"
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="node-zone">Zone</FieldLabel>
            <Input
              id="node-zone"
              value={zone}
              onChange={(e) => setZone(e.target.value)}
              placeholder="Optional, such as eu-west-1a"
              autoComplete="off"
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="node-rack">Rack</FieldLabel>
            <Input
              id="node-rack"
              value={rack}
              onChange={(e) => setRack(e.target.value)}
              placeholder="Optional"
              autoComplete="off"
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="node-weight">Weight</FieldLabel>
            <Input
              id="node-weight"
              inputMode="numeric"
              value={weight}
              onChange={(e) => setWeight(e.target.value)}
              aria-invalid={!weightOk || undefined}
            />
            <FieldDescription>
              {weightOk
                ? "Its share of the data goes with its weight; the others have 100 unless set"
                : "A whole number above 0"}
            </FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="node-tls">Between nodes</FieldLabel>
            <div className="flex h-8 items-center gap-2 text-sm">
              <Switch id="node-tls" checked={tls} onCheckedChange={setTls} />
              {tls ? "Mutual TLS" : "Plain TCP (a closed network only)"}
            </div>
          </Field>
        </div>

        <div className="grid gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <NativeSelect
              size="sm"
              aria-label="Write it as"
              value={format}
              onChange={(e) => setFormat(e.target.value as "shell" | "env")}
            >
              <NativeSelectOption value="shell">A command</NativeSelectOption>
              <NativeSelectOption value="env">
                An environment file
              </NativeSelectOption>
            </NativeSelect>
            <CopyButton text={text} size="sm" />
          </div>
          <pre className="rounded-lg border bg-muted/40 p-3 font-mono text-xs leading-relaxed break-all whitespace-pre-wrap">
            {text}
          </pre>
        </div>

        <ul className="grid list-disc gap-1.5 pl-5 text-sm text-muted-foreground">
          <li>
            Put in the secret the other nodes have (64 hex characters)
            {tls
              ? `, and a certificate for node-${nextId} from the cluster's CA.`
              : "."}{" "}
            Give it the same other settings they run with, such as the access
            keys and the control token.
          </li>
          <li>
            When it starts, it joins the layout and the others send it its
            share. This page shows the data moving until every node has caught
            up; files stay readable all the time.
          </li>
          {local && (
            <li>
              The nodes run on one machine: give this one a data folder and a
              TEMBO_S3_PORT of its own.
            </li>
          )}
          <li>
            Node numbers are never used twice: a removed node comes back only
            with a new number.
          </li>
        </ul>
      </CardContent>
    </Card>
  )
}
