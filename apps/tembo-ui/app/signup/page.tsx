import Link from "next/link"
import { SignedOutOnly } from "@/components/signed-out-only"
import { AuthShell } from "../../components/auth-shell"
import { SignUpForm } from "./form"

// Renders the "signup" flow from your configurator project. If your project requires email
// verification it shows "Check your email" with a resend button.
export default function Page() {
  return (
    <SignedOutOnly>
      <AuthShell
        footer={
          <p>
            Already have an account? <Link href="/signin">Sign in</Link>
          </p>
        }
      >
        <SignUpForm />
      </AuthShell>
    </SignedOutOnly>
  )
}
