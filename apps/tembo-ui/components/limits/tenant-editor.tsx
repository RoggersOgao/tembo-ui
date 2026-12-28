"use client"

import { useState, type FormEvent } from "react"
import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@workspace/ui/components/field"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from "@workspace/ui/components/input-group"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { toast } from "@workspace/ui/components/toast"
import { useConfirm } from "@/components/common/use-confirm"
import {
  useChangeLimits,
  useResetLimits,
  useTenantLimits,
} from "@/hooks/use-limits"
import type { SettingField, TenantLimits } from "@/lib/api/limits.api"
import { fromForm, formOf, GROUPS, nameOf, say } from "./fields"
import { QuotaMeters } from "./usage-meter"

/** One person's limits and quotas: their usage, and a form with what applies next to each field. */
export function TenantEditor({
  tenant,
  onClose,
}: {
  tenant: string | null
  onClose: () => void
}) {
  const limits = useTenantLimits(tenant)
  return (
    <Dialog open={!!tenant} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        {limits.error ? (
          <DialogHeader>
            <DialogTitle>Limits</DialogTitle>
            <DialogDescription className="text-destructive">
              {limits.error.message}
            </DialogDescription>
          </DialogHeader>
        ) : !limits.data ? (
          <div className="grid gap-3">
            <Skeleton className="h-6 w-1/2" />
            <Skeleton className="h-24" />
            <Skeleton className="h-64" />
          </div>
        ) : (
          <EditForm
            key={limits.dataUpdatedAt}
            limits={limits.data}
            onClose={onClose}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function EditForm({
  limits,
  onClose,
}: {
  limits: TenantLimits
  onClose: () => void
}) {
  const [values, setValues] = useState(() => formOf(limits.settings))
  const [invalid, setInvalid] = useState<{
    field: SettingField
    message: string
  } | null>(null)
  const change = useChangeLimits()
  const reset = useResetLimits()
  const [confirm, confirmDialog] = useConfirm()
  const name = nameOf(limits.tenant, limits.who)
  const own = Object.keys(limits.settings).length > 0
  const pending = change.isPending || reset.isPending

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const result = fromForm(values)
    if (!result.ok) return setInvalid(result)
    setInvalid(null)
    change.mutate(
      { tenant: limits.tenant, changes: result.changes },
      {
        onSuccess: () => {
          toast.add({ type: "success", title: `Limits of ${name.title} saved` })
          onClose()
        },
      }
    )
  }

  const backToDefaults = async () => {
    const sure = await confirm({
      title: "Back to the defaults?",
      description: `${name.title} loses every limit of their own and gets the defaults.`,
      action: "Reset",
    })
    if (!sure) return
    reset.mutate(limits.tenant, {
      onSuccess: () => {
        toast.add({ type: "success", title: `${name.title} has the defaults` })
        onClose()
      },
    })
  }

  const error = change.error ?? reset.error
  return (
    <form onSubmit={submit} className="grid gap-6">
      <DialogHeader>
        <DialogTitle className="break-words">{name.title}</DialogTitle>
        <DialogDescription>
          {name.detail} ·{" "}
          <span className="font-mono text-xs break-all">{limits.tenant}</span>
        </DialogDescription>
      </DialogHeader>

      <section aria-label="Usage" className="grid gap-2">
        <QuotaMeters usage={limits.usage} inBuckets={limits.inBuckets} />
        {limits.inBuckets && limits.inBuckets.bytes !== limits.usage.bytes && (
          <p className="text-xs text-muted-foreground">
            The engine counts what is written with access keys, and what only
            snapshots keep; the dashboard counts what is in the buckets. The
            larger is shown, and is what dashboard uploads are held to.
          </p>
        )}
      </section>

      {GROUPS.map((group) => (
        <FieldSet key={group.title}>
          <FieldLegend>{group.title}</FieldLegend>
          <FieldDescription>{group.hint}</FieldDescription>
          <div className="grid gap-4 sm:grid-cols-2">
            {group.fields.map((info) => {
              const set = limits.settings[info.field] !== undefined
              const applies = info.read(limits.effective)
              const bad = invalid?.field === info.field
              return (
                <Field key={info.field} data-invalid={bad || undefined}>
                  <FieldLabel htmlFor={`limit-${info.field}`}>
                    {info.label}
                  </FieldLabel>
                  <InputGroup>
                    <InputGroupInput
                      id={`limit-${info.field}`}
                      inputMode="decimal"
                      placeholder="Default"
                      aria-invalid={bad || undefined}
                      value={values[info.field] ?? ""}
                      onChange={(e) =>
                        setValues((v) => ({
                          ...v,
                          [info.field]: e.target.value,
                        }))
                      }
                    />
                    <InputGroupAddon align="inline-end">
                      <InputGroupText>{info.unit}</InputGroupText>
                    </InputGroupAddon>
                  </InputGroup>
                  <FieldDescription className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span>Now {say(info, applies, limits.effective)}</span>
                    <Badge variant={set ? "default" : "outline"}>
                      {set ? "own" : "default"}
                    </Badge>
                    {info.hint && <span>· {info.hint}</span>}
                  </FieldDescription>
                  {bad && <FieldError>{invalid.message}</FieldError>}
                </Field>
              )
            })}
          </div>
        </FieldSet>
      ))}

      {error && <FieldError>{error.message}</FieldError>}
      <DialogFooter className="gap-2 sm:justify-between">
        <Button
          type="button"
          variant="outline"
          disabled={!own || pending}
          onClick={() => void backToDefaults()}
        >
          Reset to defaults
        </Button>
        <div className="flex gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" disabled={pending}>
            Save
          </Button>
        </div>
      </DialogFooter>
      {confirmDialog}
    </form>
  )
}
