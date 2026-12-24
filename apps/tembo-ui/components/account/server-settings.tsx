"use client"

import { useState, type FormEvent } from "react"
import { Plus, Trash2 } from "lucide-react"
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
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@workspace/ui/components/field"
import { Input } from "@workspace/ui/components/input"
import { Switch } from "@workspace/ui/components/switch"
import { toast } from "@workspace/ui/components/toast"
import {
  useAddRemote,
  useCreateKmsKey,
  useEnableKmsKey,
  useKmsKeys,
  useRemotes,
  useRemoveRemote,
} from "@/hooks/use-buckets"
import { formatDateTime } from "@/lib/format"
import { useCan, useIsAdmin } from "@/hooks/use-account"

/**
 * KMS keys. Changing them is for the people who run this server; the server says no to anyone else, and the message is
 * shown. The other servers buckets replicate to are on the Replication page.
 */
export function ServerSettings() {
  return <KmsKeys />
}

function KmsKeys() {
  const keys = useKmsKeys()
  const create = useCreateKmsKey()
  const enable = useEnableKmsKey()
  const [id, setId] = useState("")
  const [description, setDescription] = useState("")
  const [everyone, setEveryone] = useState(false)
  // Keys for everybody are for the people who run the server
  const admin = useIsAdmin()
  const submit = (e: FormEvent) => {
    e.preventDefault()
    create.mutate(
      {
        id: id.trim() || undefined,
        description: description.trim() || undefined,
        everyone,
      },
      {
        onSuccess: (k) => {
          setId("")
          setDescription("")
          setEveryone(false)
          toast.add({ type: "success", title: `Key ${k.id} made` })
        },
      }
    )
  }
  return (
    <Card>
      <CardHeader>
        <CardTitle>KMS keys</CardTitle>
        <CardDescription>
          Keys your buckets can encrypt their files with, kept by the server. A
          key of yours encrypts only for you; anyone who may read a file can
          still read it. Turned off, nothing sealed with a key can be read until
          it is turned on again. Keys are never deleted.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 text-sm">
        {keys.error ? (
          <p className="text-destructive">{keys.error.message}</p>
        ) : !keys.data?.length ? (
          <p className="text-muted-foreground">No keys yet.</p>
        ) : (
          <ul className="grid divide-y">
            {keys.data.map((k) => (
              <li
                key={k.id}
                className="flex items-center justify-between gap-4 py-2"
              >
                <div className="min-w-0">
                  <p className="font-mono break-all">{k.id}</p>
                  <p className="text-muted-foreground">
                    {k.description || "No description"} ·{" "}
                    {k.owner ? "yours" : "for everybody"} · made{" "}
                    {formatDateTime(new Date(k.createdMs).toISOString())}
                  </p>
                </div>
                <Switch
                  checked={k.enabled}
                  disabled={enable.isPending}
                  aria-label={`Key ${k.id} on`}
                  onCheckedChange={(on) =>
                    enable.mutate(
                      { id: k.id, enabled: on },
                      {
                        onError: (e) =>
                          void toast.add({ type: "error", title: e.message }),
                      }
                    )
                  }
                />
              </li>
            ))}
          </ul>
        )}
        <form onSubmit={submit} className="grid gap-3">
          <FieldGroup className="sm:flex-row">
            <Field>
              <FieldLabel htmlFor="kms-id">Name</FieldLabel>
              <Input
                id="kms-id"
                placeholder="Made up if empty"
                value={id}
                onChange={(e) => setId(e.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="kms-description">What it is for</FieldLabel>
              <Input
                id="kms-description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </Field>
          </FieldGroup>
          {admin && (
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={everyone}
                onChange={(e) => setEveryone(e.target.checked)}
              />
              For everybody on this server (for the people who run it)
            </label>
          )}
          {create.error && <FieldError>{create.error.message}</FieldError>}
          <Button
            type="submit"
            variant="outline"
            className="justify-self-start"
            disabled={create.isPending}
          >
            <Plus aria-hidden="true" /> Make a key
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}

/** Other S3 servers buckets can replicate to. */
export function Remotes() {
  const remotes = useRemotes()
  const add = useAddRemote()
  const remove = useRemoveRemote()
  // Seeing the servers is enough for Replication; adding and removing them needs replication.manage
  const canManage = useCan("replication.manage")
  const [form, setForm] = useState({
    name: "",
    endpoint: "",
    region: "",
    accessKeyId: "",
    secretAccessKey: "",
  })
  const set =
    (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
      setForm((f) => ({ ...f, [k]: e.target.value }))
  const submit = (e: FormEvent) => {
    e.preventDefault()
    add.mutate(
      { ...form, region: form.region.trim() || undefined },
      {
        onSuccess: (r) => {
          setForm({
            name: "",
            endpoint: "",
            region: "",
            accessKeyId: "",
            secretAccessKey: "",
          })
          toast.add({ type: "success", title: `${r.name} added` })
        },
      }
    )
  }
  return (
    <form onSubmit={submit}>
      <Card>
        <CardHeader>
          <CardTitle>Other servers</CardTitle>
          <CardDescription>
            S3 servers your buckets can copy every new file to: another Tembo,
            or any S3 service. The key is checked when the server is added, and
            its secret is never shown again.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 text-sm">
          {remotes.error ? (
            <p className="text-destructive">{remotes.error.message}</p>
          ) : (
            !!remotes.data?.length && (
              <ul className="grid divide-y">
                {remotes.data.map((r) => (
                  <li
                    key={r.name}
                    className="flex items-center justify-between gap-4 py-2"
                  >
                    <div className="min-w-0">
                      <p className="font-medium">{r.name}</p>
                      <p className="break-all text-muted-foreground">
                        {r.endpoint} · {r.region} · key {r.accessKeyId}
                        {r.owner ? "" : " · for everybody"}
                      </p>
                    </div>
                    {canManage && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Remove ${r.name}`}
                        disabled={remove.isPending}
                        onClick={() => remove.mutate(r.name)}
                      >
                        <Trash2 aria-hidden="true" />
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )
          )}
          {canManage && (
            <>
              <FieldGroup className="sm:flex-row">
                <Field>
                  <FieldLabel htmlFor="remote-name">Name</FieldLabel>
                  <Input
                    id="remote-name"
                    required
                    pattern="[A-Za-z0-9_\-]{1,63}"
                    value={form.name}
                    onChange={set("name")}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="remote-endpoint">Address</FieldLabel>
                  <Input
                    id="remote-endpoint"
                    required
                    type="url"
                    placeholder="https://s3.example.com"
                    value={form.endpoint}
                    onChange={set("endpoint")}
                  />
                </Field>
              </FieldGroup>
              <FieldGroup className="sm:flex-row">
                <Field>
                  <FieldLabel htmlFor="remote-key">Access key ID</FieldLabel>
                  <Input
                    id="remote-key"
                    required
                    value={form.accessKeyId}
                    onChange={set("accessKeyId")}
                    autoComplete="off"
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="remote-secret">Secret</FieldLabel>
                  <Input
                    id="remote-secret"
                    required
                    type="password"
                    value={form.secretAccessKey}
                    onChange={set("secretAccessKey")}
                    autoComplete="new-password"
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="remote-region">Region</FieldLabel>
                  <Input
                    id="remote-region"
                    placeholder="us-east-1"
                    value={form.region}
                    onChange={set("region")}
                  />
                </Field>
              </FieldGroup>
            </>
          )}
          {!canManage && !remotes.data?.length && (
            <p className="text-muted-foreground">No servers yet.</p>
          )}
          {add.error && <FieldError>{add.error.message}</FieldError>}
          {remove.error && <FieldError>{remove.error.message}</FieldError>}
        </CardContent>
        {canManage && (
          <CardFooter className="justify-end">
            <Button type="submit" disabled={add.isPending}>
              {add.isPending ? "Checking…" : "Add server"}
            </Button>
          </CardFooter>
        )}
      </Card>
    </form>
  )
}
