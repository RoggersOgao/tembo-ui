import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Spinner } from "@intellisirn/auth-next/client";
import { AuthShell } from "../../components/auth-shell";
import { MagicLinkForm } from "./form";

// The token in the address must not reach other sites in the Referer header.
export const metadata: Metadata = { referrer: "no-referrer" };

async function Open({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return <MagicLinkForm token={token} />;
}

// The sign-in link email opens this page: /magic-link?token=... Used when your project turns on sign-in links.
export default function Page({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  return (
    <AuthShell footer={<Link href="/signin">Back to sign in</Link>}>
      <Suspense fallback={<Spinner />}>
        <Open searchParams={searchParams} />
      </Suspense>
    </AuthShell>
  );
}

