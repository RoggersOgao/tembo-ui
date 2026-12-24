"use client"

import { useState, type FormEvent } from "react"
import { CircleAlert, CircleCheck } from "lucide-react"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@workspace/ui/components/alert"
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
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@workspace/ui/components/field"
import { Input } from "@workspace/ui/components/input"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { Switch } from "@workspace/ui/components/switch"
import { toast } from "@workspace/ui/components/toast"
import { LoadError } from "@/components/common/load-error"
import { useConfirm } from "@/components/common/use-confirm"
import { useBucketSettings, useChangeBucketSettings } from "@/hooks/use-buckets"
import type { Bucket, BucketSettings } from "@/lib/api/storage.api"
import { sayFailed } from "@/lib/fail"
import { BucketFeatures } from "./bucket-features"
import { formatBytes, formatDateTime } from "@/lib/format"
import { Editable, SaveOr } from "@/components/common/can"
import { useCan } from "@/hooks/use-account"

const saved = () => void toast.add({ type: "success", title: "Settings saved" })

/** Versions, public access and automatic deletion. The engine keeps these, and S3 clients can change them too. */
export function BucketRules({ bucket }: { bucket: Bucket }) {
  const { data: settings, error, refetch } = useBucketSettings(bucket.id)
  if (!settings)
    return error ? (
      <LoadError
        title="The settings could not be loaded"
        error={error}
        onRetry={() => void refetch()}
      />
    ) : (
      <Skeleton className="h-64 w-full" />
    )
  return (
    <>
      <Protection bucket={bucket} settings={settings} />
      <Expiry
        key={`${settings.deleteFilesAfter}-${settings.deleteVersionsAfter}`}
        bucketId={bucket.id}
        settings={settings}
      />
      <BucketFeatures bucket={bucket} settings={settings} />
      <Health settings={settings} />
    </>
  )
}

function Protection({
  bucket,
  settings,
}: {
  bucket: Bucket
  settings: BucketSettings
}) {
  const change = useChangeBucketSettings(bucket.id)
  const [confirm, confirmDialog] = useConfirm()
  const canUpdate = useCan("buckets.update")
  const canPublish = useCan("buckets.publish")
  const failed = {
    onSuccess: saved,
    onError: (e: Error) => sayFailed("Could not save", e),
  }

  const setPublic = async (on: boolean) => {
    const ok =
      !on ||
      (await confirm({
        title: `Make ${bucket.name} public?`,
        description:
          "Anyone on the internet who knows the address of a file can open it, without a key. They cannot list or change files.",
        action: "Make public",
        destructive: true,
      }))
    if (ok) change.mutate({ publicRead: on }, failed)
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Versions and access</CardTitle>
      </CardHeader>
      <CardContent className="grid divide-y *:py-4 *:first:pt-0 *:last:pb-0">
        <Row
          id="versioning"
          title="Keep older versions"
          text={`A file that is replaced or deleted can be brought back. Versions count towards the size of the bucket.${settings.objectLock ? " Object lock is on, so this stays on." : ""}`}
        >
          <Switch
            id="versioning"
            checked={settings.versioning === "on"}
            disabled={change.isPending || settings.objectLock || !canUpdate}
            onCheckedChange={(on) => change.mutate({ versioning: on }, failed)}
          />
        </Row>
        <Row
          id="public"
          title="Public files"
          text={
            settings.access === "custom"
              ? "This bucket has a policy that was set over S3. Turn this off to remove it and make every file private."
              : "Anyone can open a file by its address. Off, files are private and shared with links."
          }
        >
          <Switch
            id="public"
            checked={settings.access !== "private"}
            disabled={change.isPending || !canPublish}
            onCheckedChange={(on) => void setPublic(on)}
          />
        </Row>
        <div className="text-sm">
          <p className="font-medium">Encryption</p>
          <p className="text-muted-foreground">
            {settings.encrypted
              ? "New files are encrypted on disk with AES-256."
              : "Off. Whoever runs the server can turn it on with TEMBO_ENCRYPTION_KEY."}
          </p>
        </div>
      </CardContent>
      {confirmDialog}
    </Card>
  )
}

function Row({
  id,
  title,
  text,
  children,
}: {
  id: string
  title: string
  text: string
  children: React.ReactNode
}) {
  return (
    <div className="flex items-center justify-between gap-6 text-sm">
      <div>
        <label htmlFor={id} className="font-medium">
          {title}
        </label>
        <p className="max-w-prose text-muted-foreground">{text}</p>
      </div>
      {children}
    </div>
  )
}

const days = (text: string) => (text.trim() ? Number(text) : 0)

