"use client"

// Backups: copies of every file of a bucket at one time, kept by this server. Make one now, on a schedule, look inside
// one, and put files back from it: only the ones a bucket has lost, or every one.

import { useState } from "react"
import Link from "next/link"
import {
  ArchiveRestore,
  DatabaseBackup,
  Eye,
  Loader2,
  Plus,
  Trash2,
} from "lucide-react"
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog"
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@workspace/ui/components/field"
import { Input } from "@workspace/ui/components/input"
import {
  NativeSelect,
  NativeSelectOption,
} from "@workspace/ui/components/native-select"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { toast } from "@workspace/ui/components/toast"
import { cn } from "@workspace/ui/lib/utils"
import { LoadError } from "@/components/common/load-error"
import { useConfirm } from "@/components/common/use-confirm"
import { PageHeader } from "@/components/layout/page-header"
import {
  useBackupFiles,
  useBackupSchedule,
  useBackups,
  useCreateBackup,
  useDeleteBackup,
  useRestoreBackup,
  useSetBackupSchedule,
} from "@/hooks/use-backups"
import { useBuckets } from "@/hooks/use-buckets"
import type { Backup, Bucket } from "@/lib/api/storage.api"
import { sayFailed } from "@/lib/fail"
import { formatBytes, formatDateTime, plural, timeAgo } from "@/lib/format"
import { Can } from "@/components/common/can"
import { useCan } from "@/hooks/use-account"

const KINDS: Record<Backup["kind"], string> = {
  manual: "Made by hand",
  scheduled: "On schedule",
  imported: "Brought in",
}

