"use client"

import { useState, type FormEvent } from "react"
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
  FieldGroup,
  FieldLabel,
} from "@workspace/ui/components/field"
import { Input } from "@workspace/ui/components/input"
import {
  NativeSelect,
  NativeSelectOption,
} from "@workspace/ui/components/native-select"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { toast } from "@workspace/ui/components/toast"
import { Can, Editable, SaveOr } from "@/components/common/can"
import {
  useRemoveSnapshotSchedule,
  useSetSnapshotSchedule,
} from "@/hooks/use-snapshots"
import type { SnapshotSchedule as Schedule } from "@/lib/api/snapshots.api"
import type { Bucket } from "@/lib/api/storage.api"
import { sayFailed } from "@/lib/fail"
import { EXPIRY_DAYS } from "./snapshot-dialogs"
import { everyText, whereText } from "./snapshot-text"

const HOUR = 3600
const EVERY = [HOUR, 6 * HOUR, 12 * HOUR, 24 * HOUR, 7 * 24 * HOUR]
const DAY = 86_400

/** The bucket's snapshot schedule: how often, and how many of them stay. `schedule` is undefined while loading. */
export function SnapshotSchedule({
  bucket,
  schedule,
  limit,
  manual,
}: {
  bucket: Bucket
  schedule: Schedule | null | undefined
  limit: number
  /** Snapshots taken by hand: they share the limit with the scheduled ones. */
  manual: number
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Snapshots on a schedule</CardTitle>
        <CardDescription>
          {schedule === undefined
            ? " "
            : schedule
              ? `A snapshot of ${whereText(schedule.prefix)} is taken ${everyText(schedule.everySecs)}, and the newest ${schedule.keep} are kept.`
              : "Off. Turn it on to have snapshots taken by themselves, keeping the newest few."}{" "}
          Snapshots taken by hand are never removed by this.
        </CardDescription>
      </CardHeader>
      {schedule === undefined ? (
        <CardContent>
          <Skeleton className="h-24 w-full" />
        </CardContent>
      ) : (
        <ScheduleForm
          key={JSON.stringify(schedule)}
          bucket={bucket}
          schedule={schedule}
          limit={limit}
          manual={manual}
        />
      )}
    </Card>
  )
}

function ScheduleForm({
  bucket,
  schedule,
  limit,
  manual,
}: {
  bucket: Bucket
  schedule: Schedule | null
  limit: number
  manual: number
}) {
  const save = useSetSnapshotSchedule(bucket.id)
  const off = useRemoveSnapshotSchedule(bucket.id)
  const [every, setEvery] = useState(schedule?.everySecs ?? 24 * HOUR)
  const [keep, setKeep] = useState(String(schedule?.keep ?? 7))
  const [days, setDays] = useState(
    schedule?.expiresSecs ? Math.round(schedule.expiresSecs / DAY) : 0
  )
  const kept = Number(keep)
  const keepOk = Number.isInteger(kept) && kept >= 1 && kept <= limit
  const choices = EVERY.includes(every) ? EVERY : [...EVERY, every]
  const expiries: readonly (readonly [number, string])[] = EXPIRY_DAYS.some(
    ([d]) => d === days
  )
    ? EXPIRY_DAYS
    : [...EXPIRY_DAYS, [days, `After ${days} days`] as const]

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!keepOk) return
    save.mutate(
      {
        everySecs: every,
        keep: kept,
        expiresInDays: days || null,
        ...(schedule?.prefix && { prefix: schedule.prefix }),
      },
      {
        onSuccess: (s) =>
          toast.add({
            type: "success",
            title: `A snapshot is taken ${everyText(s.everySecs)}`,
          }),
        onError: (error) => sayFailed("The schedule could not be saved", error),
      }
    )
  }

  return (
    <form onSubmit={submit}>
      <Editable permission="buckets.update">
        <CardContent>
          <FieldGroup className="grid gap-4 sm:grid-cols-3">
            <Field>
              <FieldLabel htmlFor="snapshot-every">How often</FieldLabel>
              <NativeSelect
                id="snapshot-every"
                value={String(every)}
                onChange={(e) => setEvery(Number(e.target.value))}
              >
                {choices.map((secs) => (
                  <NativeSelectOption key={secs} value={String(secs)}>
                    {everyText(secs).replace(/^e/, "E")}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
            <Field data-invalid={!keepOk || undefined}>
              <FieldLabel htmlFor="snapshot-keep">How many to keep</FieldLabel>
              <Input
                id="snapshot-keep"
                type="number"
                min={1}
                max={limit}
                value={keep}
                aria-invalid={!keepOk || undefined}
                onChange={(e) => setKeep(e.target.value)}
              />
              <FieldDescription>
                {keepOk && kept + manual > limit
                  ? `With the ${manual} taken by hand, that is more than the ${limit} a bucket can have: new ones will fail.`
                  : `1 to ${limit}. The oldest go first.`}
              </FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="snapshot-schedule-expiry">
                Also delete each
              </FieldLabel>
              <NativeSelect
                id="snapshot-schedule-expiry"
                value={String(days)}
                onChange={(e) => setDays(Number(e.target.value))}
              >
                {expiries.map(([d, label]) => (
                  <NativeSelectOption key={d} value={String(d)}>
                    {label}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            </Field>
          </FieldGroup>
          {schedule?.prefix && (
            <p className="mt-3 text-sm text-muted-foreground">
              Only {whereText(schedule.prefix)} is in them. Saving keeps it so.
            </p>
          )}
        </CardContent>
        <CardFooter className="flex flex-wrap justify-end gap-2">
          {schedule && (
            <Can permission="buckets.update">
              <Button
                type="button"
                variant="outline"
                disabled={off.isPending}
                onClick={() =>
                  off.mutate(undefined, {
                    onSuccess: () =>
                      toast.add({
                        type: "success",
                        title: "No more scheduled snapshots",
                        description:
                          "The ones already taken stay until you delete them.",
                      }),
                    onError: (error) =>
                      sayFailed("The schedule could not be turned off", error),
                  })
                }
              >
                Turn off
              </Button>
            </Can>
          )}
          <SaveOr permission="buckets.update">
            <Button type="submit" disabled={!keepOk || save.isPending}>
              {save.isPending
                ? "Saving…"
                : schedule
                  ? "Save schedule"
                  : "Turn on"}
            </Button>
          </SaveOr>
        </CardFooter>
      </Editable>
    </form>
  )
}
