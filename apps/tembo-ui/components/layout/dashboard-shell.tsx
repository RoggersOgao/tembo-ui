"use client"

import { useEffect, type ReactNode } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useAuth } from "@intellisirn/auth-next/client"
import { Button } from "@workspace/ui/components/button"
import { Separator } from "@workspace/ui/components/separator"
import {
  SidebarInset,
  SidebarProvider,
  SidebarTrigger,
} from "@workspace/ui/components/sidebar"
import { Can } from "@/components/common/can"
import { UploadsButton } from "@/components/uploads/upload-panel"
import { usePermissions } from "@/hooks/use-account"
import { useLiveUpdates } from "@/hooks/use-live-updates"
import { toSignIn } from "@/lib/api/client"
import { useUiStore } from "@/stores/ui-store"
import { AppSidebar } from "./app-sidebar"
import { CommandMenu } from "./command-menu"
import { navFor, needsFor, SETTINGS } from "./nav"
import { Notifications } from "./notifications"
import { ShellSkeleton } from "./shell-skeleton"
import { ThemeToggle } from "./theme-toggle"

/**
 * What surrounds every signed-in page. The session is checked here and not on the server: a session that only needs
 * renewing looks like none there, and would send a signed-in person to the sign-in page. Nothing is protected by this
 * check: every request for data is checked by the API.
 */
export function DashboardShell({ children }: { children: ReactNode }) {
  const { isLoading, isSignedIn, error, refreshUser } = useAuth()
  const signedOut = !isLoading && !isSignedIn && !error
  useEffect(() => {
    if (signedOut) toSignIn()
  }, [signedOut])

  if (isSignedIn) return <Shell>{children}</Shell>
  if (error && !isLoading) {
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6 text-center">
        <p className="font-medium">We could not check who is signed in</p>
        <p className="max-w-sm text-sm text-muted-foreground">
          The sign-in service is not responding. Your files are safe.
        </p>
        <div className="flex gap-2">
          <Button onClick={() => void refreshUser()}>Try again</Button>
          <Button variant="outline" onClick={toSignIn}>
            Go to sign in
          </Button>
        </div>
      </main>
    )
  }
  return <ShellSkeleton />
}

function Shell({ children }: { children: ReactNode }) {
  const { sidebarOpen, setSidebarOpen } = useUiStore()
  useLiveUpdates()
  return (
    <SidebarProvider open={sidebarOpen} onOpenChange={setSidebarOpen}>
      <AppSidebar />
      <SidebarInset className="min-w-0">
        <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b bg-background/90 px-4 backdrop-blur">
          <SidebarTrigger className="-ml-1" />
          <Separator
            orientation="vertical"
            className="mr-1 data-vertical:h-5 data-vertical:self-center"
          />
          <CommandMenu />
          <div className="ml-auto flex items-center gap-1">
            <Can permission="files.upload">
              <UploadsButton />
            </Can>
            <ThemeToggle />
            <Notifications />
          </div>
        </header>
        {/* As Cloudflare's dashboard does: on a large screen the page keeps a readable width, centred */}
        <div className="mx-auto flex w-full max-w-[1600px] min-w-0 flex-1 flex-col gap-6 p-4 sm:p-6 lg:px-8">
          <Allowed>{children}</Allowed>
        </div>
      </SidebarInset>
    </SidebarProvider>
  )
}

/**
 * The page, if the person's role lets them open it. Opened by its address without that, it says so and offers the
 * first page they may use, rather than a page whose every request is refused. Nothing shows while it is not known.
 */
function Allowed({ children }: { children: ReactNode }) {
  const path = usePathname()
  const { known, can } = usePermissions()
  const needs = needsFor(path)
  if (!needs || can(needs)) return <>{children}</>
  if (!known) return null
  const next = navFor(can)[0] ?? SETTINGS
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-3 py-24 text-center">
      <p className="font-medium">You don&apos;t have access to this page</p>
      <p className="max-w-sm text-sm text-muted-foreground">
        Your role does not include it. Ask whoever runs this server if you need
        it.
      </p>
      <Button variant="outline" render={<Link href={next.href} />}>
        Go to {next.label}
      </Button>
    </main>
  )
}
