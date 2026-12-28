"use client"

// Checks the chains of the log for the hours asked: every hash, every marker, checkpoint and head, every signature.
// The engine stops after a bounded amount of work and says where to go on; this carries on as long as asked.

import { useState } from "react"
import { CircleAlert, CircleCheck, ShieldCheck } from "lucide-react"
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
import { cn } from "@workspace/ui/lib/utils"
import { useVerifyAudit } from "@/hooks/use-audit"
import type { AuditFilter, AuditVerdict } from "@/lib/api/audit.api"
import { formatNumber, plural } from "@/lib/format"
import { Facts, hourName, Mono } from "./parts"

/** The counts of every call so far, and the last call's verdict. */
interface Run {
  records: number
  batches: number
  checkpoints: number
  units: number
  uncheckedSignatures: number
  last: AuditVerdict
}

const add = (before: Run | null, v: AuditVerdict): Run => ({
  records: (before?.records ?? 0) + v.records,
  batches: (before?.batches ?? 0) + v.batches,
  checkpoints: (before?.checkpoints ?? 0) + v.checkpoints,
  units: (before?.units ?? 0) + v.units,
  uncheckedSignatures:
    (before?.uncheckedSignatures ?? 0) + v.uncheckedSignatures,
  last: v,
})

export function AuditVerify({
  filter,
  rangeLabel,
}: {
  filter: AuditFilter
  rangeLabel: string
}) {
  const verify = useVerifyAudit()
  const [run, setRun] = useState<Run | null>(null)
  const [publicKey, setPublicKey] = useState("")
  const scope = { from: filter.from, to: filter.to, tenant: filter.tenant }
  const key = publicKey.trim() || undefined
  const badKey =
    !!key && !/^[0-9a-fA-F]{64}(\s*,\s*[0-9a-fA-F]{64})*$/.test(key)

  const go = (cursor?: string, before: Run | null = null) =>
    verify.mutate(
      { filter: scope, cursor, publicKey: key },
      { onSuccess: (v) => setRun(add(before, v)) }
    )

  const v = run?.last
  const broken = v && !v.ok && v.firstBreak
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ShieldCheck aria-hidden="true" className="size-4" /> Verify the log
        </CardTitle>
        <CardDescription>
          Checks that no record was changed, removed or moved, and that every
          signature holds. For {rangeLabel}
          {filter.tenant ? `, tenant ${filter.tenant}` : ", every tenant"}.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div className="grid gap-1.5">
          <Label htmlFor="audit-verify-key">
            Check with your own public key (optional)
          </Label>
          <Input
            id="audit-verify-key"
            className="font-mono text-xs"
            placeholder="64 hex characters; several with commas"
            value={publicKey}
            maxLength={4096}
            aria-invalid={badKey}
            onChange={(e) => setPublicKey(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">
            With a key kept apart from the server, nothing the server keeps is
            trusted. Without one, the log&apos;s own keys are used.
          </p>
        </div>
        <div>
          <Button
            onClick={() => {
              setRun(null)
              go()
            }}
            disabled={verify.isPending || badKey}
          >
            {verify.isPending ? "Checking…" : "Verify the log"}
          </Button>
        </div>

        {verify.error && (
          <p role="alert" className="text-sm text-destructive">
            {verify.error.message}
          </p>
        )}

        {run && v && (
          <div
            role="status"
            className={cn(
              "grid gap-3 rounded-lg border p-4",
              broken ? "border-destructive/40 bg-destructive/5" : "bg-card"
            )}
          >
            <p className="flex items-center gap-2 font-semibold">
              {broken ? (
                <CircleAlert
                  aria-hidden="true"
                  className="size-5 text-destructive"
                />
              ) : (
                <CircleCheck
                  aria-hidden="true"
                  className="size-5 text-[var(--chart-storage)]"
                />
              )}
              {broken
                ? "The chain breaks"
                : !v.complete
                  ? "Intact so far: there is more to check"
                  : v.ok
                    ? "The log is intact"
                    : "Not everything could be checked"}
            </p>
            {broken && v.firstBreak && (
              <Facts
                rows={[
                  ["Why", v.firstBreak.reason],
                  ["Hour", hourName(v.firstBreak.hour)],
                  ["Tenant", v.firstBreak.tenant],
                  ["Node", v.firstBreak.node || "—"],
                  [
                    "Place in chain",
                    v.firstBreak.seq != null
                      ? formatNumber(v.firstBreak.seq)
                      : "—",
                  ],
                  [
                    "Batch",
                    v.firstBreak.batch ? (
                      <Mono key="b">{v.firstBreak.batch}</Mono>
                    ) : (
                      "—"
                    ),
                  ],
                ]}
              />
            )}
            <p className="text-sm text-muted-foreground">
              Checked {plural(run.records, "record")} in{" "}
              {plural(run.batches, "batch", "batches")},{" "}
              {plural(run.checkpoints, "checkpoint")} and{" "}
              {plural(run.units, "hour")} of a tenant.
            </p>
            {run.uncheckedSignatures > 0 && (
              <p className="text-sm text-muted-foreground">
                {plural(run.uncheckedSignatures, "signature")} from before
                Ed25519 (HMAC) could not be checked with a public key.
              </p>
            )}
            {!broken && !v.complete && v.next && (
              <div>
                <Button
                  variant="outline"
                  disabled={verify.isPending}
                  onClick={() => go(v.next!, run)}
                >
                  {verify.isPending ? "Checking…" : "Go on"}
                </Button>
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
