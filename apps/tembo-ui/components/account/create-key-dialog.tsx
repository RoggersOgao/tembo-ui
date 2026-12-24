"use client"

import { useState, type FormEvent } from "react"
import Link from "next/link"
import { Button, buttonVariants } from "@workspace/ui/components/button"
import { Checkbox } from "@workspace/ui/components/checkbox"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog"
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@workspace/ui/components/field"
import { Input } from "@workspace/ui/components/input"
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@workspace/ui/components/tabs"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"
import { CopyButton } from "@/components/common/copy-button"
import {
  useConnection,
  useCreateAccessKey,
  usePermissions,
} from "@/hooks/use-account"
import {
  SCOPE_NEEDS,
  SCOPES,
  type NewAccessKey,
  type Scope,
} from "@/lib/api/account.api"

const TIMES = [
  { value: "30", label: "30 days" },
  { value: "90", label: "90 days" },
  { value: "365", label: "1 year" },
  { value: "never", label: "Never" },
]

export function CreateKeyDialog({
  open,
  onClose,
}: {
  open: boolean
  onClose: () => void
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-lg">
        {open && <KeyForm onClose={onClose} />}
      </DialogContent>
    </Dialog>
  )
}

function KeyForm({ onClose }: { onClose: () => void }) {
  const create = useCreateAccessKey()
  const [name, setName] = useState("")
  const [time, setTime] = useState("90")
  const { can } = usePermissions()
  // Only what the person may do themselves is offered, and ticked to start with as before
  const offered = SCOPES.filter((s) => can(SCOPE_NEEDS[s.value]))
  const [scopes, setScopes] = useState<Scope[]>(() =>
    (["bucket:read", "object:read", "object:write"] as const).filter((s) =>
      can(SCOPE_NEEDS[s])
    )
  )

  if (create.data) return <Secrets created={create.data} onClose={onClose} />

  const submit = (e: FormEvent) => {
    e.preventDefault()
    create.mutate({
      name: name.trim(),
      scopes,
      expiresInDays: time === "never" ? undefined : Number(time),
    })
  }

  return (
    <form onSubmit={submit} className="grid gap-5">
      <DialogHeader>
        <DialogTitle>Create an access key</DialogTitle>
        <DialogDescription>
          Make one for each script or app, so you can revoke it alone.
        </DialogDescription>
      </DialogHeader>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="key-name">Name</FieldLabel>
          <Input
            id="key-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nightly backup"
            maxLength={60}
            autoComplete="off"
            required
            autoFocus
          />
        </Field>
        <FieldSet>
          <FieldLegend variant="label">What it may do</FieldLegend>
          <div className="grid gap-3 sm:grid-cols-2">
            {offered.map((s) => (
              <Field key={s.value} orientation="horizontal">
                <Checkbox
                  id={`scope-${s.value}`}
                  checked={scopes.includes(s.value)}
                  onCheckedChange={(on) =>
                    setScopes((now) =>
                      on ? [...now, s.value] : now.filter((v) => v !== s.value)
                    )
                  }
                />
                <FieldContent>
                  <FieldLabel htmlFor={`scope-${s.value}`}>
                    {s.label}
                  </FieldLabel>
                  <FieldDescription>{s.hint}</FieldDescription>
                </FieldContent>
              </Field>
            ))}
          </div>
        </FieldSet>
        <Field>
          <FieldLabel htmlFor="key-time">Expires after</FieldLabel>
          <Select
            items={TIMES}
            value={time}
            onValueChange={(v) => setTime(v ?? "90")}
          >
            <SelectTrigger id="key-time" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TIMES.map((t) => (
                <SelectItem key={t.value} value={t.value}>
                  {t.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </FieldGroup>
      {create.error && <FieldError>{create.error.message}</FieldError>}
      <DialogFooter>
        <DialogClose render={<Button type="button" variant="outline" />}>
          Cancel
        </DialogClose>
        <Button
          type="submit"
          disabled={create.isPending || !name.trim() || !scopes.length}
        >
          {create.isPending ? "Creating…" : "Create key"}
        </Button>
      </DialogFooter>
    </form>
  )
}

function Secrets({
  created: { secret, s3 },
  onClose,
}: {
  created: NewAccessKey
  onClose: () => void
}) {
  const { data: connection } = useConnection()
  const token = (
    <Secret
      id="key-token"
      label="Token"
      value={secret}
      hint="Send it as: Authorization: Bearer …"
    />
  )
  const env =
    s3 &&
    connection &&
    [
      `TEMBO_ACCESS_KEY_ID=${s3.accessKeyId}`,
      `TEMBO_SECRET_ACCESS_KEY=${s3.secretAccessKey}`,
      `TEMBO_ENDPOINT=${connection.s3.endpoint}`,
      `TEMBO_REGION=${connection.s3.region}`,
      "",
    ].join("\n")

  return (
    <div className="grid min-w-0 gap-5">
      <DialogHeader>
        <DialogTitle>Copy your key now</DialogTitle>
        <DialogDescription>
          This is the only time it is shown. Keep it somewhere safe: whoever has
          it can use your storage.
        </DialogDescription>
      </DialogHeader>
      {s3 ? (
        <Tabs defaultValue="s3" className="min-w-0 gap-4">
          <TabsList>
            <TabsTrigger value="s3" className="px-4">
              S3
            </TabsTrigger>
            <TabsTrigger value="rest" className="px-4">
              REST API
            </TabsTrigger>
          </TabsList>
          <TabsContent value="s3" className="grid gap-4">
            <Secret id="key-id" label="Access key ID" value={s3.accessKeyId} />
            <Secret
              id="key-secret"
              label="Secret access key"
              value={s3.secretAccessKey}
            />
            {env && <CopyButton text={env} label="Copy all as .env" />}
          </TabsContent>
          <TabsContent value="rest">{token}</TabsContent>
        </Tabs>
      ) : (
        token
      )}
      <DialogFooter>
        <Link
          href="/developers"
          className={buttonVariants({ variant: "outline" })}
          onClick={onClose}
        >
          See code examples
        </Link>
        <DialogClose render={<Button />}>Done</DialogClose>
      </DialogFooter>
    </div>
  )
}

function Secret({
  id,
  label,
  value,
  hint,
}: {
  id: string
  label: string
  value: string
  hint?: string
}) {
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <div className="flex gap-2">
        <Input
          id={id}
          readOnly
          value={value}
          onFocus={(e) => e.target.select()}
          className="font-mono text-xs"
        />
        <CopyButton text={value} />
      </div>
      {hint && <FieldDescription>{hint}</FieldDescription>}
    </Field>
  )
}
