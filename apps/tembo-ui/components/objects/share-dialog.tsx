"use client"

import { useState } from "react"
import { Button } from "@workspace/ui/components/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog"
import { Field, FieldError, FieldLabel } from "@workspace/ui/components/field"
import { Input } from "@workspace/ui/components/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"
import { CopyButton } from "@/components/common/copy-button"
import { useShareObject } from "@/hooks/use-objects"
import { baseName, formatDateTime } from "@/lib/format"

const TIMES = [
  { value: "3600", label: "1 hour" },
  { value: "86400", label: "1 day" },
  { value: "259200", label: "3 days" },
  { value: "604800", label: "7 days" },
]

export function ShareDialog({
  bucketId,
  objectKey,
  onClose,
}: {
  bucketId: string
  objectKey: string | null
  onClose: () => void
}) {
  return (
    <Dialog open={!!objectKey} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        {objectKey && (
          <ShareForm
            key={objectKey}
            bucketId={bucketId}
            objectKey={objectKey}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function ShareForm({
  bucketId,
  objectKey,
}: {
  bucketId: string
  objectKey: string
}) {
  const share = useShareObject(bucketId)
  const [time, setTime] = useState("86400")
  return (
    <div className="grid min-w-0 gap-5">
      <DialogHeader>
        <DialogTitle>Share a link</DialogTitle>
        <DialogDescription className="break-words">
          Anyone with the link can download {baseName(objectKey)} until it runs
          out. A link cannot be taken back before that, except by deleting the
          file.
        </DialogDescription>
      </DialogHeader>
      <Field>
        <FieldLabel htmlFor="share-time">Works for</FieldLabel>
        <div className="flex gap-2">
          <Select
            items={TIMES}
            value={time}
            onValueChange={(v) => {
              setTime(v ?? "86400")
              share.reset()
            }}
          >
            <SelectTrigger id="share-time" className="flex-1">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TIMES.map((t) => (
                <SelectItem key={t.value} value={t.value}>
                  {t.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            disabled={share.isPending || !!share.data}
            onClick={() =>
              share.mutate({ key: objectKey, expiresIn: Number(time) })
            }
          >
            {share.isPending ? "Making…" : "Make link"}
          </Button>
        </div>
      </Field>
      {share.error && <FieldError>{share.error.message}</FieldError>}
      {share.data && (
        <Field>
          <FieldLabel htmlFor="share-link">Link</FieldLabel>
          <div className="flex gap-2">
            <Input
              id="share-link"
              readOnly
              value={share.data.url}
              onFocus={(e) => e.target.select()}
              className="font-mono text-xs"
            />
            <CopyButton text={share.data.url} />
          </div>
          <p className="text-sm text-muted-foreground">
            Works until {formatDateTime(share.data.expiresAt)}
          </p>
        </Field>
      )}
    </div>
  )
}
