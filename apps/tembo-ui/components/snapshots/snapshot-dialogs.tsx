"use client"

import { useState } from "react"
import { ArchiveRestore, Camera } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import { Checkbox } from "@workspace/ui/components/checkbox"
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
import { toast } from "@workspace/ui/components/toast"
import { useConfirm } from "@/components/common/use-confirm"
import { useCan } from "@/hooks/use-account"
import { useBucketSettings, useBuckets } from "@/hooks/use-buckets"
import { useRestoreSnapshot, useTakeSnapshot } from "@/hooks/use-snapshots"
import type { Snapshot } from "@/lib/api/snapshots.api"
import type { Bucket } from "@/lib/api/storage.api"
import { sayFailed } from "@/lib/fail"
import { formatDateTime } from "@/lib/format"
import { snapshotName, whereText } from "./snapshot-text"

export const EXPIRY_DAYS = [
  [0, "Never"],
  [1, "After a day"],
  [7, "After a week"],
  [30, "After 30 days"],
  [90, "After 90 days"],
  [365, "After a year"],
] as const

/** A folder as typed: no slash in front, one at the end. */
const asFolder = (text: string) => {
  const t = text.trim().replace(/^\/+/, "")
  return t && !t.endsWith("/") ? `${t}/` : t
}

export function TakeSnapshotDialog({
  bucket,
  open,
  onClose,
}: {
  bucket: Bucket
  open: boolean
  onClose: () => void
}) {
  const take = useTakeSnapshot(bucket.id)
  const [name, setName] = useState("")
  const [folder, setFolder] = useState("")
  const [days, setDays] = useState(0)
  const close = () => {
    setName("")
    setFolder("")
    setDays(0)
    onClose()
  }
  const takeIt = () =>
    take.mutate(
      {
        name: name.trim() || undefined,
        prefix: asFolder(folder) || undefined,
        expiresInDays: days || undefined,
      },
      {
        onSuccess: (s) => {
          toast.add({ type: "success", title: `${snapshotName(s)} taken` })
          close()
        },
        onError: (e) => sayFailed("The snapshot was not taken", e),
      }
    )
  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Take a snapshot</DialogTitle>
          <DialogDescription>
            {bucket.name} is kept as it is right now. Nothing is copied, so it
            is quick, whatever the size.
          </DialogDescription>
        </DialogHeader>
        {/* A form, so Enter in a field takes the snapshot */}
        <form
          id="take-snapshot"
          onSubmit={(event) => {
            event.preventDefault()
            if (!take.isPending) takeIt()
          }}
        >
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="snapshot-name">Name</FieldLabel>
              <Input
                id="snapshot-name"
                placeholder="Before the clean-up"
                maxLength={120}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <FieldDescription>
                Optional: to know it again later.
              </FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="snapshot-folder">
                Only this folder
              </FieldLabel>
              <Input
                id="snapshot-folder"
                placeholder="photos/2024/"
                maxLength={1024}
                value={folder}
                onChange={(e) => setFolder(e.target.value)}
              />
              <FieldDescription>
                Optional: leave it empty for the whole bucket.
              </FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="snapshot-expiry">Delete it</FieldLabel>
              <NativeSelect
                id="snapshot-expiry"
                value={String(days)}
                onChange={(e) => setDays(Number(e.target.value))}
              >
                {EXPIRY_DAYS.map(([d, label]) => (
                  <NativeSelectOption key={d} value={String(d)}>
                    {label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
          </FieldGroup>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={close}>
            Cancel
          </Button>
          <Button type="submit" form="take-snapshot" disabled={take.isPending}>
            <Camera aria-hidden="true" />{" "}
            {take.isPending ? "Taking…" : "Take snapshot"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** What to put back: one file, a folder, or all of the snapshot. */
export type RestoreWhat = { key: string } | { prefix: string }

export function RestoreSnapshotDialog({
  bucket,
  snapshot,
  what,
  onClose,
  onStarted,
}: {
  bucket: Bucket
  snapshot: Snapshot | null
  /** Where to start: the folder or file chosen, or everything. */
  what: RestoreWhat | null
  onClose: () => void
  /** A restore job started: its progress is on the Snapshots tab. */
  onStarted?: () => void
}) {
  return (
    <Dialog
      open={!!snapshot && !!what}
      onOpenChange={(next) => !next && onClose()}
    >
      <DialogContent className="sm:max-w-lg">
        {snapshot && what && (
          <RestoreForm
            // A new choice starts afresh
            key={`${snapshot.id}:${"key" in what ? what.key : what.prefix}`}
            bucket={bucket}
            snapshot={snapshot}
            what={what}
            onClose={onClose}
            onStarted={onStarted}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function RestoreForm({
  bucket,
  snapshot,
  what,
  onClose,
  onStarted,
}: {
  bucket: Bucket
  snapshot: Snapshot
  what: RestoreWhat
  onClose: () => void
  onStarted?: () => void
}) {
  const restore = useRestoreSnapshot(bucket.id)
  const buckets = useBuckets()
  const [confirm, confirmDialog] = useConfirm()
  // Another bucket gets files too: only for a role that may add files
  const mayElsewhere = useCan("files.upload")
  const [targetId, setTargetId] = useState(bucket.id)
  const [prefix, setPrefix] = useState("prefix" in what ? what.prefix : "")
  const [deleteExtra, setDeleteExtra] = useState(false)
  const target =
    buckets.data?.find((b) => b.id === targetId) ??
    (targetId === bucket.id ? bucket : null)
  const settings = useBucketSettings(target?.id ?? bucket.id)
  const file = "key" in what ? what.key : null
  const folder = asFolder(prefix)
  // A snapshot of one folder has nothing outside it
  const scope = folder || snapshot.prefix
  const elsewhere = targetId !== bucket.id
  const when = formatDateTime(snapshot.createdAt)

  const go = async () => {
    if (!target) return
    const keeps = settings.data?.versioning === "on"
    const into = elsewhere ? `${target.name}` : "this bucket"
    const description = file
      ? `${file} in ${into} is replaced by the one from ${when}${keeps ? ". The one there now is kept as an older version" : ". The one there now is gone for good"}. Nothing else changes.`
      : [
          `Every file in ${scope ? `${whereText(scope)} of ${into}` : into} that is in the snapshot is replaced by the one from ${when}, unless it is the same already.`,
          keeps
            ? "The files there now are kept as older versions."
            : "The files there now are gone for good: this bucket keeps no versions.",
          deleteExtra
            ? `Files in ${whereText(scope)} that the snapshot does not have are deleted.`
            : "Files the snapshot does not have stay as they are.",
          "Locked files are left alone.",
        ].join(" ")
    const ok = await confirm({
      title: file
        ? `Restore ${file.split("/").pop()}?`
        : `Restore ${whereText(scope)}?`,
      description,
      action: "Restore",
      destructive: !keeps || deleteExtra,
    })
    if (!ok) return
    restore.mutate(
      {
        snapshotId: snapshot.id,
        ...(file ? { key: file } : { prefix: folder }),
        ...(elsewhere && { targetBucketId: target.id }),
        ...(!file && deleteExtra && { deleteExtra: true }),
      },
      {
        onSuccess: (r) => {
          if ("state" in r) {
            toast.add({
              type: "info",
              title: "Restore started",
              description: "Follow it on the Snapshots tab.",
            })
            onStarted?.()
          } else
            toast.add({
              type: "success",
              title: r.restored
                ? `${file} restored`
                : `${file} is already as it was then`,
            })
          onClose()
        },
        onError: (e) => sayFailed("The restore did not start", e),
      }
    )
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Restore from {snapshotName(snapshot)}</DialogTitle>
        <DialogDescription>
          Put files back as they were on {when}.
        </DialogDescription>
      </DialogHeader>
      <FieldGroup>
        {file ? (
          <Field>
            <FieldLabel>File</FieldLabel>
            <p className="text-sm break-all">{file}</p>
          </Field>
        ) : (
          <Field>
            <FieldLabel htmlFor="restore-folder">Folder</FieldLabel>
            <Input
              id="restore-folder"
              placeholder="Everything"
              maxLength={1024}
              value={prefix}
              onChange={(e) => setPrefix(e.target.value)}
            />
            <FieldDescription>
              Leave it empty to restore everything in the snapshot.
            </FieldDescription>
          </Field>
        )}
        <Field>
          <FieldLabel htmlFor="restore-target">Into</FieldLabel>
          <NativeSelect
            id="restore-target"
            value={targetId}
            disabled={!mayElsewhere}
            onChange={(e) => setTargetId(e.target.value)}
          >
            <NativeSelectOption value={bucket.id}>
              {bucket.name} (this bucket)
            </NativeSelectOption>
            {mayElsewhere &&
              buckets.data
                ?.filter((b) => b.id !== bucket.id)
                .map((b) => (
                  <NativeSelectOption key={b.id} value={b.id}>
                    {b.name}
                  </NativeSelectOption>
                ))}
          </NativeSelect>
          <FieldDescription>
            {elsewhere
              ? "Files go to the same places there, and count toward that bucket's size."
              : "Files go back to where they were."}
          </FieldDescription>
        </Field>
        {!file && (
          <label className="flex items-start gap-3 text-sm">
            <Checkbox
              checked={deleteExtra}
              onCheckedChange={(on) => setDeleteExtra(!!on)}
              className="mt-0.5"
            />
            <span>
              <span className="font-medium">
                Also delete files the snapshot does not have
              </span>
              <span className="block text-muted-foreground">
                So {whereText(scope)} is just as it was then.
              </span>
            </span>
          </label>
        )}
      </FieldGroup>
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button
          disabled={!target || restore.isPending || settings.isPending}
          onClick={() => void go()}
        >
          <ArchiveRestore aria-hidden="true" />{" "}
          {restore.isPending ? "Restoring…" : "Restore…"}
        </Button>
      </DialogFooter>
      {confirmDialog}
    </>
  )
}
