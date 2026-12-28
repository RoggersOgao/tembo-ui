"use client"

// The engine's cluster: its members and their share of the data, where a file is, adding a node, repair, and erasure
// coding. Asked again every 3 seconds while data moves, every 15 otherwise. Only for the people who run the server.

import { Network, RefreshCw, Wrench } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { toast } from "@workspace/ui/components/toast"
import { cn } from "@workspace/ui/lib/utils"
import { LoadError } from "@/components/common/load-error"
import { PageHeader } from "@/components/layout/page-header"
import { useIsAdmin, useMe } from "@/hooks/use-account"
import { useCluster, useErasure, useRepairCluster } from "@/hooks/use-cluster"
import type { ClusterReport } from "@/lib/api/cluster.api"
import { formatNumber, plural } from "@/lib/format"
import { AddNode } from "./add-node"
import { Erasure } from "./erasure"
import { Members } from "./members"
import { sayRefused, Tile } from "./parts"
import { WhereIsFile } from "./where-is-file"

const EXAMPLE = `# On each machine, with its own id and address, and the same seeds and secret
TEMBO_DATA_DIR=/var/lib/tembo \\
TEMBO_CLUSTER_NODE_ID=1 TEMBO_CLUSTER_ADDR=10.0.0.1:7100 \\
TEMBO_CLUSTER_SEEDS=1=10.0.0.1:7100,2=10.0.0.2:7100,3=10.0.0.3:7100 \\
TEMBO_CLUSTER_SECRET=the-same-64-hex-characters-on-every-node \\
TEMBO_CLUSTER_TLS_CA=ca.pem TEMBO_CLUSTER_TLS_CERT=node-1.pem TEMBO_CLUSTER_TLS_KEY=node-1.key \\
tembo-s3-server`

/** The engine runs on its own: no error, just how to make it a cluster. */
function Alone() {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Network aria-hidden="true" className="size-4" /> This server runs
          alone
        </CardTitle>
        <CardDescription>
          One engine, one disk: each file is kept once. A cluster keeps every
          file on several machines, so one can fail without losing anything.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 text-sm">
        <ol className="grid list-decimal gap-2 pl-5">
          <li>
            Pick a number and an address for each machine (three or more), and
            make one secret for them all with{" "}
            <code className="font-mono text-xs">openssl rand -hex 32</code>.
          </li>
          <li>
            Start the engine on each with{" "}
            <code className="font-mono text-xs">TEMBO_CLUSTER_NODE_ID</code>,{" "}
            <code className="font-mono text-xs">TEMBO_CLUSTER_ADDR</code>, the
            same <code className="font-mono text-xs">TEMBO_CLUSTER_SEEDS</code>{" "}
            and <code className="font-mono text-xs">TEMBO_CLUSTER_SECRET</code>,
            and TLS files for the traffic between them (or{" "}
            <code className="font-mono text-xs">TEMBO_CLUSTER_INSECURE=1</code>{" "}
            on a closed network).
          </li>
          <li>
            Put a load balancer in front: any node answers any request. This
            page then shows the members and their share of the data.
          </li>
        </ol>
        <pre className="overflow-x-auto rounded-lg border bg-muted/40 p-3 font-mono text-xs leading-relaxed">
          {EXAMPLE}
        </pre>
      </CardContent>
    </Card>
  )
}

