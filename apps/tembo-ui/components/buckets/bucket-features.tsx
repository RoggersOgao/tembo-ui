"use client"

import { useState, type FormEvent } from "react"
import { Plus, X } from "lucide-react"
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
import {
  NativeSelect,
  NativeSelectOption,
} from "@workspace/ui/components/native-select"
import { Switch } from "@workspace/ui/components/switch"
import { toast } from "@workspace/ui/components/toast"
import {
  useBuckets,
  useChangeBucketSettings,
  useKmsKeys,
  useRemotes,
} from "@/hooks/use-buckets"
import {
  STORAGE_CLASSES,
  type Bucket,
  type BucketSettings,
  type CorsRule,
  type DefaultEncryption,
  type Notification,
  type SettingsChange,
} from "@/lib/api/storage.api"
import { Editable, SaveOr } from "@/components/common/can"
import type { Permission } from "@/lib/permissions"

const saved = () => void toast.add({ type: "success", title: "Settings saved" })
const list = (text: string) =>
  text
    .split(/[\s,]+/)
    .map((t) => t.trim())
    .filter(Boolean)
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** A card that saves one setting with its own button. */
function SettingCard({
  title,
  description,
  bucketId,
  change,
  dirty,
  children,
  error,
  permission = "buckets.update",
}: {
  title: string
  /** What the person's role must allow to change this setting (docs/PERMISSIONS.md) */
  permission?: Permission
  description: string
  bucketId: string
  change: () => SettingsChange | null
  dirty: boolean
  children: React.ReactNode
  error?: string | null
}) {
  const save = useChangeBucketSettings(bucketId)
  const [problem, setProblem] = useState<string | null>(null)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    setProblem(null)
    let input: SettingsChange | null
    try {
      input = change()
    } catch (err) {
      setProblem((err as Error).message)
      return
    }
    if (input) save.mutate(input, { onSuccess: saved })
  }
  const shown = problem ?? error ?? save.error?.message
  return (
    <form onSubmit={submit}>
      <Card>
        <CardHeader>
          <CardTitle>{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </CardHeader>
        <CardContent>
          <Editable permission={permission}>{children}</Editable>
          {shown && <FieldError className="mt-3">{shown}</FieldError>}
        </CardContent>
        <CardFooter className="justify-end">
          <SaveOr permission={permission}>
            <Button type="submit" disabled={!dirty || save.isPending}>
              {save.isPending ? "Saving…" : "Save"}
            </Button>
          </SaveOr>
        </CardFooter>
      </Card>
    </form>
  )
}

/** Storage classes, encryption, copies, browsers, a web site and notifications: what S3 has besides files. */
// Each card starts again from the settings when they change elsewhere: its key is the settings it shows, after its
// own name, since several of them are null for a new bucket and keys must differ.
export function BucketFeatures({
  bucket,
  settings,
}: {
  bucket: Bucket
  settings: BucketSettings
}) {
  return (
    <>
      <MoveColder
        key={`movecolder:${JSON.stringify(settings.moveAfter)}`}
        bucketId={bucket.id}
        settings={settings}
      />
      <Encryption
        key={`encryption:${JSON.stringify(settings.defaultEncryption)}`}
        bucketId={bucket.id}
        settings={settings}
      />
      <CopyTo
        key={`copy:${settings.copyTo ?? ""}`}
        bucket={bucket}
        settings={settings}
      />
      <Website
        key={`website:${JSON.stringify(settings.website)}`}
        bucket={bucket}
        settings={settings}
      />
      <Cors
        key={`cors:${JSON.stringify(settings.cors)}`}
        bucketId={bucket.id}
        settings={settings}
      />
      <Notifications
        key={`notifications:${JSON.stringify(settings.notifications)}`}
        bucketId={bucket.id}
        settings={settings}
      />
    </>
  )
}