function Expiry({
  bucketId,
  settings,
}: {
  bucketId: string
  settings: BucketSettings
}) {
  const change = useChangeBucketSettings(bucketId)
  const [confirm, confirmDialog] = useConfirm()
  const [files, setFiles] = useState(
    settings.deleteFilesAfter ? String(settings.deleteFilesAfter) : ""
  )
  const [versions, setVersions] = useState(
    settings.deleteVersionsAfter ? String(settings.deleteVersionsAfter) : ""
  )
  const changed =
    days(files) !== settings.deleteFilesAfter ||
    days(versions) !== settings.deleteVersionsAfter

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const sooner = (now: number, before: number) =>
      now > 0 && (!before || now < before)
    if (
      sooner(days(files), settings.deleteFilesAfter) &&
      !(await confirm({
        title: `Delete files after ${days(files)} days?`,
        description:
          "This includes files that are already that old. They are deleted within the hour.",
        action: "Turn on",
        destructive: true,
      }))
    )
      return
    change.mutate(
      { deleteFilesAfter: days(files), deleteVersionsAfter: days(versions) },
      { onSuccess: saved }
    )
  }

  return (
    <form onSubmit={submit}>
      <Card>
        <CardHeader>
          <CardTitle>Delete automatically</CardTitle>
          <CardDescription>
            In days. Leave a field empty to keep files forever.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Editable permission="buckets.update">
            <FieldGroup className="sm:flex-row">
              <Field>
                <FieldLabel htmlFor="expire-files">Files, after</FieldLabel>
                <Input
                  id="expire-files"
                  type="number"
                  min={1}
                  max={36500}
                  step={1}
                  placeholder="Never"
                  value={files}
                  onChange={(e) => setFiles(e.target.value)}
                />
                <FieldDescription>Counted from the upload</FieldDescription>
              </Field>
              <Field>
                <FieldLabel htmlFor="expire-versions">
                  Older versions, after
                </FieldLabel>
                <Input
                  id="expire-versions"
                  type="number"
                  min={1}
                  max={36500}
                  step={1}
                  placeholder="Never"
                  value={versions}
                  onChange={(e) => setVersions(e.target.value)}
                />
                <FieldDescription>
                  Counted from when they were replaced or deleted
                </FieldDescription>
              </Field>
            </FieldGroup>
          </Editable>
          {!!settings.otherRules.length && (
            <p className="mt-3 text-sm text-muted-foreground">
              Also in force, set over S3: {settings.otherRules.join(", ")}
            </p>
          )}
          {change.error && (
            <FieldError className="mt-3">{change.error.message}</FieldError>
          )}
        </CardContent>
        <CardFooter className="justify-end">
          <SaveOr permission="buckets.update">
            <Button type="submit" disabled={!changed || change.isPending}>
              {change.isPending ? "Saving…" : "Save"}
            </Button>
          </SaveOr>
        </CardFooter>
      </Card>
      {confirmDialog}
    </form>
  )
}

/** What the server found when it last read every file back. */
function Health({ settings }: { settings: BucketSettings }) {
  const health = settings.health
  return (
    <Card>
      <CardHeader>
        <CardTitle>File health</CardTitle>
        <CardDescription>
          Once a day the server reads every file back and compares it with what
          was written, to find any that a failing disk damaged.
        </CardDescription>
      </CardHeader>
      <CardContent className="text-sm">
        {!health ? (
          <p className="text-muted-foreground">No check has finished yet.</p>
        ) : health.damaged.length === 0 ? (
          <p className="flex items-center gap-2">
            <CircleCheck className="size-4 text-primary" aria-hidden="true" />
            {health.checked === 0
              ? `Checked ${formatDateTime(health.checkedAt)}: there was nothing to check.`
              : `All ${health.checked} ${health.checked === 1 ? "file was" : "files and versions were"} intact on ${formatDateTime(health.checkedAt)}.`}
          </p>
        ) : (
          <Alert variant="destructive">
            <CircleAlert aria-hidden="true" />
            <AlertTitle>
              {health.damaged.length === 1
                ? "1 damaged file"
                : `${health.damaged.length} damaged files`}
              , found {formatDateTime(health.checkedAt)}
            </AlertTitle>
            <AlertDescription>
              <p>
                Their bytes changed on the disk after they were written, so they
                are not what was uploaded.
                {settings.versioning === "off"
                  ? " Upload a good copy of each."
                  : " Restore an older version of each, or upload a good copy."}
              </p>
              <ul className="mt-2 space-y-1">
                {health.damaged.map((d) => (
                  <li
                    key={`${d.key}:${d.versionId ?? ""}`}
                    className="break-all"
                  >
                    <span className="font-medium">{d.key}</span>
                    {d.versionId ? " (an older version)" : ""} ·{" "}
                    {formatBytes(d.size)}
                  </li>
                ))}
              </ul>
            </AlertDescription>
          </Alert>
        )}
      </CardContent>
    </Card>
  )
}
