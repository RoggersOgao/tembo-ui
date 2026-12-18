import type { Metadata } from "next";
import { ReplicationPage } from "@/components/replication/replication-page";

export const metadata: Metadata = { title: "Replication" };
// The layout shows a page only once it knows who is signed in, so Next has nothing to check in advance
export const instant = false;

export default function Page() {
  return <ReplicationPage />;
}
