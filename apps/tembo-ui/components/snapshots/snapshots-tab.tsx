"use client"

// Snapshots of a bucket: the bucket as it was at one moment, kept without copying anything. Take one, look inside one,
// put files back from one, and have them taken on a schedule.

import { useState } from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import {
  ArchiveRestore,
  Camera,
  Eye,
  History,
  Loader2,
  Trash2,
  TriangleAlert,
} from "lucide-react"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@workspace/ui/components/alert"
import { Badge } from "@workspace/ui/components/badge"
import { Button, buttonVariants } from "@workspace/ui/components/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card"
import { Progress } from "@workspace/ui/components/progress"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { toast } from "@workspace/ui/components/toast"
import { Can } from "@/components/common/can"
import { LoadError } from "@/components/common/load-error"
import { useConfirm } from "@/components/common/use-confirm"
import {
  useCancelRestore,
  useDeleteSnapshot,
  useSnapshotRestores,
  useSnapshots,
} from "@/hooks/use-snapshots"
import type { Snapshot, SnapshotRestore } from "@/lib/api/snapshots.api"
import type { Bucket } from "@/lib/api/storage.api"
import { sayFailed } from "@/lib/fail"
import {
  formatBytes,
  formatDateTime,
  formatNumber,
  plural,
  timeAgo,
} from "@/lib/format"
import { SnapshotBrowser, snapshotHref } from "./snapshot-browser"
import {
  RestoreSnapshotDialog,
  TakeSnapshotDialog,
  type RestoreWhat,
} from "./snapshot-dialogs"
import { SnapshotSchedule } from "./snapshot-schedule"
import { snapshotName, whereText } from "./snapshot-text"

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** How close to the limit before it is said. */
const NEAR = 8

export function SnapshotsTab({ bucket }: { bucket: Bucket }) {
  const params = useSearchParams()
  const open = params.get("snapshot")
  if (open)
    return (
      <SnapshotBrowser
        key={`${open}:${params.get("spath") ?? ""}`}
        bucket={bucket}
        snapshotId={open}
        path={params.get("spath") ?? ""}
      />
    )
  return <SnapshotList bucket={bucket} />
}

