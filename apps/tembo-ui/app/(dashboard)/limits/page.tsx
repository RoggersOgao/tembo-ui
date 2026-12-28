import type { Metadata } from "next"
import { LimitsPage } from "@/components/limits/limits-page"

export const metadata: Metadata = { title: "Limits" }
// The layout shows a page only once it knows who is signed in, so Next has nothing to check in advance
export const instant = false

export default function Page() {
  return <LimitsPage />
}
