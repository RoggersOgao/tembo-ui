"use client";

import { useEffect, type ReactNode } from "react";
import { useAuth } from "@intellisirn/auth-next/client";
import { goOnInstead } from "@/lib/after-sign-in";

/**
 * The pages for people who are not signed in (sign in, sign up, forgot password). Someone already signed in goes on to
 * where they were headed (`?next=`), or the overview, without seeing the form. Checked as the dashboard checks it
 * (`DashboardShell`), so the two never disagree and send a person back and forth. When the sign-in service does not
 * answer, the form shows: signing in again is what helps then.
 */
export function SignedOutOnly({ children }: { children: ReactNode }) {
  const { isLoading, isSignedIn } = useAuth();
  useEffect(() => {
    if (isSignedIn) goOnInstead();
  }, [isSignedIn]);

  // Nothing while it is not known, then nothing while leaving: no form that flashes and goes
  if (isLoading || isSignedIn) return null;
  return <>{children}</>;
}
