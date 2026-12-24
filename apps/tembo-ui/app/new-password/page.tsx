import { Suspense } from "react"
import Link from "next/link"
import { ResetPassword, Spinner } from "@intellisirn/auth-next/client"
import { AuthShell } from "../../components/auth-shell"

// Reading searchParams makes the page dynamic by itself. It is inside <Suspense> so the page also works with
// Next's cacheComponents, which does not allow the `dynamic` setting.
async function Reset({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>
}) {
  const { token } = await searchParams
  return <ResetPassword token={token} />
}

// The password-reset email links here: /new-password?token=...
export default function Page({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>
}) {
  return (
    <AuthShell footer={<Link href="/signin">Back to sign in</Link>}>
      <Suspense fallback={<Spinner />}>
        <Reset searchParams={searchParams} />
      </Suspense>
    </AuthShell>
  )
}
