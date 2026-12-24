"use client"

import { useMemo, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { Boxes } from "lucide-react"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@workspace/ui/components/empty"
import { LoadError } from "@/components/common/load-error"
import { CollectionView } from "@/components/data-table/collection-view"
import { PageHeader } from "@/components/layout/page-header"
import { useBuckets } from "@/hooks/use-buckets"
import type { Bucket } from "@/lib/api/storage.api"
import { BucketFolder } from "./bucket-folder"
import {
  bucketColumns,
  bucketExport,
  bucketFilters,
  bucketSorts,
} from "./columns"
import { CreateBucketDialog } from "./create-bucket-dialog"
import { RemoveBucketDialog } from "./remove-bucket-dialog"

const NONE: Bucket[] = []

export function Buckets() {
  const router = useRouter()
  const create = useSearchParams().has("create")
  const { data, isPending, error, refetch } = useBuckets()
  const [removing, setRemoving] = useState<{
    bucket: Bucket
    action: "empty" | "delete"
  } | null>(null)
  const columns = useMemo(
    () => bucketColumns((bucket, action) => setRemoving({ bucket, action })),
    []
  )

  return (
    <>
      <PageHeader
        title="Buckets"
        description="Each bucket holds files and folders, with limits of its own."
      >
        <CreateBucketDialog key={String(create)} defaultOpen={create} />
      </PageHeader>

      {error && !data ? (
        <LoadError
          title="Your buckets could not be loaded"
          error={error}
          onRetry={() => void refetch()}
        />
      ) : data?.length === 0 ? (
        <Empty className="flex-none border border-dashed py-20">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Boxes aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>No buckets yet</EmptyTitle>
            <EmptyDescription>
              Create one to start storing files.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <CreateBucketDialog />
          </EmptyContent>
        </Empty>
      ) : (
        <CollectionView
          rows={data ?? NONE}
          getRowId={(b) => b.id}
          columns={columns}
          searchOf={(b) => b.name}
          searchPlaceholder="Search buckets…"
          filters={bucketFilters}
          sorts={bucketSorts}
          initialSort={{ id: "storage", desc: true }}
          noun="bucket"
          viewKey="tembo.buckets.view"
          renderFolder={(bucket) => (
            <BucketFolder
              bucket={bucket}
              onRemove={(b, action) => setRemoving({ bucket: b, action })}
            />
          )}
          exportColumns={bucketExport}
          onRowClick={(b) => router.push(`/buckets/${b.id}`)}
          isLoading={isPending}
        />
      )}
      <RemoveBucketDialog
        bucket={removing?.bucket ?? null}
        action={removing?.action ?? "delete"}
        onClose={() => setRemoving(null)}
      />
    </>
  )
}
