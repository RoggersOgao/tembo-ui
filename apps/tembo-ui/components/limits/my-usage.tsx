"use client"

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { useMyLimits } from "@/hooks/use-limits"
import { FIELDS, say } from "./fields"
import { QuotaMeters } from "./usage-meter"

const SHOWN = ["readPerSec", "writePerSec", "uploadBytesPerSec"] as const

/** The signed-in person's own storage quota and how much of it is used. Only they see it here; only admins change it. */
export function MyUsage() {
  const mine = useMyLimits()
  // The engine runs without limits, or cannot say: nothing to show
  if (mine.isError || (mine.data && !mine.data.enabled)) return null
  const data = mine.data?.enabled ? mine.data : null
  const quota = !!data && (data.usage.maxBytes > 0 || data.usage.maxObjects > 0)
  const rates = data
    ? FIELDS.filter((f) =>
        (SHOWN as readonly string[]).includes(f.field)
      ).filter((f) => f.read(data.effective) > 0)
    : []
  return (
    <Card>
      <CardHeader>
        <CardTitle>Storage quota</CardTitle>
        <CardDescription>
          For everything you keep, in all your buckets: older versions and what
          only a snapshot keeps count too. Each bucket also has its own size
          limit, in its settings; uploads stop at whichever is reached first.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 text-sm">
        {!data ? (
          <div className="grid gap-3">
            <Skeleton className="h-8" />
            <Skeleton className="h-8" />
          </div>
        ) : (
          <>
            <QuotaMeters usage={data.usage} inBuckets={data.inBuckets} />
            {!quota && (
              <p className="text-muted-foreground">
                You have no storage quota: only your buckets’ own limits apply.
              </p>
            )}
            {rates.length > 0 && (
              <p className="text-muted-foreground">
                Requests:{" "}
                {rates
                  .map(
                    (f) =>
                      `${f.label.toLowerCase()} ${say(f, f.read(data.effective), data.effective)}`
                  )
                  .join(", ")}
                . Ask whoever runs this server to change your limits.
              </p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}
