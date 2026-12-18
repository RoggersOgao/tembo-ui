import type { Metadata } from "next";
import { AccessKeys } from "@/components/account/access-keys";

export const metadata: Metadata = { title: "Access keys" };
// The layout shows a page only once it knows who is signed in, so Next has nothing to check in advance
export const instant = false;

export default function Page() {
  return <AccessKeys />;
}
