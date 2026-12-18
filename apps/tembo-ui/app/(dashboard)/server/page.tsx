import type { Metadata } from "next";
import { ServerHealthPage } from "@/components/server/server-health";

export const metadata: Metadata = { title: "Server" };
// The layout shows a page only once it knows who is signed in, so Next has nothing to check in advance
export const instant = false;

export default function Page() {
  return <ServerHealthPage />;
}
