"use client"

// Moving files and folders to another folder, and renaming a folder. Either is made by the engine as one transaction:
// everything is moved, or nothing is.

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
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@workspace/ui/components/field"
import { Input } from "@workspace/ui/components/input"
import { toast } from "@workspace/ui/components/toast"
import { useMoveObjects, useRenameFolder } from "@/hooks/use-objects"
import { baseName, formatNumber, plural } from "@/lib/format"
import type { Entry } from "./columns"

/** What the person typed, as a folder key: "" for the top, else ending in a slash, without slashes doubled. */
export const folderOf = (typed: string) => {
  const parts = typed.split("/").filter(Boolean)
  return parts.length ? `${parts.join("/")}/` : ""
}

export function MoveDialog({
  bucketId,
  path,
  entries,
  onClose,
}: {
  bucketId: string
  /** The folder the entries are in, for the field to start with. */
  path: string
  /** What to move; the dialog is open while there is something. */
  entries: Entry[] | null
  onClose: (moved: boolean) => void
}) {
  return (
    <Dialog open={!!entries} onOpenChange={(next) => !next && onClose(false)}>
      <DialogContent>
        {entries && (
          <MoveForm
            bucketId={bucketId}
            path={path}
            entries={entries}
            onClose={onClose}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function MoveForm({
  bucketId,
  path,
  entries,
  onClose,
}: {
  bucketId: string
  path: string
  entries: Entry[]
  onClose: (moved: boolean) => void
}) {
  const move = useMoveObjects(bucketId)
  const [to, setTo] = useState(path)
  const one = entries.length === 1 ? entries[0]! : null
  const what = one ? one.name : `${formatNumber(entries.length)} items`
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const folder = folderOf(to)
    move.mutate(
      {
        keys: entries.filter((x) => x.kind === "file").map((x) => x.key),
        folders: entries.filter((x) => x.kind === "folder").map((x) => x.key),
        to: folder,
      },
      {
        onSuccess: ({ moved }) => {
          toast.add({
            type: "success",
            title: `Moved ${one ? one.name : plural(moved, "file")}`,
            description: `To ${folder || "the top of the bucket"}`,
          })
          onClose(true)
        },
      }
    )
  }
  return (
    <form onSubmit={submit} className="grid gap-5">
      <DialogHeader>
        <DialogTitle>Move {what}</DialogTitle>
        <DialogDescription>
          Everything is moved at once, folders with all that is in them. If
          anything cannot be moved, nothing is.
        </DialogDescription>
      </DialogHeader>
      <Field data-invalid={!!move.error}>
        <FieldLabel htmlFor="move-to">To the folder</FieldLabel>
        <Input
          id="move-to"
          value={to}
          onChange={(e) => setTo(e.target.value)}
          placeholder="2026/photos/"
          autoComplete="off"
          maxLength={1024}
          autoFocus
          aria-invalid={!!move.error}
        />
        {move.error ? (
          <FieldError>{move.error.message}</FieldError>
        ) : (
          <FieldDescription>
            Leave it empty for the top of the bucket. A folder that is not there
            yet is made.
          </FieldDescription>
        )}
      </Field>
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" />}>
          Cancel
        </DialogClose>
        <Button
          type="submit"
          disabled={move.isPending || folderOf(to) === path}
        >
          {move.isPending ? "Moving…" : "Move"}
        </Button>
      </DialogFooter>
    </form>
  )
}

export function RenameFolderDialog({
  bucketId,
  folder,
  onClose,
}: {
  bucketId: string
  /** The folder's key, ending in a slash; the dialog is open while there is one. */
  folder: string | null
  onClose: (renamed: boolean) => void
}) {
  return (
    <Dialog open={!!folder} onOpenChange={(next) => !next && onClose(false)}>
      <DialogContent>
        {folder && (
          <RenameForm bucketId={bucketId} folder={folder} onClose={onClose} />
        )}
      </DialogContent>
    </Dialog>
  )
}

function RenameForm({
  bucketId,
  folder,
  onClose,
}: {
  bucketId: string
  folder: string
  onClose: (renamed: boolean) => void
}) {
  const rename = useRenameFolder(bucketId)
  const old = baseName(folder)
  const [name, setName] = useState(old)
  const clean = name.trim()
  const submit = (e: FormEvent) => {
    e.preventDefault()
    rename.mutate(
      { folder, name: clean },
      {
        onSuccess: () => {
          toast.add({ type: "success", title: `Renamed ${old} to ${clean}` })
          onClose(true)
        },
      }
    )
  }
  return (
    <form onSubmit={submit} className="grid gap-5">
      <DialogHeader>
        <DialogTitle>Rename {old}</DialogTitle>
        <DialogDescription>
          Everything in it gets the new folder name at once. If anything cannot
          be renamed, nothing is.
        </DialogDescription>
      </DialogHeader>
      <Field data-invalid={!!rename.error}>
        <FieldLabel htmlFor="folder-new-name">Name</FieldLabel>
        <Input
          id="folder-new-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoComplete="off"
          maxLength={200}
          required
          autoFocus
          aria-invalid={!!rename.error || clean.includes("/")}
        />
        {rename.error ? (
          <FieldError>{rename.error.message}</FieldError>
        ) : clean.includes("/") ? (
          <FieldError>
            A folder name cannot have a slash in it. To put it in another
            folder, use Move.
          </FieldError>
        ) : null}
      </Field>
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" />}>
          Cancel
        </DialogClose>
        <Button
          type="submit"
          disabled={
            rename.isPending || !clean || clean === old || clean.includes("/")
          }
        >
          {rename.isPending ? "Renaming…" : "Rename"}
        </Button>
      </DialogFooter>
    </form>
  )
}
