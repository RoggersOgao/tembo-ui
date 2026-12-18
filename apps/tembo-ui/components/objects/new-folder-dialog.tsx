"use client"

import { useState, type FormEvent } from "react"
import { Button } from "@workspace/ui/components/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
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
import { useCreateFolder } from "@/hooks/use-objects"

interface Props {
  bucketId: string
  path: string
  onClose: () => void
}

export function NewFolderDialog({ open, ...props }: Props & { open: boolean }) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && props.onClose()}>
      <DialogContent>{open && <FolderForm {...props} />}</DialogContent>
    </Dialog>
  )
}

function FolderForm({ bucketId, path, onClose }: Props) {
  const create = useCreateFolder(bucketId)
  const [name, setName] = useState("")
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (name.trim())
      create.mutate(`${path}${name.trim()}`, { onSuccess: onClose })
  }
  return (
    <form onSubmit={submit} className="grid gap-5">
      <DialogHeader>
        <DialogTitle>New folder</DialogTitle>
      </DialogHeader>
      <Field data-invalid={!!create.error}>
        <FieldLabel htmlFor="folder-name">Name</FieldLabel>
        <Input
          id="folder-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoComplete="off"
          maxLength={200}
          required
          autoFocus
          aria-invalid={!!create.error}
        />
        {create.error ? (
          <FieldError>{create.error.message}</FieldError>
        ) : (
          <FieldDescription>
            Use a slash to make folders inside each other: 2026/photos
          </FieldDescription>
        )}
      </Field>
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" />}>
          Cancel
        </DialogClose>
        <Button type="submit" disabled={create.isPending || !name.trim()}>
          {create.isPending ? "Creating…" : "Create folder"}
        </Button>
      </DialogFooter>
    </form>
  )
}
