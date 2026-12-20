import type { Metadata } from "next";
import { Overview } from "@/components/overview/overview";

export const metadata: Metadata = { title: "Overview" };
// The layout shows a page only once it knows who is signed in, so Next has nothing to check in advance
export const instant = false;

export default function Page() {
  return <Overview />;
}
