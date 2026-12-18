import type { Metadata } from "next";
import { Suspense } from "react";
import { ActivityLog } from "@/components/account/activity-log";
import { PageSkeleton } from "@/components/layout/shell-skeleton";

export const metadata: Metadata = { title: "Activity" };
// The layout shows a page only once it knows who is signed in, so Next has nothing to check in advance
export const instant = false;

export default function Page() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ActivityLog />
    </Suspense>
  );
}
