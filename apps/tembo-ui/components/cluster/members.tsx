"use client"

// Every member of the cluster: where it is, what it holds, how it is doing, and draining, bringing back or removing it.

import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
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
import { useConfirm } from "@/components/common/use-confirm"
import { useSetMemberState } from "@/hooks/use-cluster"
import type {
  ClusterMember,
  ClusterReport,
  MemberState,
} from "@/lib/api/cluster.api"
import { formatBytes, formatNumber, plural } from "@/lib/format"
import { Dot, sayRefused, ShareBar, whenMs } from "./parts"

const STATE_TEXT: Record<MemberState, string> = {
  Up: "Up",
  Draining: "Draining",
  Left: "Removed",
}

export function Members({ report }: { report: ClusterReport }) {
  const change = useSetMemberState()
  const [confirm, confirmDialog] = useConfirm()
  // Copies of all shards: each of the `vshards` has `copies` owners
  const allCopies =
    report.members.reduce((sum, m) => sum + m.vshards, 0) ||
    report.placement.vshards * report.copies
  // Hints wait on the other nodes, for the one that was away
  const hintsFor = (id: number) =>
    report.members.reduce(
      (sum, m) => sum + (m.status?.hints[String(id)] ?? 0),
      0
    )

  const ask = async (m: ClusterMember, state: MemberState) => {
    const name = `node ${m.id}`
    const words =
      state === "Draining"
        ? {
            title: `Drain ${name}?`,
            description: `Its copies move to the other nodes in the background. When every node has caught up, ${name} leaves the cluster for good and holds nothing. Files stay readable all the time. You can bring it back up while it drains.`,
            action: "Drain node",
            destructive: true,
          }
        : state === "Left"
          ? {
              title: `Remove ${name}?`,
              description: `It leaves the cluster now and for good: its number is never used again, and a machine that comes back with it is refused. The other nodes make new copies of what it held from their own. If ${name} still runs and holds data, drain it instead, so nothing is down to fewer copies meanwhile.`,
              action: "Remove node",
              destructive: true,
            }
          : {
              title: `Bring ${name} back up?`,
              description: `It stops draining and takes its share of the data again. What already moved away moves back.`,
              action: "Bring back up",
            }
    if (!(await confirm(words))) return
    change.mutate(
      { id: m.id, state },
      {
        onSuccess: () =>
          toast.add({
            type: "success",
            title:
              state === "Draining"
                ? `${name} is draining`
                : state === "Left"
                  ? `${name} removed`
                  : `${name} is up`,
          }),
        onError: (e) => sayRefused(`${name} could not be changed`, e),
      }
    )
  }

  return (
    <>
      {confirmDialog}
      <TableFrame>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Node</TableHead>
              <TableHead>Where</TableHead>
              <TableHead>State</TableHead>
              <TableHead>Share of data</TableHead>
              <TableHead>Holds</TableHead>
              <TableHead>Raft</TableHead>
              <TableHead>Repair</TableHead>
              <TableHead className="text-right">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {report.members.map((m) => {
              const s = m.status
              const share = allCopies > 0 ? m.vshards / allCopies : 0
              const hints = hintsFor(m.id)
              const busy = change.isPending && change.variables?.id === m.id
              return (
                <TableRow
                  key={m.id}
                  className={m.state === "Left" ? "opacity-60" : undefined}
                >
                  <TableCell className="align-top">
                    <div className="flex items-center gap-2 font-medium">
                      node {m.id}
                      {m.id === report.node && (
                        <Badge variant="outline">This one</Badge>
                      )}
                    </div>
                    <div className="font-mono text-xs text-muted-foreground">
                      {m.addr}
                    </div>
                  </TableCell>
                  <TableCell className="align-top text-sm">
                    <div>
                      {m.zone ?? "No zone"} · {m.rack ?? "no rack"}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      weight {formatNumber(m.weight)}
                    </div>
                  </TableCell>
                  <TableCell className="align-top">
                    <div className="grid gap-1 text-sm">
                      <Badge
                        variant={
                          m.state === "Up"
                            ? "secondary"
                            : m.state === "Draining"
                              ? "outline"
                              : "ghost"
                        }
                      >
                        {STATE_TEXT[m.state]}
                      </Badge>
                      {m.state !== "Left" && (
                        <>
                          <Dot good={m.alive}>
                            {m.alive ? "Answering" : "Not answering"}
                          </Dot>
                          <Dot good={m.synced ? true : null}>
                            {m.synced ? "Caught up" : "Catching up"}
                          </Dot>
                        </>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="align-top">
                    {m.state === "Left" ? (
                      <span className="text-sm text-muted-foreground">—</span>
                    ) : (
                      <div className="grid gap-1.5">
                        <div className="flex items-center gap-2">
                          <ShareBar
                            share={share}
                            label={`Share of data on node ${m.id}`}
                          />
                          <span className="text-sm font-medium tabular-nums">
                            {(share * 100).toFixed(1)}%
                          </span>
                        </div>
                        <span className="text-xs text-muted-foreground">
                          {formatNumber(m.vshards)} of{" "}
                          {formatNumber(report.placement.vshards)} shards
                        </span>
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="align-top text-sm">
                    {s ? (
                      <>
                        <div>{plural(s.objects, "file")}</div>
                        <div className="text-xs text-muted-foreground">
                          {formatBytes(s.bytes)} · {formatNumber(s.writes)}{" "}
                          writes
                          {s.writesRefused > 0 &&
                            `, ${formatNumber(s.writesRefused)} refused`}
                        </div>
                      </>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell className="align-top text-sm">
                    {s ? (
                      <>
                        <div className="capitalize">
                          {s.raftRole.toLowerCase()}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          term {formatNumber(s.raftTerm)} · layout{" "}
                          {formatNumber(s.layoutEpoch)}
                          {s.layoutEpoch < report.placement.epoch &&
                            " (behind)"}
                        </div>
                      </>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell className="max-w-64 align-top text-sm">
                    {s ? (
                      <>
                        <div>
                          {s.repair.running
                            ? "Checking now"
                            : `Last check ${whenMs(s.repair.lastFinishedMs)}`}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {formatNumber(s.repair.keysChecked)} checked ·{" "}
                          {formatNumber(s.repair.keysPushed)} sent ·{" "}
                          {formatNumber(s.repair.backlog)} left
                          {hints > 0 &&
                            ` · ${plural(hints, "change")} waiting for it`}
                        </div>
                        {s.repair.lastError && (
                          <div className="mt-1 text-xs break-words text-destructive">
                            {s.repair.lastError}
                          </div>
                        )}
                      </>
                    ) : m.state === "Left" ? (
                      <span className="text-muted-foreground">—</span>
                    ) : (
                      <span className="text-muted-foreground">
                        Does not answer
                        {hints > 0 &&
                          `; ${plural(hints, "change")} waiting for it`}
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="text-right align-top">
                    <div className="flex justify-end gap-2">
                      {m.state === "Up" && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() => void ask(m, "Draining")}
                        >
                          Drain
                        </Button>
                      )}
                      {m.state === "Draining" && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() => void ask(m, "Up")}
                        >
                          Bring back up
                        </Button>
                      )}
                      {m.state !== "Left" && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-destructive"
                          disabled={busy}
                          onClick={() => void ask(m, "Left")}
                        >
                          Remove
                        </Button>
                      )}
                    </div>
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
