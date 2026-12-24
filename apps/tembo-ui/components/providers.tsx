"use client"

import type { ReactNode } from "react"
import { QueryClientProvider } from "@tanstack/react-query"
import { ThemeProvider, useTheme } from "next-themes"
import { AuthNextProvider } from "@intellisirn/auth-next/client"
import { Toaster } from "@workspace/ui/components/toast"
import { TooltipProvider } from "@workspace/ui/components/tooltip"
import { AnalyticsShell } from "./analytics-shell"
import { getQueryClient } from "@/lib/query-client"

export function Providers({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
    >
      <QueryClientProvider client={getQueryClient()}>
        <Auth>
          <TooltipProvider>
            <AnalyticsShell>
              <Toaster>{children}</Toaster>
            </AnalyticsShell>
          </TooltipProvider>
        </Auth>
      </QueryClientProvider>
    </ThemeProvider>
  )
}

/** The sign-in components follow the dashboard's theme. */
function Auth({ children }: { children: ReactNode }) {
  const { resolvedTheme } = useTheme()
  return (
    <AuthNextProvider
      appearance={{
        variables: { colorMode: resolvedTheme === "dark" ? "dark" : "light" },
      }}
    >
      {children}
    </AuthNextProvider>
  )
}