function Summary({ report }: { report: ClusterReport }) {
  const active = report.members.filter((m) => m.state !== "Left")
  const down = active.filter((m) => !m.alive).length
  const draining = active.filter((m) => m.state === "Draining").length
  const behind = active.filter((m) => !m.synced).length
  const { hintsWaiting, sweepBacklog, membersNotAnswering } = report.repair
  const moving = report.placement.moving
  return (
    <>
      <div
        role="status"
        className={cn(
          "flex flex-wrap items-start gap-x-6 gap-y-2 rounded-xl border px-5 py-4",
          down > 0 || membersNotAnswering > 0
            ? "border-destructive/40 bg-destructive/5"
            : "bg-card"
        )}
      >
        <div>
          <p className="font-semibold">
            {down > 0
              ? `${plural(down, "node")} not answering`
              : moving
                ? "Data is moving"
                : "Every node is up and caught up"}
          </p>
          <p className="text-sm text-muted-foreground">
            Cluster {report.clusterId} · {plural(active.length, "node")} · this
            is node {report.node} · Raft leader{" "}
            {report.raftLeader != null
              ? `node ${report.raftLeader}`
              : "none yet"}
          </p>
        </div>
        {moving && (
          <p className="text-sm sm:ml-auto sm:text-right">
            {behind > 0
              ? `${plural(behind, "node")} still sending or receiving copies`
              : "Finishing up"}
            {draining > 0 && `; ${plural(draining, "node")} draining`}
            <span className="block text-xs text-muted-foreground">
              Files stay readable; reads also ask the nodes that held them
              before
            </span>
          </p>
        )}
      </div>

      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border md:grid-cols-3 xl:grid-cols-6">
        <Tile
          label="Copies of each file"
          value={formatNumber(report.copies)}
          hint={`writes wait for ${report.writeQuorum}, reads ask ${report.readQuorum}`}
        />
        <Tile
          label="Raft leader"
          value={report.raftLeader != null ? `node ${report.raftLeader}` : "—"}
          hint="keeps buckets and the layout"
          warn={report.raftLeader == null}
        />
        <Tile
          label="Layout"
          value={`#${formatNumber(report.placement.epoch)}`}
          hint={
            moving
              ? `moving, ${plural(report.placement.previousLayouts, "earlier layout")} kept`
              : "settled"
          }
        />
        <Tile
          label="Changes waiting"
          value={formatNumber(hintsWaiting)}
          hint="for nodes that were away"
          warn={hintsWaiting > 0 && down > 0}
        />
        <Tile
          label="Left to check"
          value={formatNumber(sweepBacklog)}
          hint="files repair could not finish"
        />
        <Tile
          label="Not answering"
          value={formatNumber(membersNotAnswering)}
          hint={
            membersNotAnswering
              ? "members gave no status"
              : "every member answers"
          }
          warn={membersNotAnswering > 0}
        />
      </dl>
    </>
  )
}

export function ClusterPage() {
  const me = useMe()
  const admin = useIsAdmin()
  const { data, error, refetch, isFetching } = useCluster()
  const inCluster = data?.mode === "cluster"
  const erasure = useErasure(admin && inCluster)
  const repair = useRepairCluster()

  if (me.data && !admin)
    return (
      <>
        <PageHeader title="Cluster" />
        <p className="text-sm text-muted-foreground">
          Shown to the people who run this server.
        </p>
      </>
    )
  if (error && !data)
    return (
      <LoadError
        title="The cluster could not be read"
        error={error}
        onRetry={() => void refetch()}
      />
    )

  return (
    <>
      <PageHeader
        title="Cluster"
        description="The machines that keep the files together, and what each holds."
      >
        {inCluster && (
          <Button
            variant="outline"
            disabled={repair.isPending}
            onClick={() =>
              repair.mutate(undefined, {
                onSuccess: () =>
                  toast.add({
                    type: "success",
                    title: "Repair started",
                    description:
                      "Every node checks its copies against the others now.",
                  }),
                onError: (e) => sayRefused("Repair could not be started", e),
              })
            }
          >
            <Wrench aria-hidden="true" /> Repair now
          </Button>
        )}
        <Button
          variant="outline"
          onClick={() => {
            void refetch()
            if (inCluster) void erasure.refetch()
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

      {!data ? (
        <Skeleton className="h-64 w-full" />
      ) : data.mode === "alone" ? (
        <Alone />
      ) : (
        <>
          <Summary report={data} />
          {/* min-w-0: a wide table scrolls in its frame instead of widening the page */}
          <section className="grid min-w-0 gap-3">
            <h2 className="text-lg font-semibold">Members</h2>
            <Members report={data} />
          </section>
          <div className="grid items-start gap-6 xl:grid-cols-2 [&>*]:min-w-0">
            <WhereIsFile report={data} />
            <AddNode report={data} erasure={erasure.data} />
          </div>
          <Erasure
            view={erasure.data}
            error={erasure.error}
            onRetry={() => void erasure.refetch()}
            report={data}
          />
        </>
      )}
    </>
  )
}
