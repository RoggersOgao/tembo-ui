"use client";

import { SignIn } from "@intellisirn/auth-next/client";
import { goOn } from "@/lib/after-sign-in";

// Where to go once signed in. A full page load, so the server sees the new session.
export function SignInForm() {
  return <SignIn flowSlug="signin" onSuccess={goOn} />;
}

