import type { Metadata } from "next";
import { Suspense } from "react";
import { BucketPage } from "@/components/buckets/bucket-page";
import { PageSkeleton } from "@/components/layout/shell-skeleton";

export const metadata: Metadata = { title: "Bucket" };
// The layout shows a page only once it knows who is signed in, so Next has nothing to check in advance
export const instant = false;

export default function Page({ params }: PageProps<"/buckets/[bucketId]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      {params.then(({ bucketId }) => (
        <BucketPage key={bucketId} id={bucketId} />
      ))}
    </Suspense>
  );
}
