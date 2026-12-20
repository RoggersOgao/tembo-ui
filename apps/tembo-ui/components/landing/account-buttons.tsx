// components/landing/account-buttons.tsx
//
// The landing page's buttons for an account: "Open the dashboard" for someone signed in, "Sign in" and "Create an
// account" for everyone else. Asked as the dashboard asks (useAuth), so the two always agree. While that is not known
// yet, the signed-out buttons show: they are right for most visitors, and lead to the dashboard anyway when signed in.

"use client"

import Link from "next/link"
import { useAuth } from "@intellisirn/auth-next/client"
import { ArrowRight } from "lucide-react"

import { cn } from "@workspace/ui/lib/utils"

export const PRIMARY_PILL =
  "inline-flex h-10 items-center gap-1.5 rounded-full bg-foreground px-5 text-sm font-medium text-background outline-none transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
export const SECONDARY_PILL =
  "inline-flex h-10 items-center gap-1.5 rounded-full border border-border px-5 text-sm font-medium outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"

/** In the header: small. */
export function HeaderButtons() {
  const { isSignedIn } = useAuth()
  if (isSignedIn)
    return (
      <Link
        href="/dashboard"
        className={cn(PRIMARY_PILL, "h-8 px-3.5 text-[13px]")}
      >
        Dashboard
      </Link>
    )
  return (
    <>
      <Link
        href="/signin"
        className="rounded px-2 text-[13px] font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        Sign in
      </Link>
      <Link
        href="/signup"
        className={cn(PRIMARY_PILL, "h-8 px-3.5 text-[13px]")}
      >
        Create an account
      </Link>
    </>
  )
}

/** Under the headline, and in the closing call. */
export function MainButtons({
  second,
}: {
  second: { href: string; label: string }
}) {
  const { isSignedIn } = useAuth()
  return (
    <div className="flex flex-wrap items-center justify-center gap-3">
      <Link
        href={isSignedIn ? "/dashboard" : "/signup"}
        className={PRIMARY_PILL}
      >
        {isSignedIn ? "Open the dashboard" : "Create an account"}
        <ArrowRight aria-hidden="true" className="size-4" />
      </Link>
      <Link href={second.href} className={SECONDARY_PILL}>
        {second.label}
      </Link>
    </div>
  )
}
