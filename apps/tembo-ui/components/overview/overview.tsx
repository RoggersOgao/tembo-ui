"use client"

import Link from "next/link"
import { ArrowRight, Boxes } from "lucide-react"
import { buttonVariants } from "@workspace/ui/components/button"
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@workspace/ui/components/empty"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { LoadError } from "@/components/common/load-error"
import { CreateBucketDialog } from "@/components/buckets/create-bucket-dialog"
import { UsageBar } from "@/components/buckets/usage-bar"
import { ActivityLine } from "@/components/account/activity-line"
import { PageHeader } from "@/components/layout/page-header"
import { useActivity } from "@/hooks/use-account"
import { useOverview } from "@/hooks/use-buckets"
import { formatBytes, formatNumber, plural } from "@/lib/format"
import { StorageChart } from "./storage-chart"

export function Overview() {
  const { data, isPending, error, refetch } = useOverview()
  const recent = useActivity({ limit: 6 })

  if (error && !data)
    return (
      <LoadError
        title="The overview could not be loaded"
        error={error}
        onRetry={() => void refetch()}
      />
    )

  const t = data?.totals
  const stats = [
    { label: "Storage used", value: t && formatBytes(t.sizeBytes) },
    { label: "Files", value: t && formatNumber(t.objects) },
    { label: "Buckets", value: t && formatNumber(t.buckets) },
    {
      label: "Uploaded this week",
      value: t && formatBytes(t.uploadedBytesThisWeek),
      hint: t && plural(t.uploadsThisWeek, "file"),
    },
  ]

  return (
    <>
      <PageHeader
        title="Overview"
        description="Everything you store, at a glance."
      >
        <CreateBucketDialog />
      </PageHeader>

      <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border lg:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label} className="bg-card px-4 py-4 sm:px-5">
            <dt className="text-sm text-muted-foreground">{s.label}</dt>
            <dd className="mt-1 flex flex-wrap items-baseline gap-x-2 text-2xl font-semibold tracking-tight">
              {s.value ?? <Skeleton className="h-8 w-20" />}
              {s.hint && (
                <span className="text-sm font-normal tracking-normal text-muted-foreground">
                  {s.hint}
                </span>
              )}
            </dd>
          </div>
        ))}
      </dl>

      {t?.buckets === 0 ? (
        <Empty className="flex-none border border-dashed py-20">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Boxes aria-hidden="true" />
            </EmptyMedia>
            <EmptyTitle>Create your first bucket</EmptyTitle>
            <EmptyDescription>
              A bucket holds your files and folders. Make one, then drop files
              onto it.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <CreateBucketDialog />
          </EmptyContent>
        </Empty>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle>Storage over time</CardTitle>
              <CardDescription>
                What all your buckets held each day, last 30 days
              </CardDescription>
            </CardHeader>
            <CardContent>
              {isPending || !data ? (
                <Skeleton className="h-64 w-full" />
              ) : (
                <StorageChart history={data.history} />
              )}
            </CardContent>
          </Card>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Largest buckets</CardTitle>
                <CardAction>
                  <Link
                    href="/buckets"
                    className={buttonVariants({ variant: "ghost", size: "sm" })}
                  >
                    All buckets <ArrowRight aria-hidden="true" />
                  </Link>
                </CardAction>
              </CardHeader>
              <CardContent>
                {!data ? (
                  <Skeleton className="h-40 w-full" />
                ) : (
                  <ul className="-mx-2">
                    {data.largest.map((b) => (
                      <li key={b.id}>
                        <Link
                          href={`/buckets/${b.id}`}
                          className="block rounded-lg px-2 py-2.5 hover:bg-muted"
                        >
                          <span className="mb-1.5 flex items-baseline justify-between gap-4">
                            <span className="truncate font-medium">
                              {b.name}
                            </span>
                            <span className="shrink-0 text-muted-foreground tabular-nums">
                              {plural(b.objectCount, "file")}
                            </span>
                          </span>
                          <UsageBar bucket={b} />
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Recent activity</CardTitle>
                <CardAction>
                  <Link
                    href="/activity"
                    className={buttonVariants({ variant: "ghost", size: "sm" })}
                  >
                    All activity <ArrowRight aria-hidden="true" />
                  </Link>
                </CardAction>
              </CardHeader>
              <CardContent>
                {recent.error ? (
                  <p className="text-muted-foreground">
                    Activity could not be loaded.
                  </p>
                ) : !recent.data ? (
                  <Skeleton className="h-40 w-full" />
                ) : recent.data.rows.length === 0 ? (
                  <p className="text-muted-foreground">
                    Nothing has happened yet.
                  </p>
                ) : (
                  <ul className="grid gap-3.5">
                    {recent.data.rows.map((a) => (
                      <li key={a.id}>
                        <ActivityLine activity={a} />
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </>
  )
}