function SnapshotList({ bucket }: { bucket: Bucket }) {
  const overview = useSnapshots(bucket.id)
  const remove = useDeleteSnapshot(bucket.id)
  const [confirm, confirmDialog] = useConfirm()
  const [taking, setTaking] = useState(false)
  const [restoring, setRestoring] = useState<Snapshot | null>(null)
  const [what, setWhat] = useState<RestoreWhat | null>(null)
  const data = overview.data
  const full = !!data && data.snapshots.length >= data.limit

  const drop = async (s: Snapshot) => {
    const ok = await confirm({
      title: `Delete ${snapshotName(s)}?`,
      description:
        "The files in the bucket stay as they are. Old files only this snapshot keeps are freed, and stop counting toward your storage. This cannot be undone.",
      action: "Delete snapshot",
      destructive: true,
    })
    if (ok)
      remove.mutate(s.id, {
        onSuccess: () =>
          toast.add({ type: "success", title: "Snapshot deleted" }),
        onError: (e) => sayFailed("The snapshot could not be deleted", e),
      })
  }

  if (overview.error && !data)
    return (
      <LoadError
        title="The snapshots could not be loaded"
        error={overview.error}
        onRetry={() => void overview.refetch()}
      />
    )

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted-foreground">
          A snapshot keeps the bucket as it is at one moment, without copying
          anything. Look inside one, download an old file, or put files back.
          Old files that only snapshots keep count toward your storage.
        </p>
        <Can permission="buckets.update">
          <Button onClick={() => setTaking(true)} disabled={!data || full}>
            <Camera aria-hidden="true" /> Take snapshot
          </Button>
        </Can>
      </div>

      {data && data.snapshots.length >= data.limit - NEAR && (
        <Alert variant={full ? "destructive" : "default"}>
          <TriangleAlert aria-hidden="true" />
          <AlertTitle>
            {full
              ? `This bucket has ${data.limit} snapshots, the most it can have`
              : `${plural(data.snapshots.length, "snapshot")} of ${data.limit}`}
          </AlertTitle>
          <AlertDescription>
            {full
              ? "Delete one to take another. The schedule cannot take new ones either."
              : `A bucket can have up to ${data.limit}. Delete the ones you no longer need, or keep fewer on the schedule.`}
          </AlertDescription>
        </Alert>
      )}

      {!data ? (
        <Skeleton className="h-48 w-full" />
      ) : data.snapshots.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed px-6 py-14 text-center">
          <History
            aria-hidden="true"
            className="size-8 text-muted-foreground"
          />
          <p className="font-medium">No snapshots yet</p>
          <p className="max-w-md text-sm text-muted-foreground">
            Take one before a big change, or have them taken on a schedule
            below.
          </p>
        </div>
      ) : (
        <div className="grid gap-3">
          <p className="text-sm text-muted-foreground">
            {plural(data.snapshots.length, "snapshot")} of {data.limit}
            {" · "}
            {data.heldBytes > 0
              ? `${formatBytes(data.heldBytes)} in ${plural(data.heldVersions, "old file")} kept only by snapshots, counted toward your storage`
              : "No old files are kept only by snapshots yet"}
            {data.countedAt && ` (counted ${timeAgo(data.countedAt)})`}
          </p>
          <ul className="grid gap-3">
            {data.snapshots.map((s) => (
              <li
                key={s.id}
                className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl border bg-card px-5 py-4"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate font-medium">{snapshotName(s)}</p>
                    <Badge variant="secondary">
                      {s.scheduled ? "On schedule" : "Taken by hand"}
                    </Badge>
                    {s.prefix && (
                      <Badge variant="outline">
                        Only {whereText(s.prefix)}
                      </Badge>
                    )}
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {formatDateTime(s.createdAt)} ({timeAgo(s.createdAt)})
                    {s.expiresAt
                      ? ` · deleted by itself on ${formatDateTime(s.expiresAt)}`
                      : s.scheduled
                        ? " · deleted by the schedule once newer ones replace it"
                        : " · kept until you delete it"}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Link
                    href={snapshotHref(bucket.id, s.id)}
                    className={buttonVariants({
                      size: "sm",
                      variant: "outline",
                    })}
                  >
                    <Eye aria-hidden="true" /> Files
                  </Link>
                  <Can permission="buckets.update">
                    <Button
                      size="sm"
                      onClick={() => {
                        setRestoring(s)
                        setWhat({ prefix: "" })
                      }}
                    >
                      <ArchiveRestore aria-hidden="true" /> Restore
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`Delete ${snapshotName(s)}`}
                      disabled={remove.isPending}
                      onClick={() => void drop(s)}
                    >
                      <Trash2 aria-hidden="true" />
                    </Button>
                  </Can>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      <Restores bucketId={bucket.id} snapshots={data?.snapshots ?? []} />

      <SnapshotSchedule
        bucket={bucket}
        schedule={data ? data.schedule : undefined}
        limit={data?.limit ?? 64}
        manual={data?.snapshots.filter((s) => !s.scheduled).length ?? 0}
      />

      <TakeSnapshotDialog
        bucket={bucket}
        open={taking}
        onClose={() => setTaking(false)}
      />
      <RestoreSnapshotDialog
        bucket={bucket}
        snapshot={restoring}
        what={what}
        onClose={() => {
          setRestoring(null)
          setWhat(null)
        }}
      />
      {confirmDialog}
    </div>
  )
}

const STATES: Record<SnapshotRestore["state"], string> = {
  running: "Running",
  done: "Done",
  cancelled: "Stopped",
}

function Restores({
  bucketId,
  snapshots,
}: {
  bucketId: string
  snapshots: Snapshot[]
}) {
  const restores = useSnapshotRestores(bucketId)
  const stop = useCancelRestore(bucketId)
  const [confirm, confirmDialog] = useConfirm()
  if (!restores.data?.length) return null

  const halt = async (r: SnapshotRestore) => {
    const ok = await confirm({
      title: "Stop this restore?",
      description:
        "Files already put back stay as they are now. The rest are not restored.",
      action: "Stop restore",
      destructive: true,
    })
    if (ok)
      stop.mutate(r.id, {
        onError: (e) => sayFailed("The restore could not be stopped", e),
      })
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Restores</CardTitle>
        <CardDescription>
          The newest restores from this bucket&apos;s snapshots, or into it.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="grid divide-y">
          {restores.data.map((r) => {
            const from = snapshots.find((s) => s.id === r.snapshotId)
            const share = r.ranges ? (r.rangesDone / r.ranges) * 100 : 0
            return (
              <li key={r.id} className="grid gap-2 py-3">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 font-medium">
                      <span className="truncate">
                        {capital(whereText(r.prefix))} from{" "}
                        {from ? snapshotName(from) : "a deleted snapshot"}
                      </span>
                      <Badge
                        variant={
                          r.state === "running"
                            ? "default"
                            : r.failed
                              ? "destructive"
                              : "secondary"
                        }
                      >
                        {STATES[r.state]}
                      </Badge>
                    </p>
                    <p className="text-sm text-muted-foreground">
                      Into{" "}
                      {r.into.id && r.into.id !== bucketId ? (
                        <Link
                          href={`/buckets/${r.into.id}`}
                          className="font-medium text-foreground hover:underline"
                        >
                          {r.into.name}
                        </Link>
                      ) : r.into.id === bucketId ? (
                        "this bucket"
                      ) : (
                        r.into.name
                      )}
                      {r.from !== r.into.name && r.into.id === bucketId
                        ? ` from ${r.from}`
                        : ""}
                      {" · "}
                      started {timeAgo(r.createdAt)}
                      {r.finishedAt && `, ended ${timeAgo(r.finishedAt)}`}
                      {r.deleteExtra && " · deletes what the snapshot lacks"}
                    </p>
                  </div>
                  {r.state === "running" && (
                    <Can permission="buckets.update">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={stop.isPending}
                        onClick={() => void halt(r)}
                      >
                        Stop
                      </Button>
                    </Can>
                  )}
                </div>
                {r.state === "running" && (
                  <div className="flex items-center gap-3">
                    <Loader2
                      aria-hidden="true"
                      className="size-4 shrink-0 animate-spin text-muted-foreground motion-reduce:animate-none"
                    />
                    <Progress
                      value={share}
                      aria-label="How far the restore has come"
                      className="flex-1"
                    />
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {Math.round(share)}%
                    </span>
                  </div>
                )}
                <p className="text-sm tabular-nums">
                  {plural(r.restored, "file")} put back ({formatBytes(r.bytes)})
                  {r.unchanged > 0 &&
                    ` · ${formatNumber(r.unchanged)} already as they were`}
                  {r.deleted > 0 && ` · ${formatNumber(r.deleted)} deleted`}
                  {r.failed > 0 && (
                    <span className="text-destructive">
                      {` · ${formatNumber(r.failed)} could not be restored`}
                    </span>
                  )}
                </p>
                {r.errors.length > 0 && (
                  <ul className="grid gap-0.5 text-xs break-all text-muted-foreground">
                    {r.errors.map((e) => (
                      <li key={e}>{e}</li>
                    ))}
                  </ul>
                )}
              </li>
            )
          })}
        </ul>
      </CardContent>
      {confirmDialog}
    </Card>
  )
}
