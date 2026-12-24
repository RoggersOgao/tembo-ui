"use client"

import { useState, type FormEvent } from "react"
import { Button } from "@workspace/ui/components/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog"
import { Field, FieldError, FieldLabel } from "@workspace/ui/components/field"
import { Input } from "@workspace/ui/components/input"
import { toast } from "@workspace/ui/components/toast"
import { useDeleteBucket, useEmptyBucket } from "@/hooks/use-buckets"
import { plural } from "@/lib/format"
import type { Bucket } from "@/lib/api/storage.api"

interface Props {
  bucket: Bucket | null
  /** "empty" deletes the files and keeps the bucket. */
  action: "delete" | "empty"
  onClose: () => void
  onDeleted?: () => void
}

/** Deleting cannot be undone, so the name of the bucket has to be typed. */
export function RemoveBucketDialog({ bucket, ...rest }: Props) {
  return (
    <Dialog open={!!bucket} onOpenChange={(open) => !open && rest.onClose()}>
      <DialogContent>
        {bucket && (
          <RemoveForm key={bucket.id + rest.action} bucket={bucket} {...rest} />
        )}
      </DialogContent>
    </Dialog>
  )
}

function RemoveForm({
  bucket,
  action,
  onClose,
  onDeleted,
}: Props & { bucket: Bucket }) {
  const [typed, setTyped] = useState("")
  const remove = useDeleteBucket()
  const empty = useEmptyBucket()
  const pending = remove.isPending || empty.isPending
  const error = remove.error ?? empty.error
  const files = bucket.objectCount > 0

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (typed !== bucket.name) return
    try {
      if (action === "empty") {
        await empty.mutateAsync(bucket.id)
        toast.add({
          type: "info",
          title: "Emptying the bucket",
          description:
            "You can keep working. We will tell you when it is done.",
        })
        onClose()
      } else {
        await remove.mutateAsync(bucket.id)
        toast.add({ type: "success", title: `${bucket.name} deleted` })
        onClose()
        onDeleted?.()
      }
    } catch {
      // Shown in the form
    }
  }

  return (
    <form onSubmit={submit} className="grid gap-5">
      <DialogHeader>
        <DialogTitle>
          {action === "empty" ? "Empty this bucket?" : "Delete this bucket?"}
        </DialogTitle>
        <DialogDescription>
          {action === "empty"
            ? `${files ? plural(bucket.objectCount, "file") : "Everything"} in ${bucket.name} will be deleted for good, older versions and deleted files included.`
            : files
              ? `${bucket.name} still holds ${plural(bucket.objectCount, "file")}. Empty it first, then delete it.`
              : `${bucket.name} will be gone, and its name becomes free for others to use.`}
        </DialogDescription>
      </DialogHeader>
      <Field>
        <FieldLabel htmlFor="confirm-name">
          <span>
            Type <span className="font-mono font-semibold">{bucket.name}</span>{" "}
            to confirm
          </span>
        </FieldLabel>
        <Input
          id="confirm-name"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          autoComplete="off"
          spellCheck={false}
          autoFocus
        />
      </Field>
      {error && <FieldError>{error.message}</FieldError>}
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" />}>
          Cancel
        </DialogClose>
        <Button
          type="submit"
          variant="destructive"
          disabled={pending || typed !== bucket.name}
        >
          {action === "empty"
            ? pending
              ? "Starting…"
              : "Empty bucket"
            : pending
              ? "Deleting…"
              : "Delete bucket"}
        </Button>
      </DialogFooter>
    </form>
  )
}
