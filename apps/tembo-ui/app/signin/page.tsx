import Link from "next/link"
import { SignedOutOnly } from "@/components/signed-out-only"
import { AuthShell } from "../../components/auth-shell"
import { SignInForm } from "./form"

// Renders the "signin" flow from your configurator project. Handles the authenticator code
// and the new-device code when your project's policies ask for them.
export default function Page() {
  return (
    <SignedOutOnly>
      <AuthShell
        footer={
          <>
            <Link href="/forgot-password">Forgot password?</Link>
            <Link href="/signup">Create an account</Link>
          </>
        }
      >
        <SignInForm />
      </AuthShell>
    </SignedOutOnly>
  )
}