function MoveColder({
  bucketId,
  settings,
}: {
  bucketId: string
  settings: BucketSettings
}) {
  const [days, setDays] = useState(
    settings.moveAfter ? String(settings.moveAfter.days) : ""
  )
  const [storageClass, setStorageClass] = useState(
    settings.moveAfter?.storageClass ?? "STANDARD_IA"
  )
  const next = days.trim() ? { days: Number(days), storageClass } : null
  return (
    <SettingCard
      title="Move to colder storage"
      description="Files that are kept but seldom read cost less in a colder class. Archives have to be unarchived for some days before a file in them can be read."
      bucketId={bucketId}
      dirty={!same(next, settings.moveAfter)}
      change={() => ({ moveAfter: next })}
    >
      <FieldGroup className="sm:flex-row">
        <Field>
          <FieldLabel htmlFor="move-days">After, in days</FieldLabel>
          <Input
            id="move-days"
            type="number"
            min={1}
            max={36500}
            step={1}
            placeholder="Never"
            value={days}
            onChange={(e) => setDays(e.target.value)}
          />
          <FieldDescription>
            Counted from the upload. Empty: never.
          </FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor="move-class">To</FieldLabel>
          <NativeSelect
            id="move-class"
            value={storageClass}
            onChange={(e) => setStorageClass(e.target.value)}
          >
            {STORAGE_CLASSES.slice(1).map((c) => (
              <NativeSelectOption key={c.id} value={c.id}>
                {c.name}: {c.text}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
      </FieldGroup>
    </SettingCard>
  )
}

function Encryption({
  bucketId,
  settings,
}: {
  bucketId: string
  settings: BucketSettings
}) {
  const keys = useKmsKeys()
  const [value, setValue] = useState<DefaultEncryption>(
    settings.defaultEncryption
  )
  const choice = value.kind === "kms" ? `kms:${value.keyId}` : value.kind
  const usable = (keys.data ?? []).filter(
    (k) =>
      k.enabled ||
      (settings.defaultEncryption.kind === "kms" &&
        settings.defaultEncryption.keyId === k.id)
  )
  return (
    <SettingCard
      title="Encryption of new files"
      permission="encryption.manage"
      description={
        settings.encrypted && settings.defaultEncryption.kind === "none"
          ? "The server encrypts every new file with its own key. A KMS key gives this bucket a key of its own, which can be turned off."
          : "How new files are encrypted unless their upload says otherwise. Files already stored keep theirs."
      }
      bucketId={bucketId}
      dirty={!same(value, settings.defaultEncryption)}
      change={() => ({ defaultEncryption: value })}
    >
      <Field>
        <FieldLabel htmlFor="encryption">Encrypt with</FieldLabel>
        <NativeSelect
          id="encryption"
          value={choice}
          onChange={(e) => {
            const v = e.target.value
            setValue(
              v.startsWith("kms:")
                ? { kind: "kms", keyId: v.slice(4) }
                : { kind: v as "none" | "server" }
            )
          }}
        >
          <NativeSelectOption value="none">
            As the server does
          </NativeSelectOption>
          <NativeSelectOption value="server">
            The server&apos;s key (AES-256)
          </NativeSelectOption>
          {usable.map((k) => (
            <NativeSelectOption key={k.id} value={`kms:${k.id}`}>
              KMS key {k.id}
              {k.description ? `: ${k.description}` : ""}
              {k.enabled ? "" : " (turned off)"}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <FieldDescription>
          {keys.error
            ? "The KMS keys could not be read."
            : usable.length
              ? "Yours, and those made for everybody. More are made under Settings."
              : "No KMS keys yet. Make one under Settings."}
        </FieldDescription>
      </Field>
    </SettingCard>
  )
}

/** Where a bucket's new files are copied to as well: another bucket here, or on another server. */
export function CopyTo({
  bucket,
  settings,
  title = "Replication",
}: {
  bucket: Bucket
  settings: BucketSettings
  title?: string
}) {
  const buckets = useBuckets()
  const remotes = useRemotes()
  const [server, setServer] = useState(
    settings.copyTo?.includes(":") ? settings.copyTo.split(":")[0]! : ""
  )
  const [target, setTarget] = useState(
    settings.copyTo?.includes(":")
      ? settings.copyTo.split(":")[1]!
      : (settings.copyTo ?? "")
  )
  const next = target ? (server ? `${server}:${target}` : target) : null
  return (
    <SettingCard
      title={title}
      permission="replication.manage"
      description="Every new file is copied to another bucket too, on this server or another. Both buckets have to keep older versions. Deletions are not copied."
      bucketId={bucket.id}
      dirty={next !== settings.copyTo}
      change={() => ({ copyTo: next })}
    >
      <FieldGroup className="sm:flex-row">
        <Field>
          <FieldLabel htmlFor="copy-server">Server</FieldLabel>
          <NativeSelect
            id="copy-server"
            value={server}
            onChange={(e) => {
              setServer(e.target.value)
              setTarget("")
            }}
          >
            <NativeSelectOption value="">This one</NativeSelectOption>
            {(remotes.data ?? []).map((r) => (
              <NativeSelectOption key={r.name} value={r.name}>
                {r.name} ({new URL(r.endpoint).host})
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <FieldDescription>
            Other servers are added on the Replication page.
          </FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor="copy-target">Bucket</FieldLabel>
          {server ? (
            <Input
              id="copy-target"
              placeholder="Its name there"
              value={target}
              onChange={(e) => setTarget(e.target.value.trim())}
            />
          ) : (
            <NativeSelect
              id="copy-target"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
            >
              <NativeSelectOption value="">Nowhere</NativeSelectOption>
              {(buckets.data ?? [])
                .filter((b) => b.id !== bucket.id)
                .map((b) => (
                  <NativeSelectOption key={b.id} value={b.name}>
                    {b.name}
                  </NativeSelectOption>
                ))}
            </NativeSelect>
          )}
        </Field>
      </FieldGroup>
    </SettingCard>
  )
}

function Website({
  bucket,
  settings,
}: {
  bucket: Bucket
  settings: BucketSettings
}) {
  const [on, setOn] = useState(!!settings.website)
  const [index, setIndex] = useState(settings.website?.index ?? "index.html")
  const [error, setError] = useState(settings.website?.error ?? "")
  const next = on ? { index: index.trim(), error: error.trim() || null } : null
  return (
    <SettingCard
      title="Web site"
      permission="buckets.publish"
      description={`Serve the files as a web site, at ${bucket.name}. followed by the server's web site domain. Pages are only shown to everyone when the bucket's files are public.`}
      bucketId={bucket.id}
      dirty={!same(next, settings.website)}
      change={() => ({ website: next })}
    >
      <div className="flex items-center justify-between gap-6 text-sm">
        <label htmlFor="website-on" className="font-medium">
          Serve as a web site
        </label>
        <Switch id="website-on" checked={on} onCheckedChange={setOn} />
      </div>
      {on && (
        <FieldGroup className="mt-4 sm:flex-row">
          <Field>
            <FieldLabel htmlFor="website-index">Page for a folder</FieldLabel>
            <Input
              id="website-index"
              required
              value={index}
              onChange={(e) => setIndex(e.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="website-error">
              Page for a missing page
            </FieldLabel>
            <Input
              id="website-error"
              placeholder="None"
              value={error}
              onChange={(e) => setError(e.target.value)}
            />
          </Field>
        </FieldGroup>
      )}
    </SettingCard>
  )
}

const blankRule = (): CorsRule => ({
  origins: [],
  methods: ["GET"],
  headers: [],
  exposeHeaders: ["ETag"],
  maxAgeSeconds: 3600,
})
const METHODS = ["GET", "PUT", "POST", "DELETE", "HEAD"]

function Cors({
  bucketId,
  settings,
}: {
  bucketId: string
  settings: BucketSettings
}) {
  const [rules, setRules] = useState<CorsRule[]>(settings.cors ?? [])
  const edit = (i: number, change: Partial<CorsRule>) =>
    setRules((all) => all.map((r, j) => (i === j ? { ...r, ...change } : r)))
  const next = rules.length ? rules : null
  return (
    <SettingCard
      title="Browser access"
      description="Which web sites may call this bucket from a browser, for example to upload straight from a page. With no rules the server's own setting holds."
      bucketId={bucketId}
      dirty={!same(next, settings.cors)}
      change={() => {
        if (rules.some((r) => !r.origins.length))
          throw new Error(
            "Each rule needs a web site, such as https://example.com, or * for any."
          )
        return { cors: next }
      }}
    >
      <div className="grid gap-4">
        {rules.map((rule, i) => (
          <div key={i} className="grid gap-3 rounded-md border p-3">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium">Rule {i + 1}</p>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Remove rule ${i + 1}`}
                onClick={() => setRules((all) => all.filter((_, j) => j !== i))}
              >
                <X aria-hidden="true" />
              </Button>
            </div>
            <Field>
              <FieldLabel htmlFor={`cors-origins-${i}`}>Web sites</FieldLabel>
              <Input
                id={`cors-origins-${i}`}
                placeholder="https://example.com"
                defaultValue={rule.origins.join(", ")}
                onBlur={(e) => edit(i, { origins: list(e.target.value) })}
              />
            </Field>
            <fieldset className="flex flex-wrap gap-4 text-sm">
              <legend className="mb-2 font-medium">May</legend>
              {METHODS.map((m) => (
                <label key={m} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={rule.methods.includes(m)}
                    onChange={(e) =>
                      edit(i, {
                        methods: e.target.checked
                          ? [...rule.methods, m]
                          : rule.methods.filter((x) => x !== m),
                      })
                    }
                  />
                  {m}
                </label>
              ))}
            </fieldset>
            <FieldGroup className="sm:flex-row">
              <Field>
                <FieldLabel htmlFor={`cors-headers-${i}`}>
                  Headers it may send
                </FieldLabel>
                <Input
                  id={`cors-headers-${i}`}
                  placeholder="* for any"
                  defaultValue={rule.headers.join(", ")}
                  onBlur={(e) => edit(i, { headers: list(e.target.value) })}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor={`cors-age-${i}`}>
                  Remembered for, in seconds
                </FieldLabel>
                <Input
                  id={`cors-age-${i}`}
                  type="number"
                  min={0}
                  max={604800}
                  value={rule.maxAgeSeconds ?? ""}
                  onChange={(e) =>
                    edit(i, {
                      maxAgeSeconds: e.target.value
                        ? Number(e.target.value)
                        : null,
                    })
                  }
                />
              </Field>
            </FieldGroup>
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          className="justify-self-start"
          onClick={() => setRules((all) => [...all, blankRule()])}
        >
          <Plus aria-hidden="true" /> Add a rule
        </Button>
      </div>
    </SettingCard>
  )
}

const EVENTS = [
  { id: "s3:ObjectCreated:*", name: "Files added or replaced" },
  { id: "s3:ObjectRemoved:*", name: "Files deleted" },
  { id: "s3:ObjectRestore:*", name: "Files unarchived" },
  { id: "s3:LifecycleTransition", name: "Files moved to colder storage" },
  { id: "s3:LifecycleExpiration:*", name: "Files deleted by a rule" },
  { id: "s3:ObjectTagging:*", name: "Tags changed" },
]
const blankNotification = (): Notification => ({
  url: "",
  events: ["s3:ObjectCreated:*", "s3:ObjectRemoved:*"],
  prefix: "",
  suffix: "",
})

function Notifications({
  bucketId,
  settings,
}: {
  bucketId: string
  settings: BucketSettings
}) {
  const [items, setItems] = useState<Notification[]>(settings.notifications)
  const edit = (i: number, change: Partial<Notification>) =>
    setItems((all) => all.map((n, j) => (i === j ? { ...n, ...change } : n)))
  return (
    <SettingCard
      title="Notifications"
      description="A web address of yours is sent what happens to files, as it happens, signed so it can tell the message came from here. Each new address gets a test message when saved."
      bucketId={bucketId}
      dirty={!same(items, settings.notifications)}
      change={() => {
        if (items.some((n) => !/^https?:\/\/./.test(n.url)))
          throw new Error("Each address starts with https:// or http://.")
        if (items.some((n) => !n.events.length))
          throw new Error("Choose what each address is told about.")
        return { notifications: items }
      }}
    >
      <div className="grid gap-4">
        {items.map((n, i) => (
          <div key={i} className="grid gap-3 rounded-md border p-3">
            <div className="flex items-end gap-2">
              <Field className="flex-1">
                <FieldLabel htmlFor={`hook-url-${i}`}>Web address</FieldLabel>
                <Input
                  id={`hook-url-${i}`}
                  type="url"
                  placeholder="https://example.com/tembo-events"
                  value={n.url}
                  onChange={(e) => edit(i, { url: e.target.value.trim() })}
                />
              </Field>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label={`Remove address ${i + 1}`}
                onClick={() => setItems((all) => all.filter((_, j) => j !== i))}
              >
                <X aria-hidden="true" />
              </Button>
            </div>
            <fieldset className="grid gap-2 text-sm sm:grid-cols-2">
              <legend className="mb-2 font-medium">Tell it about</legend>
              {EVENTS.map((e) => (
                <label key={e.id} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={n.events.includes(e.id)}
                    onChange={(x) =>
                      edit(i, {
                        events: x.target.checked
                          ? [...n.events, e.id]
                          : n.events.filter((v) => v !== e.id),
                      })
                    }
                  />
                  {e.name}
                </label>
              ))}
            </fieldset>
            <FieldGroup className="sm:flex-row">
              <Field>
                <FieldLabel htmlFor={`hook-prefix-${i}`}>
                  Only names starting with
                </FieldLabel>
                <Input
                  id={`hook-prefix-${i}`}
                  placeholder="photos/"
                  value={n.prefix}
                  onChange={(e) => edit(i, { prefix: e.target.value })}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor={`hook-suffix-${i}`}>
                  Only names ending with
                </FieldLabel>
                <Input
                  id={`hook-suffix-${i}`}
                  placeholder=".jpg"
                  value={n.suffix}
                  onChange={(e) => edit(i, { suffix: e.target.value })}
                />
              </Field>
            </FieldGroup>
          </div>
        ))}
        <Button
          type="button"
          variant="outline"
          className="justify-self-start"
          disabled={items.length >= 10}
          onClick={() => setItems((all) => [...all, blankNotification()])}
        >
          <Plus aria-hidden="true" /> Add an address
        </Button>
      </div>
    </SettingCard>
  )
}
