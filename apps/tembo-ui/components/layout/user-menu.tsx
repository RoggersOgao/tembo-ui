"use client"

import Link from "next/link"
import { ChevronsUpDown, LogOut, Settings } from "lucide-react"
import { useAuth } from "@intellisirn/auth-next/client"
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@workspace/ui/components/avatar"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@workspace/ui/components/dropdown-menu"
import { SidebarMenuButton, useSidebar } from "@workspace/ui/components/sidebar"

export function UserMenu() {
  const { user, signOut } = useAuth()
  const { isMobile, setOpenMobile } = useSidebar()
  if (!user) return null
  const name = user.name || user.email

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <SidebarMenuButton size="lg" aria-label="Your account">
            <Avatar className="size-8 rounded-lg">
              {user.image && (
                <AvatarImage src={user.image} alt="" className="rounded-lg" />
              )}
              <AvatarFallback className="rounded-lg">
                {name.charAt(0).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <span className="grid min-w-0 flex-1 text-left leading-tight">
              <span className="truncate text-sm font-medium">{name}</span>
              {user.name && (
                <span className="truncate text-xs text-muted-foreground">
                  {user.email}
                </span>
              )}
            </span>
            <ChevronsUpDown aria-hidden="true" className="ml-auto size-4" />
          </SidebarMenuButton>
        }
      />
      <DropdownMenuContent
        side={isMobile ? "top" : "right"}
        align="end"
        className="w-60"
      >
        <DropdownMenuGroup>
          <DropdownMenuLabel className="truncate">
            {user.email}
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          render={
            <Link href="/settings" onClick={() => setOpenMobile(false)} />
          }
        >
          <Settings aria-hidden="true" /> Settings
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={async () => {
            await signOut()
            // A full load, so nothing of this account stays in memory
            // eslint-disable-next-line @next/next/no-location-assign-relative-destination
            window.location.assign("/signin?reason=signed-out")
          }}
        >
          <LogOut aria-hidden="true" /> Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
