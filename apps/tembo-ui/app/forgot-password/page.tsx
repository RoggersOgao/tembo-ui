import Link from "next/link";
import { ForgotPassword } from "@intellisirn/auth-next/client";
import { AuthShell } from "../../components/auth-shell";

// Emails a reset link. The link opens /new-password.
export default function Page() {
  return (
    <AuthShell footer={<Link href="/signin">Back to sign in</Link>}>
      <ForgotPassword />
    </AuthShell>
  );
}

