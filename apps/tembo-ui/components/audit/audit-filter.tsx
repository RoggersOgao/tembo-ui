"use client"

// What to look for in the audit log: a time range, and who, what and where. Applied all at once, so the engine is
// asked only when the person is done.

import { useState, type FormEvent } from "react"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import {
  NativeSelect,
  NativeSelectOption,
} from "@workspace/ui/components/native-select"
import type { AuditFilter } from "@/lib/api/audit.api"

const RANGES = {
  "1h": { label: "Last hour", ms: 3_600_000 },
  "24h": { label: "Last 24 hours", ms: 86_400_000 },
  "7d": { label: "Last 7 days", ms: 7 * 86_400_000 },
  "30d": { label: "Last 30 days", ms: 30 * 86_400_000 },
  custom: { label: "Between…", ms: 0 },
} as const
type Range = keyof typeof RANGES

export interface Draft {
  range: Range
  from: string
  to: string
  tenant: string
  principal: string
  action: string
  bucket: string
  prefix: string
  result: string
}

export const EMPTY: Draft = {
  range: "24h",
  from: "",
  to: "",
  tenant: "",
  principal: "",
  action: "",
  bucket: "",
  prefix: "",
  result: "",
}

/** The draft as the engine reads it, with times fixed now; or what is wrong with it. */
export function toFilter(d: Draft): AuditFilter | string {
  let from: number
  let to: number
  if (d.range === "custom") {
    from = d.from ? new Date(d.from).getTime() : NaN
    to = d.to ? new Date(d.to).getTime() : Date.now()
    if (!Number.isFinite(from)) return "Choose when to start."
    if (!Number.isFinite(to)) return "The end is not a time."
    if (from > to) return "The start is after the end."
  } else {
    to = Date.now()
    from = to - RANGES[d.range].ms
  }
  const t = (s: string) => s.trim() || undefined
  return {
    from: new Date(from).toISOString(),
    to: new Date(to).toISOString(),
    tenant: t(d.tenant),
    principal: t(d.principal),
    action: t(d.action)?.replace(/\s+/g, ""),
    bucket: t(d.bucket),
    prefix: t(d.prefix),
    result: t(d.result),
  }
}

function Text({
  id,
  label,
  value,
  onChange,
  placeholder,
  list,
}: {
  id: keyof Draft
  label: string
  value: string
  onChange: (v: string) => void
  placeholder?: string
  list?: string
}) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={`audit-${id}`}>{label}</Label>
      <Input
        id={`audit-${id}`}
        value={value}
        placeholder={placeholder}
        list={list}
        maxLength={1024}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  )
}

export function AuditFilterForm({
  initial,
  tenants,
  onApply,
}: {
  initial: Draft
  /** Tenants seen, to pick from */
  tenants: string[]
  onApply: (draft: Draft, filter: AuditFilter) => void
}) {
  const [d, setD] = useState(initial)
  const [problem, setProblem] = useState<string | null>(null)
  const set = (patch: Partial<Draft>) =>
    setD((before) => ({ ...before, ...patch }))

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const filter = toFilter(d)
    if (typeof filter === "string") return setProblem(filter)
    setProblem(null)
    onApply(d, filter)
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="grid gap-1.5">
          <Label htmlFor="audit-range">When</Label>
          <NativeSelect
            id="audit-range"
            className="w-full"
            value={d.range}
            onChange={(e) => set({ range: e.target.value as Range })}
          >
            {Object.entries(RANGES).map(([value, r]) => (
              <NativeSelectOption key={value} value={value}>
                {r.label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        {d.range === "custom" && (
          <>
            <div className="grid gap-1.5">
              <Label htmlFor="audit-from">From</Label>
              <Input
                id="audit-from"
                type="datetime-local"
                value={d.from}
                required
                onChange={(e) => set({ from: e.target.value })}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="audit-to">To</Label>
              <Input
                id="audit-to"
                type="datetime-local"
                value={d.to}
                onChange={(e) => set({ to: e.target.value })}
              />
            </div>
          </>
        )}
        <Text
          id="principal"
          label="Who"
          placeholder="User or access key"
          value={d.principal}
          onChange={(principal) => set({ principal })}
        />
        <Text
          id="action"
          label="Action"
          placeholder="PutObject, DeleteObject"
          value={d.action}
          onChange={(action) => set({ action })}
        />
        <Text
          id="bucket"
          label="Bucket"
          value={d.bucket}
          onChange={(bucket) => set({ bucket })}
        />
        <Text
          id="prefix"
          label="File name starts with"
          value={d.prefix}
          onChange={(prefix) => set({ prefix })}
        />
        <Text
          id="tenant"
          label="Tenant"
          placeholder="Any"
          list="audit-tenants"
          value={d.tenant}
          onChange={(tenant) => set({ tenant })}
        />
        <div className="grid gap-1.5">
          <Label htmlFor="audit-result">Result</Label>
          <NativeSelect
            id="audit-result"
            className="w-full"
            value={d.result}
            onChange={(e) => set({ result: e.target.value })}
          >
            <NativeSelectOption value="">Any</NativeSelectOption>
            <NativeSelectOption value="success">Worked</NativeSelectOption>
            <NativeSelectOption value="error">Failed</NativeSelectOption>
            <NativeSelectOption value="gap">Lost records</NativeSelectOption>
          </NativeSelect>
        </div>
      </div>
      <datalist id="audit-tenants">
        {tenants.map((t) => (
          <option key={t} value={t} />
        ))}
      </datalist>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit">Search</Button>
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            setD(EMPTY)
            setProblem(null)
            onApply(EMPTY, toFilter(EMPTY) as AuditFilter)
          }}
        >
          Reset
        </Button>
        {problem && (
          <p role="alert" className="text-sm text-destructive">
            {problem}
          </p>
        )}
      </div>
    </form>
  )
}
