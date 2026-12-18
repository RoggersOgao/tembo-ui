"use client"

// Files deleted lately, bucket by bucket. A bucket that keeps versions only hides a file when it is deleted, so it can
// come back; in one that does not, a deleted file is gone at once, and only a backup can bring it back.

import { useState } from "react"
import Link from "next/link"
import { ArchiveRestore, History } from "lucide-react"
import { buttonVariants } from "@workspace/ui/components/button"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { cn } from "@workspace/ui/lib/utils"
import { LoadError } from "@/components/common/load-error"
import { PageHeader } from "@/components/layout/page-header"
import { DeletedFiles } from "@/components/objects/deleted-files"
import { useBucketSettings, useBuckets } from "@/hooks/use-buckets"
import type { Bucket } from "@/lib/api/storage.api"

export function RecentlyDeletedPage() {
  const buckets = useBuckets()
  const [chosen, setChosen] = useState<string | null>(null)
  const list = buckets.data ?? []
  const ordered = [...list].sort((a, b) => a.name.localeCompare(b.name))
  const bucket = ordered.find((b) => b.id === chosen) ?? ordered[0]

  return (
    <>
      <PageHeader
        title="Recently deleted"
        description="Deleted files a bucket still keeps, ready to come back, or to delete for good."
      />
      {buckets.error ? (
        <LoadError
          title="The buckets could not be loaded"
          error={buckets.error}
          onRetry={() => void buckets.refetch()}
        />
      ) : !buckets.data ? (
        <Skeleton className="h-64 w-full" />
      ) : !bucket ? (
        <p className="text-sm text-muted-foreground">
          There are no buckets yet.
        </p>
      ) : (
        <>
          <div
            role="tablist"
            aria-label="Bucket"
            className="flex flex-wrap gap-2"
          >
            {ordered.map((b) => (
              <button
                key={b.id}
                type="button"
                role="tab"
                aria-selected={b.id === bucket.id}
                onClick={() => setChosen(b.id)}
                className={cn(
                  "inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm transition-colors",
                  b.id === bucket.id
                    ? "border-primary bg-primary text-primary-foreground"
                    : "hover:bg-muted"
                )}
              >
                {b.name}
              </button>
            ))}
          </div>
          <BucketDeleted key={bucket.id} bucket={bucket} />
        </>
      )}
    </>
  )
}

function BucketDeleted({ bucket }: { bucket: Bucket }) {
  const settings = useBucketSettings(bucket.id)
  if (settings.error)
    return (
      <LoadError
        title="The bucket's settings could not be loaded"
        error={settings.error}
        onRetry={() => void settings.refetch()}
      />
    )
  if (!settings.data) return <Skeleton className="h-64 w-full" />
  // A bucket that kept versions for a while still has the files deleted then
  if (settings.data.versioning !== "off")
    return <DeletedFiles bucketId={bucket.id} />
  return (
    <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed px-6 py-12 text-center">
      <History aria-hidden="true" className="size-8 text-muted-foreground" />
      <p className="font-medium">{bucket.name} does not keep versions</p>
      <p className="max-w-lg text-sm text-muted-foreground">
        A file deleted from it is gone at once, so there is nothing to bring
        back here. A backup made before it was deleted still has it. Turn on
        versions in the bucket&apos;s settings to keep deleted files from now
        on.
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        <Link href="/backups" className={buttonVariants()}>
          <ArchiveRestore aria-hidden="true" /> Restore from a backup
        </Link>
        <Link
          href={`/buckets/${bucket.id}?tab=settings`}
          className={buttonVariants({ variant: "outline" })}
        >
          Bucket settings
        </Link>
      </div>
    </div>
  )
}
