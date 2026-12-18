"use client"

import { useState, type FormEvent } from "react"
import { Button } from "@workspace/ui/components/button"
import { FieldError } from "@workspace/ui/components/field"
import { Input } from "@workspace/ui/components/input"
import {
  NativeSelect,
  NativeSelectOption,
} from "@workspace/ui/components/native-select"
import { toast } from "@workspace/ui/components/toast"
import {
  useRenameObject,
  useSetStorageClass,
  useUnarchive,
} from "@/hooks/use-objects"
import {
  ARCHIVES,
  STORAGE_CLASSES,
  type FileDetails,
} from "@/lib/api/storage.api"
import { formatDateTime } from "@/lib/format"

/** Where a file is kept, and its name: the storage class, unarchiving an archived one, and renaming. */
export function ObjectStorage({
  bucketId,
  file,
  onRenamed,
}: {
  bucketId: string
  file: FileDetails
  onRenamed: () => void
}) {
  const setClass = useSetStorageClass(bucketId)
  const unarchive = useUnarchive(bucketId)
  const rename = useRenameObject(bucketId)
  const [storageClass, setStorageClass] = useState(file.storageClass)
  const [days, setDays] = useState("7")
  const [name, setName] = useState(file.key)
  const archived = ARCHIVES.includes(file.storageClass)
  const problem = setClass.error ?? unarchive.error ?? rename.error

  const submitName = (e: FormEvent) => {
    e.preventDefault()
    rename.mutate(
      { key: file.key, to: name.trim() },
      {
        onSuccess: () => {
          toast.add({ type: "success", title: "Renamed" })
          onRenamed()
        },
      }
    )
  }

  return (
    <div className="grid gap-4 rounded-lg border p-3 text-sm">
      <div className="grid gap-2">
        <label htmlFor="storage-class" className="font-medium">
          Storage class
        </label>
        <div className="flex gap-2">
          <NativeSelect
            id="storage-class"
            value={storageClass}
            onChange={(e) => setStorageClass(e.target.value)}
          >
            {STORAGE_CLASSES.map((c) => (
              <NativeSelectOption key={c.id} value={c.id}>
                {c.name}: {c.text}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <Button
            variant="outline"
            disabled={storageClass === file.storageClass || setClass.isPending}
            onClick={() =>
              setClass.mutate(
                { key: file.key, storageClass },
                {
                  onSuccess: () =>
                    void toast.add({ type: "success", title: "Moved" }),
                }
              )
            }
          >
            Move
          </Button>
        </div>
        <p className="text-muted-foreground">
          Encryption:{" "}
          {
            {
              none: "none",
              server: "the server's key",
              kms: "a KMS key",
              customer: "the uploader's own key",
            }[file.encryption]
          }
        </p>
      </div>
      {archived && (
        <div className="grid gap-2">
          <p className="font-medium">Archived</p>
          <p className="text-muted-foreground">
            {file.readableUntil
              ? `Readable until ${formatDateTime(file.readableUntil)}. Asking again starts the days over.`
              : "It has to be unarchived before it can be downloaded or previewed."}
          </p>
          <div className="flex gap-2">
            <Input
              type="number"
              min={1}
              max={30000}
              value={days}
              onChange={(e) => setDays(e.target.value)}
              aria-label="For how many days"
              className="w-28"
            />
            <Button
              variant="outline"
              disabled={!Number(days) || unarchive.isPending}
              onClick={() =>
                unarchive.mutate(
                  { key: file.key, days: Number(days) },
                  {
                    onSuccess: () =>
                      void toast.add({
                        type: "success",
                        title: `Readable for ${days} days`,
                      }),
                  }
                )
              }
            >
              {file.readableUntil ? "Keep readable longer" : "Unarchive"}
            </Button>
          </div>
        </div>
      )}
      <form onSubmit={submitName} className="grid gap-2">
        <label htmlFor="rename" className="font-medium">
          Name
        </label>
        <div className="flex gap-2">
          <Input
            id="rename"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Button
            type="submit"
            variant="outline"
            disabled={
              !name.trim() || name.trim() === file.key || rename.isPending
            }
          >
            Rename
          </Button>
        </div>
        <p className="text-muted-foreground">
          At once, whatever its size. A / makes folders.
        </p>
      </form>
      {problem && <FieldError>{problem.message}</FieldError>}
    </div>
  )
}
