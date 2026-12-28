"use client"

// How long the log keeps a tenant's records. The default is the engine's (TEMBO_AUDIT_RETENTION_DAYS); a tenant can
// have its own. Whole hours older than that are deleted for good, so a shorter time is confirmed first.

import { useState, type FormEvent } from "react"
import { CalendarClock } from "lucide-react"
import { Button } from "@workspace/ui/components/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card"
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import { toast } from "@workspace/ui/components/toast"
import { useConfirm } from "@/components/common/use-confirm"
import { useSetAuditRetention } from "@/hooks/use-audit"
import type { AuditRetention as Retention } from "@/lib/api/audit.api"
import { plural } from "@/lib/format"

const MAX_DAYS = 3650

export function AuditRetention({
  retention,
  tenants,
}: {
  retention: Retention
  tenants: string[]
}) {
  const save = useSetAuditRetention()
  const [confirm, confirmDialog] = useConfirm()
  const [tenant, setTenant] = useState("")
  const [days, setDays] = useState("")
  const [problem, setProblem] = useState<string | null>(null)
  const overrides = Object.entries(retention.tenants).sort(([a], [b]) =>
    a.localeCompare(b)
  )
  const daysOf = (t: string) => retention.tenants[t] ?? retention.defaultDays

  const change = async (t: string, next: number | null) => {
    const now = daysOf(t)
    const after = next ?? retention.defaultDays
    // Keeping less deletes what is older: say so first
    if (after < now) {
      const ok = await confirm({
        title: `Keep ${plural(after, "day")} of ${t}?`,
        description: `Records of ${t} older than ${plural(after, "day")} will be deleted for good at the next clean-up. An export or bundle you need should be downloaded first.`,
        action: "Keep less",
        destructive: true,
      })
      if (!ok) return
    }
    save.mutate(
      { tenant: t, days: next },
      {
        onSuccess: () => {
          toast.add({
            type: "success",
            title:
              next === null
                ? `${t} keeps the default again`
                : `${t} keeps ${plural(next, "day")}`,
          })
          setTenant("")
          setDays("")
        },
        onError: (e) => void toast.add({ type: "error", title: e.message }),
      }
    )
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const t = tenant.trim()
    const n = Number(days)
    if (!t) return setProblem("Name the tenant.")
    if (!Number.isInteger(n) || n < 1 || n > MAX_DAYS)
      return setProblem(`Days are a whole number from 1 to ${MAX_DAYS}.`)
    setProblem(null)
    void change(t, n)
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <CalendarClock aria-hidden="true" className="size-4" /> Retention
        </CardTitle>
        <CardDescription>
          Records are kept {plural(retention.defaultDays, "day")} unless a
          tenant has its own time. The default is set on the engine with
          TEMBO_AUDIT_RETENTION_DAYS.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-5">
        {overrides.length > 0 && (
          <ul className="grid gap-2 text-sm">
            {overrides.map(([t, d]) => (
              <li
                key={t}
                className="flex flex-wrap items-center justify-between gap-2"
              >
                <span>
                  <span className="font-medium">{t}</span>{" "}
                  <span className="text-muted-foreground">
                    — {plural(d, "day")}
                  </span>
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={save.isPending}
                  onClick={() => void change(t, null)}
                >
                  Use the default
                </Button>
              </li>
            ))}
          </ul>
        )}
        <form onSubmit={submit} className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
            <div className="grid gap-1.5">
              <Label htmlFor="audit-retention-tenant">Tenant</Label>
              <Input
                id="audit-retention-tenant"
                list="audit-retention-tenants"
                value={tenant}
                maxLength={1024}
                onChange={(e) => setTenant(e.target.value)}
              />
              <datalist id="audit-retention-tenants">
                {tenants.map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="audit-retention-days">Days</Label>
              <Input
                id="audit-retention-days"
                type="number"
                inputMode="numeric"
                min={1}
                max={MAX_DAYS}
                step={1}
                value={days}
                onChange={(e) => setDays(e.target.value)}
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" variant="outline" disabled={save.isPending}>
              Set retention
            </Button>
            {problem && (
              <p role="alert" className="text-sm text-destructive">
                {problem}
              </p>
            )}
          </div>
        </form>
      </CardContent>
      {confirmDialog}
    </Card>
  )
}
