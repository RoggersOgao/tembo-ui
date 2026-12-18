import type { Metadata } from "next";
import { Suspense } from "react";
import { Developers } from "@/components/developers/developers";
import { PageSkeleton } from "@/components/layout/shell-skeleton";
import { highlightExamples } from "@/lib/docs/highlight";

export const metadata: Metadata = { title: "Developers" };
// The layout shows a page only once it knows who is signed in, so Next has nothing to check in advance
export const instant = false;

export default async function Page() {
  const highlighted = await highlightExamples();
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Developers highlighted={highlighted} />
    </Suspense>
  );
}
