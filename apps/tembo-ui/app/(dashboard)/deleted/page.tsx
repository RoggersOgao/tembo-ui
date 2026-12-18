import type { Metadata } from "next";
import { RecentlyDeletedPage } from "@/components/deleted/recently-deleted";

export const metadata: Metadata = { title: "Recently deleted" };
// The layout shows a page only once it knows who is signed in, so Next has nothing to check in advance
export const instant = false;

export default function Page() {
  return <RecentlyDeletedPage />;
}
