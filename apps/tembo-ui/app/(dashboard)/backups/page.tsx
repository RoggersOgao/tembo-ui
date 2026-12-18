import type { Metadata } from "next";
import { BackupsPage } from "@/components/backups/backups-page";

export const metadata: Metadata = { title: "Backups" };
// The layout shows a page only once it knows who is signed in, so Next has nothing to check in advance
export const instant = false;

export default function Page() {
  return <BackupsPage />;
}
