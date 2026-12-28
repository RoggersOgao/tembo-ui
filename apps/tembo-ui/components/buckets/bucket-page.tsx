"use client"

import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { Archive, CodeXml } from "lucide-react"
import { buttonVariants } from "@workspace/ui/components/button"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@workspace/ui/components/empty"
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@workspace/ui/components/tabs"
import { LoadError } from "@/components/common/load-error"
import { PageHeader } from "@/components/layout/page-header"
import { PageSkeleton } from "@/components/layout/shell-skeleton"
import { DeletedFiles } from "@/components/objects/deleted-files"
import { ObjectBrowser } from "@/components/objects/object-browser"
import { useBucket, useBucketSettings } from "@/hooks/use-buckets"
import { ApiError } from "@/lib/api/client"
import { formatBytes, plural } from "@/lib/format"
import { BucketSettings } from "./bucket-settings"
import { SnapshotsTab } from "@/components/snapshots/snapshots-tab"
import { useCan } from "@/hooks/use-account"

export function BucketPage({ id }: { id: string }) {
  const router = useRouter()
  const params = useSearchParams()
  const { data: bucket, error, refetch } = useBucket(id)
  const { data: settings } = useBucketSettings(id)
  // Deleted files are for a role that may bring them back
  const canRestore = useCan("files.restore")
  const canCode = useCan("developers.view")
  const asked = params.get("tab")
  const tab =
    asked === "settings" || asked === "deleted" || asked === "snapshots"
      ? asked
      : "files"
  const path = params.get("path") ?? ""

  if (error instanceof ApiError && error.status === 404) {
    return (
      <Empty className="flex-none border border-dashed py-20">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Archive aria-hidden="true" />
          </EmptyMedia>
          <EmptyTitle>This bucket does not exist</EmptyTitle>
          <EmptyDescription>
            It may have been deleted, or it belongs to another account.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Link
            href="/buckets"
            className={buttonVariants({ variant: "outline" })}
          >
            All buckets
          </Link>
        </EmptyContent>
      </Empty>
    )
  }
  if (!bucket)
    return error ? (
      <LoadError
        title="The bucket could not be loaded"
        error={error}
        onRetry={() => void refetch()}
      />
    ) : (
      <PageSkeleton />
    )

  return (
    <>
      <PageHeader
        title={bucket.name}
        description={`${plural(bucket.objectCount, "file")}, ${formatBytes(bucket.sizeBytes)}`}
      >
        {canCode && (
          <Link
            href={`/developers?bucket=${bucket.name}`}
            className={buttonVariants({ variant: "outline" })}
          >
            <CodeXml aria-hidden="true" /> Use in code
          </Link>
        )}
      </PageHeader>
      <Tabs
        value={tab}
        onValueChange={(next) =>
          router.push(
            next === "files" ? `/buckets/${id}` : `/buckets/${id}?tab=${next}`
          )
        }
        className="gap-5"
      >
        <TabsList>
          <TabsTrigger value="files" className="px-4">
            Files
          </TabsTrigger>
          {/* Only a bucket that keeps versions has deleted files to show */}
          {canRestore &&
            (tab === "deleted" ||
              (settings && settings.versioning !== "off")) && (
              <TabsTrigger value="deleted" className="px-4">
                Deleted
              </TabsTrigger>
            )}
          <TabsTrigger value="snapshots" className="px-4">
            Snapshots
          </TabsTrigger>
          <TabsTrigger value="settings" className="px-4">
            Settings
          </TabsTrigger>
        </TabsList>
        <TabsContent value="files">
          {/* Search, page and selection belong to one folder: another folder starts afresh */}
          <ObjectBrowser
            key={path}
            bucket={bucket}
            path={path}
            keepsVersions={settings?.versioning === "on"}
          />
        </TabsContent>
        <TabsContent value="deleted">
          <DeletedFiles bucketId={id} />
        </TabsContent>
        <TabsContent value="snapshots">
          {tab === "snapshots" && <SnapshotsTab bucket={bucket} />}
        </TabsContent>
        <TabsContent value="settings">
          <BucketSettings bucket={bucket} />
        </TabsContent>
      </Tabs>
    </>
  )
}
