"use client"

import type { ReactNode } from "react"
import { useCan } from "@/hooks/use-account"
import type { Permission } from "@/lib/permissions"

/**
 * Shows its children only to someone whose role allows `permission`, and nothing while that is not known yet, so
 * nobody sees a button that would only tell them no. The server checks again whatever is pressed.
 */
export function Can({
  permission,
  children,
  fallback = null,
}: {
  permission: Permission
  children: ReactNode
  fallback?: ReactNode
}) {
  return <>{useCan(permission) ? children : fallback}</>
}

/**
 * A form the person may read but perhaps not change: without `permission` every field and button in it is turned off.
 * Pair it with `<SaveOr>` for its save button.
 */
export function Editable({
  permission,
  children,
}: {
  permission: Permission
  children: ReactNode
}) {
  return (
    <fieldset disabled={!useCan(permission)} className="contents">
      {children}
    </fieldset>
  )
}

/** The save button, or, for a role that cannot change this, a line saying so in its place. */
export function SaveOr({
  permission,
  children,
}: {
  permission: Permission
  children: ReactNode
}) {
  return (
    <Can
      permission={permission}
      fallback={
        <p className="text-sm text-muted-foreground">
          Your role can&apos;t change this.
        </p>
      }
    >
      {children}
    </Can>
  )
}
