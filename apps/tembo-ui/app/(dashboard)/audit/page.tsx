import type { Metadata } from "next"
import { AuditLogPage } from "@/components/audit/audit-log"

export const metadata: Metadata = { title: "Audit log" }
// The layout shows a page only once it knows who is signed in, so Next has nothing to check in advance
export const instant = false

export default function Page() {
  return <AuditLogPage />
}
