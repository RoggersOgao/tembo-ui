"use client";

import { SignUp } from "@intellisirn/auth-next/client";
import { goOn } from "@/lib/after-sign-in";

// Where to go once signed up (when the project requires email verification, "Check your email" is shown instead). A full page load, so the server sees the new session.
export function SignUpForm() {
  return <SignUp flowSlug="signup" onSuccess={goOn} />;
}