export function BackupsPage() {
  const backups = useBackups()
  const buckets = useBuckets()
  const [making, setMaking] = useState(false)
  const [restoring, setRestoring] = useState<Backup | null>(null)
  const [viewing, setViewing] = useState<Backup | null>(null)
  const remove = useDeleteBackup()
  const [confirm, confirmDialog] = useConfirm()

  const drop = async (b: Backup) => {
    const ok = await confirm({
      title: `Delete “${b.label}”?`,
      description: `Its copy of ${plural(b.files, "file")} from ${b.bucketName} goes for good. The bucket itself is not touched.`,
      action: "Delete backup",
      destructive: true,
    })
    if (ok)
      remove.mutate(b.id, {
        onSuccess: () =>
          toast.add({ type: "success", title: "Backup deleted" }),
        onError: (e) => sayFailed("The backup could not be deleted", e),
      })
  }

  return (
    <>
      <PageHeader
        title="Backups"
        description="Copies of every file in a bucket at one time. Put back what a bucket has lost, or all of it."
      >
        <Can permission="backups.create">
          <Button
            onClick={() => setMaking(true)}
            disabled={!buckets.data?.length}
          >
            <Plus aria-hidden="true" /> Back up a bucket
          </Button>
        </Can>
      </PageHeader>

      {backups.error ? (
        <LoadError
          title="The backups could not be loaded"
          error={backups.error}
          onRetry={() => void backups.refetch()}
        />
      ) : !backups.data ? (
        <Skeleton className="h-48 w-full" />
      ) : backups.data.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed px-6 py-14 text-center">
          <DatabaseBackup
            aria-hidden="true"
            className="size-8 text-muted-foreground"
          />
          <p className="font-medium">No backups yet</p>
          <p className="max-w-md text-sm text-muted-foreground">
            Back up a bucket now, or have it backed up on a schedule below.
          </p>
        </div>
      ) : (
        <ul className="grid gap-3">
          {backups.data.map((b) => (
            <li
              key={b.id}
              className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl border bg-card px-5 py-4"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="truncate font-medium">{b.label}</p>
                  <Badge variant="secondary">{KINDS[b.kind]}</Badge>
                  {b.status === "failed" && (
                    <Badge variant="destructive">Failed</Badge>
                  )}
                  {b.status === "done" && b.skipped.length > 0 && (
                    <Badge variant="outline">
                      {plural(b.skipped.length, "file")} left out
                    </Badge>
                  )}
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                  <Link
                    href={`/buckets/${b.bucketId}`}
                    className="font-medium text-foreground hover:underline"
                  >
                    {b.bucketName}
                  </Link>{" "}
                  · {formatDateTime(b.createdAt)} ({timeAgo(b.createdAt)})
                </p>
              </div>
              <p className="text-sm tabular-nums">
                {b.status === "running" ? (
                  <span className="inline-flex items-center gap-2 text-muted-foreground">
                    <Loader2
                      aria-hidden="true"
                      className="size-4 animate-spin motion-reduce:animate-none"
                    />{" "}
                    Copying… {plural(b.files, "file")} · {formatBytes(b.bytes)}
                  </span>
                ) : (
                  <>
                    {plural(b.files, "file")} · {formatBytes(b.bytes)}
                  </>
                )}
              </p>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setViewing(b)}
                  disabled={b.status === "running"}
                >
                  <Eye aria-hidden="true" /> Files
                </Button>
                <Can permission="backups.restore">
                  <Button
                    size="sm"
                    onClick={() => setRestoring(b)}
                    disabled={b.status !== "done" || b.files === 0}
                  >
                    <ArchiveRestore aria-hidden="true" /> Restore
                  </Button>
                </Can>
                <Can permission="backups.delete">
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Delete ${b.label}`}
                    onClick={() => void drop(b)}
                    disabled={b.status === "running"}
                  >
                    <Trash2 aria-hidden="true" />
                  </Button>
                </Can>
              </div>
            </li>
          ))}
        </ul>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Backups on a schedule</CardTitle>
          <CardDescription>
            Each bucket can be backed up by itself every few hours, keeping the
            newest few. Backups made by hand are never removed by this.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {!buckets.data ? (
            <Skeleton className="h-24 w-full" />
          ) : buckets.data.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Make a bucket first.
            </p>
          ) : (
            <ul className="grid divide-y">
              {buckets.data.map((bucket) => (
                <ScheduleRow key={bucket.id} bucket={bucket} />
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <MakeBackupDialog
        open={making}
        onClose={() => setMaking(false)}
        buckets={buckets.data ?? []}
      />
      <RestoreDialog
        backup={restoring}
        onClose={() => setRestoring(null)}
        buckets={buckets.data ?? []}
      />
      <FilesDialog backup={viewing} onClose={() => setViewing(null)} />
      {confirmDialog}
    </>
  )
}

const EVERY = [
  [0, "Never"],
  [6, "Every 6 hours"],
  [12, "Every 12 hours"],
  [24, "Every day"],
  [168, "Every week"],
] as const

function ScheduleRow({ bucket }: { bucket: Bucket }) {
  const schedule = useBackupSchedule(bucket.id)
  const save = useSetBackupSchedule(bucket.id)
  // Others see the schedule but cannot change it
  const locked = !useCan("backups.schedule")
  const set = (everyHours: number, keep: number) =>
    save.mutate(
      { everyHours, keep },
      {
        onSuccess: () =>
          toast.add({
            type: "success",
            title: everyHours
              ? `${bucket.name}: backed up ${EVERY.find(([h]) => h === everyHours)?.[1].toLowerCase() ?? `every ${everyHours} hours`}`
              : `${bucket.name}: no scheduled backups`,
          }),
        onError: (e) => sayFailed("The schedule could not be saved", e),
      }
    )
  const s = schedule.data
  return (
    <li className="flex flex-wrap items-center gap-x-6 gap-y-2 py-3">
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{bucket.name}</p>
        <p className="text-xs text-muted-foreground">
          {s?.lastAt
            ? `Last scheduled backup ${timeAgo(s.lastAt)}`
            : s?.everyHours
              ? "The first one is made within a few minutes"
              : " "}
        </p>
      </div>
      {!s ? (
        <Skeleton className="h-9 w-64" />
      ) : (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <NativeSelect
            aria-label={`How often ${bucket.name} is backed up`}
            value={String(s.everyHours)}
            disabled={save.isPending || locked}
            onChange={(e) => set(Number(e.target.value), s.keep)}
          >
            {EVERY.map(([hours, label]) => (
              <NativeSelectOption key={hours} value={String(hours)}>
                {label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <label
            className={cn(
              "flex items-center gap-2",
              !s.everyHours && "opacity-50"
            )}
          >
            Keep
            <NativeSelect
              aria-label={`How many scheduled backups of ${bucket.name} to keep`}
              value={String(s.keep)}
              disabled={!s.everyHours || save.isPending || locked}
              onChange={(e) => set(s.everyHours, Number(e.target.value))}
            >
              {[3, 7, 14, 30].map((n) => (
                <NativeSelectOption key={n} value={String(n)}>
                  {n}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </label>
        </div>
      )}
    </li>
  )
}

function MakeBackupDialog({
  open,
  onClose,
  buckets,
}: {
  open: boolean
  onClose: () => void
  buckets: Bucket[]
}) {
  const create = useCreateBackup()
  const [bucketId, setBucketId] = useState("")
  const [label, setLabel] = useState("")
  const chosen = bucketId || buckets[0]?.id || ""
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Back up a bucket</DialogTitle>
          <DialogDescription>
            Every file it has now is copied. You can keep working while it is
            made.
          </DialogDescription>
        </DialogHeader>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="backup-bucket">Bucket</FieldLabel>
            <NativeSelect
              id="backup-bucket"
              value={chosen}
              onChange={(e) => setBucketId(e.target.value)}
            >
              {buckets.map((b) => (
                <NativeSelectOption key={b.id} value={b.id}>
                  {b.name} — {plural(b.objectCount, "file")},{" "}
                  {formatBytes(b.sizeBytes)}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          <Field>
            <FieldLabel htmlFor="backup-label">Name</FieldLabel>
            <Input
              id="backup-label"
              placeholder="Before the clean-up"
              maxLength={120}
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
            <FieldDescription>
              Optional: to know it again later.
            </FieldDescription>
          </Field>
        </FieldGroup>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={!chosen || create.isPending}
            onClick={() =>
              create.mutate(
                { bucketId: chosen, label: label.trim() || undefined },
                {
                  onSuccess: (b) => {
                    toast.add({
                      type: "success",
                      title: `Backing up ${b.bucketName}`,
                    })
                    setLabel("")
                    onClose()
                  },
                  onError: (e) => sayFailed("The backup could not start", e),
                }
              )
            }
          >
            {create.isPending ? "Starting…" : "Back up now"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Choice({
  on,
  title,
  text,
  onClick,
}: {
  on: boolean
  title: string
  text: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      onClick={onClick}
      className={cn(
        "rounded-xl border p-4 text-left transition-colors",
        on
          ? "border-primary bg-primary/5 ring-1 ring-primary"
          : "hover:bg-muted/50"
      )}
    >
      <p className="font-medium">{title}</p>
      <p className="mt-1 text-sm text-muted-foreground">{text}</p>
    </button>
  )
}

function RestoreDialog({
  backup,
  onClose,
  buckets,
}: {
  backup: Backup | null
  onClose: () => void
  buckets: Bucket[]
}) {
  const restore = useRestoreBackup()
  const [mode, setMode] = useState<"missing" | "all">("missing")
  const [bucketId, setBucketId] = useState("")
  const target = bucketId || backup?.bucketId || ""
  const original = buckets.some((b) => b.id === backup?.bucketId)
  return (
    <Dialog open={!!backup} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Restore “{backup?.label}”</DialogTitle>
          <DialogDescription>
            {backup &&
              `${plural(backup.files, "file")} from ${backup.bucketName}, as they were on ${formatDateTime(backup.createdAt)}.`}
          </DialogDescription>
        </DialogHeader>
        <div
          role="radiogroup"
          aria-label="What to put back"
          className="grid gap-3"
        >
          <Choice
            on={mode === "missing"}
            onClick={() => setMode("missing")}
            title="Only what is missing"
            text="Files the bucket no longer has come back. Everything there now stays as it is."
          />
          <Choice
            on={mode === "all"}
            onClick={() => setMode("all")}
            title="Everything"
            text="Every file comes back as it was then, replacing the one there now. A bucket that keeps versions keeps the replaced ones."
          />
        </div>
        <Field>
          <FieldLabel htmlFor="restore-into">Into</FieldLabel>
          <NativeSelect
            id="restore-into"
            value={target}
            onChange={(e) => setBucketId(e.target.value)}
          >
            {!original && backup && (
              <NativeSelectOption value={backup.bucketId} disabled>
                {backup.bucketName} (deleted)
              </NativeSelectOption>
            )}
            {buckets.map((b) => (
              <NativeSelectOption key={b.id} value={b.id}>
                {b.name}
                {b.id === backup?.bucketId ? " (where it came from)" : ""}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            disabled={
              !backup ||
              !buckets.some((b) => b.id === target) ||
              restore.isPending
            }
            onClick={() =>
              backup &&
              restore.mutate(
                { id: backup.id, mode, bucketId: target },
                {
                  onSuccess: (r) => {
                    toast.add({
                      type: r.failed.length ? "warning" : "success",
                      title: `${plural(r.restored, "file")} restored to ${r.bucketName}`,
                      description:
                        [
                          r.skipped
                            ? `${plural(r.skipped, "file")} already there were left as they are.`
                            : "",
                          r.failed.length
                            ? `${plural(r.failed.length, "file")} could not be restored.`
                            : "",
                        ]
                          .filter(Boolean)
                          .join(" ") || undefined,
                    })
                    setMode("missing")
                    setBucketId("")
                    onClose()
                  },
                  onError: (e) =>
                    sayFailed("The files could not be restored", e),
                }
              )
            }
          >
            <ArchiveRestore aria-hidden="true" />{" "}
            {restore.isPending ? "Restoring…" : "Restore"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function FilesDialog({
  backup,
  onClose,
}: {
  backup: Backup | null
  onClose: () => void
}) {
  const files = useBackupFiles(backup?.id ?? null)
  return (
    <Dialog open={!!backup} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{backup?.label}</DialogTitle>
          <DialogDescription>
            {backup &&
              `${plural(backup.files, "file")} · ${formatBytes(backup.bytes)} · from ${backup.bucketName}`}
          </DialogDescription>
        </DialogHeader>
        {!files.data ? (
          <Skeleton className="h-40 w-full" />
        ) : (
          <ul className="max-h-[50vh] divide-y overflow-auto rounded-xl border text-sm">
            {files.data.files.map((f) => (
              <li
                key={f.key}
                className="flex items-center justify-between gap-4 px-3 py-2"
              >
                <span className="min-w-0 truncate" title={f.key}>
                  {f.key}
                </span>
                <span className="shrink-0 text-muted-foreground tabular-nums">
                  {formatBytes(f.size)}
                </span>
              </li>
            ))}
            {files.data.next && (
              <li className="px-3 py-2 text-muted-foreground">
                And more: the first {files.data.files.length} are shown.
              </li>
            )}
          </ul>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
