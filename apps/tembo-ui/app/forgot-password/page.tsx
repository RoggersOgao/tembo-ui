import Link from "next/link"
import { ForgotPassword } from "@intellisirn/auth-next/client"
import { SignedOutOnly } from "@/components/signed-out-only"
import { AuthShell } from "../../components/auth-shell"

// Emails a reset link. The link opens /new-password.
export default function Page() {
  return (
    <SignedOutOnly>
      <AuthShell footer={<Link href="/signin">Back to sign in</Link>}>
        <ForgotPassword />
      </AuthShell>
    </SignedOutOnly>
  )
}
