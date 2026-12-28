import type { Metadata } from "next"
import { ClusterPage } from "@/components/cluster/cluster-page"

export const metadata: Metadata = { title: "Cluster" }
// The layout shows a page only once it knows who is signed in, so Next has nothing to check in advance
export const instant = false

export default function Page() {
  return <ClusterPage />
}
