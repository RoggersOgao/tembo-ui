"use client"

import { useState, type FormEvent } from "react"
import { useRouter } from "next/navigation"
import { Plus } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@workspace/ui/components/dialog"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@workspace/ui/components/field"
import { Input } from "@workspace/ui/components/input"
import { useCreateBucket } from "@/hooks/use-buckets"
import { ApiError } from "@/lib/api/client"
import { useCan } from "@/hooks/use-account"

const NAME = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/
const NAME_RULE =
  "3 to 63 lowercase letters, numbers, dots and hyphens, starting and ending with a letter or number."

export function CreateBucketDialog({
  defaultOpen = false,
}: {
  defaultOpen?: boolean
}) {
  const [open, setOpen] = useState(defaultOpen)
  // Not shown at all to a role that cannot create buckets
  if (!useCan("buckets.create")) return null
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button>
            <Plus aria-hidden="true" /> Create bucket
          </Button>
        }
      />
      <DialogContent>
        {open && <CreateForm onCreated={() => setOpen(false)} />}
      </DialogContent>
    </Dialog>
  )
}

function CreateForm({ onCreated }: { onCreated: () => void }) {
  const router = useRouter()
  const create = useCreateBucket()
  const [name, setName] = useState("")
  const [size, setSize] = useState("100")
  const [problem, setProblem] = useState<string | null>(null)
  const failed = create.error
  const nameError =
    problem ??
    (failed instanceof ApiError &&
    (failed.field === "name" || failed.status === 409)
      ? failed.message
      : null)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!NAME.test(name) || name.includes(".."))
      return setProblem(`Use ${NAME_RULE}`)
    create.mutate(
      { name, maxSizeGb: Number(size) },
      {
        onSuccess: (bucket) => {
          // Next keeps the page we leave as it is: an open dialog would be there on the way back
          onCreated()
          router.push(`/buckets/${bucket.id}`)
        },
      }
    )
  }

  return (
    <form onSubmit={submit} className="grid gap-5">
      <DialogHeader>
        <DialogTitle>Create a bucket</DialogTitle>
        <DialogDescription>
          A bucket holds files and folders. Its name cannot be changed later.
        </DialogDescription>
      </DialogHeader>
      <FieldGroup>
        <Field data-invalid={!!nameError}>
          <FieldLabel htmlFor="bucket-name">Name</FieldLabel>
          <Input
            id="bucket-name"
            value={name}
            onChange={(e) => {
              setName(e.target.value.toLowerCase().replace(/[\s_]+/g, "-"))
              setProblem(null)
              create.reset()
            }}
            placeholder="team-photos"
            autoComplete="off"
            spellCheck={false}
            maxLength={63}
            required
            autoFocus
            aria-invalid={!!nameError}
          />
          {nameError ? (
            <FieldError>{nameError}</FieldError>
          ) : (
            <FieldDescription>{NAME_RULE}</FieldDescription>
          )}
        </Field>
        <Field>
          <FieldLabel htmlFor="bucket-size">Size limit, in GB</FieldLabel>
          <Input
            id="bucket-size"
            type="number"
            inputMode="numeric"
            min={1}
            max={100000}
            step={1}
            value={size}
            onChange={(e) => setSize(e.target.value)}
            required
          />
          <FieldDescription>
            Uploads stop when the bucket reaches it. You can change it at any
            time.
          </FieldDescription>
        </Field>
      </FieldGroup>
      {failed && !nameError && <FieldError>{failed.message}</FieldError>}
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" />}>
          Cancel
        </DialogClose>
        <Button type="submit" disabled={create.isPending || !name}>
          {create.isPending ? "Creating…" : "Create bucket"}
        </Button>
      </DialogFooter>
    </form>
  )
}
