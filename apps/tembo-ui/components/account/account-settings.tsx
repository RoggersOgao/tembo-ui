"use client"

import { Monitor, Moon, Sun } from "lucide-react"
import { useTheme } from "next-themes"
import {
  DeleteAccount,
  DevicesList,
  ExportData,
  SessionsList,
  TwoFactorSetup,
  useAuth,
} from "@intellisirn/auth-next/client"
import { useCan } from "@/hooks/use-account"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card"
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@workspace/ui/components/toggle-group"
import { PageHeader } from "@/components/layout/page-header"
import { MyUsage } from "@/components/limits/my-usage"
import { ProfilePicture } from "./profile-picture"
import { ServerSettings } from "./server-settings"

const THEMES = [
  { value: "system", label: "System", icon: Monitor },
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
] as const

export function AccountSettings() {
  const { user, refreshUser } = useAuth()
  const canEncrypt = useCan("encryption.manage")
  const { theme = "system", setTheme } = useTheme()
  return (
    <>
      <PageHeader
        title="Settings"
        description="Your account and how you sign in."
      />
      <div className="grid items-start gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Account</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-4 sm:grid-cols-2">
              <div>
                <dt className="text-muted-foreground">Name</dt>
                <dd className="mt-1 font-medium">{user?.name || "Not set"}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Email</dt>
                <dd className="mt-1 font-medium break-all">{user?.email}</dd>
              </div>
            </dl>
          </CardContent>
        </Card>
        <ProfilePicture />
        <MyUsage />
        <Card>
          <CardHeader>
            <CardTitle>Appearance</CardTitle>
            <CardDescription>System follows your device.</CardDescription>
          </CardHeader>
          <CardContent>
            <ToggleGroup
              variant="outline"
              value={[theme]}
              onValueChange={(next) => next[0] && setTheme(String(next[0]))}
              aria-label="Theme"
            >
              {THEMES.map(({ value, label, icon: Icon }) => (
                <ToggleGroupItem key={value} value={value} className="px-3">
                  <Icon aria-hidden="true" /> {label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </CardContent>
        </Card>
        <TwoFactorSetup onEnabled={() => void refreshUser()} />
        <SessionsList />
        <DevicesList />
        <ExportData />
        {/* KMS keys: for a role that manages encryption */}
        {canEncrypt && <ServerSettings />}
        <section aria-labelledby="delete-account-note" className="grid gap-2">
          <p id="delete-account-note" className="text-sm text-muted-foreground">
            Deleting your account also deletes everything you keep here: every
            bucket and file, older versions, backups and access keys. Files
            under a retention lock stay until the lock runs out. This cannot be
            undone.
          </p>
          {/* A full page load, so nothing of the signed-in session is left in memory */}
          {/* eslint-disable-next-line @next/next/no-location-assign-relative-destination */}
          <DeleteAccount
            onDeleted={() =>
              window.location.assign("/signin?reason=account-deleted")
            }
          />
        </section>
      </div>
    </>
  )
}
