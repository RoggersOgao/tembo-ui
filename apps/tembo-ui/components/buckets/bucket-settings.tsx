"use client"

import { useState, type FormEvent } from "react"
import { useRouter } from "next/navigation"
import { Button } from "@workspace/ui/components/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@workspace/ui/components/field"
import { Input } from "@workspace/ui/components/input"
import { toast } from "@workspace/ui/components/toast"
import { useUpdateBucket } from "@/hooks/use-buckets"
import { ApiError } from "@/lib/api/client"
import type { Bucket } from "@/lib/api/storage.api"
import { formatDateTime, plural } from "@/lib/format"
import { BucketRules } from "./bucket-rules"
import { RemoveBucketDialog } from "./remove-bucket-dialog"
import { UsageBar } from "./usage-bar"
import { Can, Editable, SaveOr } from "@/components/common/can"

export function BucketSettings({ bucket }: { bucket: Bucket }) {
  const router = useRouter()
  const [removing, setRemoving] = useState<"empty" | "delete" | null>(null)
  return (
    <div className="grid items-start gap-6 xl:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>Details</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
            <div>
              <dt className="text-muted-foreground">Storage</dt>
              <dd className="mt-1.5">
                <UsageBar bucket={bucket} />
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Created</dt>
              <dd className="mt-1">{formatDateTime(bucket.createdAt)}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-muted-foreground">Bucket ID, for scripts</dt>
              <dd className="mt-1 font-mono text-xs break-all select-all">
                {bucket.id}
              </dd>
            </div>
          </dl>
        </CardContent>
      </Card>

      <BucketRules bucket={bucket} />

      <Limits
        key={`${bucket.maxSizeGb}-${bucket.objectLimit}`}
        bucket={bucket}
      />

      <Can permission="buckets.delete">
        <Card>
          <CardHeader>
            <CardTitle>Remove</CardTitle>
            <CardDescription>Neither of these can be undone.</CardDescription>
          </CardHeader>
          <CardContent className="grid divide-y">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
              <div>
                <p className="font-medium">Empty the bucket</p>
                <p className="text-muted-foreground">
                  {bucket.objectCount
                    ? `Deletes ${plural(bucket.objectCount, "file")} and every older version, and keeps the bucket.`
                    : "Deletes every file and older version, if any are left, and keeps the bucket."}
                </p>
              </div>
              <Button variant="outline" onClick={() => setRemoving("empty")}>
                Empty
              </Button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 pt-4">
              <div>
                <p className="font-medium">Delete the bucket</p>
                <p className="text-muted-foreground">
                  Only an empty bucket can be deleted.
                </p>
              </div>
              <Button
                variant="destructive"
                onClick={() => setRemoving("delete")}
              >
                Delete
              </Button>
            </div>
          </CardContent>
        </Card>
      </Can>
      <RemoveBucketDialog
        bucket={removing ? bucket : null}
        action={removing ?? "delete"}
        onClose={() => setRemoving(null)}
        onDeleted={() => router.replace("/buckets")}
      />
    </div>
  )
}

function Limits({ bucket }: { bucket: Bucket }) {
  const update = useUpdateBucket(bucket.id)
  const [size, setSize] = useState(String(bucket.maxSizeGb))
  const [count, setCount] = useState(String(bucket.objectLimit))
  const changed =
    Number(size) !== bucket.maxSizeGb || Number(count) !== bucket.objectLimit
  const field =
    update.error instanceof ApiError ? update.error.field : undefined

  const submit = (e: FormEvent) => {
    e.preventDefault()
    update.mutate(
      {
        ...(Number(size) !== bucket.maxSizeGb && { maxSizeGb: Number(size) }),
        ...(Number(count) !== bucket.objectLimit && {
          objectLimit: Number(count),
        }),
      },
      {
        onSuccess: () =>
          void toast.add({ type: "success", title: "Limits saved" }),
      }
    )
  }

  return (
    <form onSubmit={submit}>
      <Card>
        <CardHeader>
          <CardTitle>Limits</CardTitle>
          <CardDescription>
            Uploads stop when either is reached. You get a message when the
            bucket is nearly full.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Editable permission="buckets.update">
            <FieldGroup className="sm:flex-row">
              <Field data-invalid={field === "maxSizeGb"}>
                <FieldLabel htmlFor="limit-size">Size, in GB</FieldLabel>
                <Input
                  id="limit-size"
                  type="number"
                  min={1}
                  max={100000}
                  step={1}
                  required
                  value={size}
                  onChange={(e) => setSize(e.target.value)}
                  aria-invalid={field === "maxSizeGb"}
                />
                <FieldDescription>1 to 100,000</FieldDescription>
              </Field>
              <Field data-invalid={field === "objectLimit"}>
                <FieldLabel htmlFor="limit-count">Number of files</FieldLabel>
                <Input
                  id="limit-count"
                  type="number"
                  min={1}
                  max={100000000}
                  step={1}
                  required
                  value={count}
                  onChange={(e) => setCount(e.target.value)}
                  aria-invalid={field === "objectLimit"}
                />
                <FieldDescription>1 to 100,000,000</FieldDescription>
              </Field>
            </FieldGroup>
          </Editable>
          {update.error && (
            <FieldError className="mt-3">{update.error.message}</FieldError>
          )}
        </CardContent>
        <CardFooter className="justify-end">
          <SaveOr permission="buckets.update">
            <Button type="submit" disabled={!changed || update.isPending}>
              {update.isPending ? "Saving…" : "Save limits"}
            </Button>
          </SaveOr>
        </CardFooter>
      </Card>
    </form>
  )
}
