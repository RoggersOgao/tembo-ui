"use client"

// Files for auditors: the records asked for, a bundle they can check with nothing but a public key, and the keys.
// Each is a link the server streams: a large export is never held in the page or on the server.

import { Download, FileKey2 } from "lucide-react"
import { buttonVariants } from "@workspace/ui/components/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card"
import { toast } from "@workspace/ui/components/toast"
import { auditApi, type AuditFilter } from "@/lib/api/audit.api"

/**
 * Before a download starts, the log is asked whether it still answers: a browser saves a refusal as the file, so
 * the person would get a file of JSON instead of their records, and no word of why.
 */
async function stillOn(event: React.MouseEvent<HTMLAnchorElement>) {
  event.preventDefault()
  const link = event.currentTarget
  try {
    const status = await auditApi.status()
    if (!status.enabled) {
      toast.add({
        type: "error",
        title: "The audit log is off",
        description: status.message,
      })
      return
    }
  } catch (error) {
    toast.add({
      type: "error",
      title: "The download could not start",
      description:
        error instanceof Error ? error.message : "The server did not answer.",
    })
    return
  }
  const go = document.createElement("a")
  go.href = link.href
  go.download = ""
  go.click()
}

function DownloadLink({
  href,
  label,
  what,
}: {
  href: string
  label: string
  what: string
}) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <span className="text-sm text-muted-foreground">{what}</span>
      <a
        href={href}
        download
        onClick={stillOn}
        className={buttonVariants({ variant: "outline", size: "sm" })}
      >
        <Download aria-hidden="true" /> {label}
      </a>
    </li>
  )
}

export function AuditDownloads({
  filter,
  rangeLabel,
}: {
  filter: AuditFilter
  rangeLabel: string
}) {
  const scope = { from: filter.from, to: filter.to, tenant: filter.tenant }
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <FileKey2 aria-hidden="true" className="size-4" /> For auditors
        </CardTitle>
        <CardDescription>
          For {rangeLabel}, as JSON lines. Downloads are written in the activity
          log.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="grid gap-4">
          <DownloadLink
            href={auditApi.exportUrl(filter)}
            label="Export"
            what="The records that match the search, each with its hash."
          />
          <DownloadLink
            href={auditApi.bundleUrl(scope)}
            label="Download bundle"
            what="Every hour asked with its signed markers and checkpoints: an auditor checks it with only the public key."
          />
          <DownloadLink
            href={auditApi.keyUrl()}
            label="Public key"
            what="The keys the log is signed with, to keep apart from this server."
          />
        </ul>
      </CardContent>
    </Card>
  )
}
