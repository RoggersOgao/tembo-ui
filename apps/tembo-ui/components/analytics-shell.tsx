"use client"

import { Suspense, useMemo, type ReactNode } from "react"
import { useTheme } from "next-themes"
import { generateSessionId, SESSION_STORAGE_KEYS } from "@repo/analytics"
import {
  AnalyticsInitializer,
  AnalyticsProvider,
  ConsentBanner,
} from "@repo/analytics/react"

// Same origin: next.config.ts passes /api/analytics and /api/consent on to the API
const CONSENT = "/api/consent"

function sessionId(): string {
  // A visit only has a session in a browser. Pages built in advance have none, and must not read the clock.
  if (typeof sessionStorage === "undefined") return ""
  const existing = sessionStorage.getItem(SESSION_STORAGE_KEYS.SESSION_ID)
  if (existing) return existing
  const fresh = generateSessionId()
  sessionStorage.setItem(SESSION_STORAGE_KEYS.SESSION_ID, fresh)
  sessionStorage.setItem(SESSION_STORAGE_KEYS.SESSION_START, String(Date.now()))
  return fresh
}

/** How the dashboard is used. Nothing is recorded until the visitor agrees. */
export function AnalyticsShell({ children }: { children: ReactNode }) {
  const { resolvedTheme } = useTheme()
  const id = useMemo(() => sessionId(), [])
  const config = useMemo(
    () => ({
      apiBaseUrl: typeof window === "undefined" ? "" : window.location.origin,
      sessionId: id,
      consent: {
        required: ["analytics" as const],
        defaults: {
          analytics: false,
          marketing: false,
          personalization: false,
        },
        consentEndpoint: CONSENT,
        storeRemotely: true,
      },
    }),
    [id]
  )
  return (
    <AnalyticsProvider config={config}>
      {/* It reads the address, which is not known while pages are built in advance */}
      <Suspense fallback={null}>
        <AnalyticsInitializer />
      </Suspense>
      {children}
      <ConsentBanner
        position="bottom"
        theme={resolvedTheme === "dark" ? "dark" : "light"}
        sessionId={id}
        consentEndpoint={CONSENT}
        storeRemotely
      />
    </AnalyticsProvider>
  )
}
