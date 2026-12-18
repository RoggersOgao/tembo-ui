"use client"

// Replication, all in one place: for every bucket, where its new files are copied to as well, and the other servers
// they can be copied to.

import Link from "next/link"
import { ArrowRight } from "lucide-react"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { Remotes } from "@/components/account/server-settings"
import { CopyTo } from "@/components/buckets/bucket-features"
import { LoadError } from "@/components/common/load-error"
import { PageHeader } from "@/components/layout/page-header"
import { useBucketSettings, useBuckets } from "@/hooks/use-buckets"
import type { Bucket } from "@/lib/api/storage.api"

export function ReplicationPage() {
  const buckets = useBuckets()
  return (
    <>
      <PageHeader
        title="Replication"
        description="Copy every new file of a bucket to another bucket as it arrives, on this server or another one. Both buckets have to keep older versions."
      />
      {buckets.error ? (
        <LoadError
          title="The buckets could not be loaded"
          error={buckets.error}
          onRetry={() => void buckets.refetch()}
        />
      ) : !buckets.data ? (
        <Skeleton className="h-48 w-full" />
      ) : buckets.data.length === 0 ? (
        <p className="text-sm text-muted-foreground">Make a bucket first.</p>
      ) : (
        <div className="grid items-start gap-6 xl:grid-cols-2">
          {buckets.data.map((bucket) => (
            <BucketReplication key={bucket.id} bucket={bucket} />
          ))}
        </div>
      )}
      <Remotes />
    </>
  )
}

function BucketReplication({ bucket }: { bucket: Bucket }) {
  const settings = useBucketSettings(bucket.id)
  if (settings.error)
    return (
      <LoadError
        title={`The settings of ${bucket.name} could not be loaded`}
        error={settings.error}
        onRetry={() => void settings.refetch()}
      />
    )
  if (!settings.data) return <Skeleton className="h-44 w-full" />
  const s = settings.data
  return (
    <div className="grid gap-2">
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <Link
          href={`/buckets/${bucket.id}`}
          className="font-medium hover:underline"
        >
          {bucket.name}
        </Link>
        <ArrowRight
          aria-hidden="true"
          className="size-3.5 text-muted-foreground"
        />
        <span className={s.copyTo ? "font-medium" : "text-muted-foreground"}>
          {s.copyTo ?? "not replicated"}
        </span>
        {s.versioning === "off" && (
          <span className="text-muted-foreground">· keeps no versions yet</span>
        )}
      </p>
      <CopyTo
        key={`copy:${s.copyTo ?? ""}`}
        bucket={bucket}
        settings={s}
        title={`Replicate ${bucket.name}`}
      />
    </div>
  )
}
