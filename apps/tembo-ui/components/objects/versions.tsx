"use client"

import { Download, History, Trash2 } from "lucide-react"
import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import { toast } from "@workspace/ui/components/toast"
import { useConfirm } from "@/components/common/use-confirm"
import { useBucketSettings } from "@/hooks/use-buckets"
import {
  downloadObject,
  usePurgeVersions,
  useRestoreVersion,
  useVersions,
} from "@/hooks/use-objects"
import type { ObjectVersion } from "@/lib/api/storage.api"
import { sayFailed } from "@/lib/fail"
import { formatBytes, formatDateTime } from "@/lib/format"
import { useCan } from "@/hooks/use-account"

/** The older versions of a file, in a bucket that keeps them. */
export function Versions({
  bucketId,
  objectKey,
}: {
  bucketId: string
  objectKey: string
}) {
  const { data: settings } = useBucketSettings(bucketId)
  const keeps = !!settings && settings.versioning !== "off"
  const { data: versions, error } = useVersions(bucketId, objectKey, keeps)
  const restore = useRestoreVersion(bucketId)
  const canRestore = useCan("files.restore")
  const canPurge = useCan("files.purge")
  const purge = usePurgeVersions(bucketId)
  const [confirm, confirmDialog] = useConfirm()
  const busy = restore.isPending || purge.isPending
  if (!keeps || (!versions && !error)) return null

  const when = (v: ObjectVersion) =>
    v.modifiedAt ? formatDateTime(v.modifiedAt) : "Unknown time"
  const putBack = (v: ObjectVersion) =>
    restore.mutate(
      { key: v.key, versionId: v.versionId },
      {
        onSuccess: () =>
          void toast.add({ type: "success", title: "Version restored" }),
        onError: (e) => sayFailed("Could not restore", e),
      }
    )
  const remove = async (v: ObjectVersion) => {
    const ok = await confirm({
      title: "Delete this version?",
      description: `The version of ${when(v)} is deleted for good.`,
      action: "Delete",
      destructive: true,
    })
    if (ok)
      purge.mutate(
        { key: v.key, versionId: v.versionId },
        { onError: (e) => sayFailed("Could not delete", e) }
      )
  }

  return (
    <section aria-labelledby="versions" className="text-sm">
      <h3 id="versions" className="font-medium">
        Versions
      </h3>
      {error ? (
        <p className="mt-1 text-destructive">{error.message}</p>
      ) : (
        <ul className="mt-2 divide-y rounded-lg border">
          {versions!.map((v) => (
            <li
              key={v.versionId}
              className="flex min-h-11 items-center justify-between gap-2 py-1.5 pr-1.5 pl-3"
            >
              <span className="min-w-0">
                {when(v)}{" "}
                <span className="text-muted-foreground">
                  {v.deleted ? "Deleted" : formatBytes(v.size)}
                </span>
              </span>
              {v.latest ? (
                <Badge variant="secondary" className="mr-1.5">
                  Current
                </Badge>
              ) : (
                <span className="flex shrink-0">
                  {!v.deleted && (
                    <>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Download the version of ${when(v)}`}
                        onClick={() =>
                          downloadObject(bucketId, v.key, v.versionId).catch(
                            (e) => sayFailed("Could not download", e)
                          )
                        }
                      >
                        <Download aria-hidden="true" />
                      </Button>
                      {canRestore && (
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          disabled={busy}
                          aria-label={`Restore the version of ${when(v)}`}
                          onClick={() => putBack(v)}
                        >
                          <History aria-hidden="true" />
                        </Button>
                      )}
                    </>
                  )}
                  {canPurge && (
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      disabled={busy}
                      aria-label={`Delete the version of ${when(v)}`}
                      onClick={() => void remove(v)}
                    >
                      <Trash2 aria-hidden="true" />
                    </Button>
                  )}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {confirmDialog}
    </section>
  )
}
