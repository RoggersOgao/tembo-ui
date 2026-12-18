import { Suspense } from "react";
import Link from "next/link";
import { VerifyEmail, Spinner } from "@intellisirn/auth-next/client";
import { AuthShell } from "../../components/auth-shell";

// Reading searchParams makes the page dynamic by itself. It is inside <Suspense> so the page also works with
// Next's cacheComponents, which does not allow the `dynamic` setting.
async function Verify({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  return <VerifyEmail token={token} />;
}

// The verification email links here: /new-verification?token=...
export default function Page({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  return (
    <AuthShell footer={<Link href="/signin">Continue to sign in</Link>}>
      <Suspense fallback={<Spinner />}>
        <Verify searchParams={searchParams} />
      </Suspense>
    </AuthShell>
  );
}

