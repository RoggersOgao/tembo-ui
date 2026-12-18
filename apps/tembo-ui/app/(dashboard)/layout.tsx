import { Suspense } from "react";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { ShellSkeleton } from "@/components/layout/shell-skeleton";

export default function DashboardLayout({ children }: LayoutProps<"/">) {
  return (
    // The sidebar marks the current page, which is not known while the page is built in advance
    <Suspense fallback={<ShellSkeleton />}>
      <DashboardShell>{children}</DashboardShell>
    </Suspense>
  );
}
