"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { Archive } from "lucide-react"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "@workspace/ui/components/sidebar"
import { useBuckets } from "@/hooks/use-buckets"
import { Logo } from "./logo"
import { usePermissions } from "@/hooks/use-account"
import { isCurrent, navFor, SETTINGS } from "./nav"
import { UserMenu } from "./user-menu"

const SHOWN_BUCKETS = 6

export function AppSidebar() {
  const path = usePathname()
  const { can } = usePermissions()
  const { setOpenMobile } = useSidebar()
  const { data: buckets = [] } = useBuckets()
  const close = () => setOpenMobile(false)

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              size="lg"
              render={<Link href="/dashboard" onClick={close} />}
            >
              <Logo />
              <span className="text-base font-semibold tracking-tight">
                Tembo
              </span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu className="gap-0.5">
              {navFor(can).map(({ href, label, icon: Icon }) => (
                <SidebarMenuItem key={href}>
                  <SidebarMenuButton
                    isActive={isCurrent(href, path)}
                    tooltip={label}
                    render={
                      <Link
                        href={href}
                        onClick={close}
                        aria-current={
                          isCurrent(href, path) ? "page" : undefined
                        }
                      />
                    }
                  >
                    <Icon aria-hidden="true" />
                    <span>{label}</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {buckets.length > 0 && (
          <SidebarGroup className="group-data-[collapsible=icon]:hidden">
            <SidebarGroupLabel>Newest buckets</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu className="gap-0.5">
                {buckets.slice(0, SHOWN_BUCKETS).map((b) => (
                  <SidebarMenuItem key={b.id}>
                    <SidebarMenuButton
                      isActive={path === `/buckets/${b.id}`}
                      render={
                        <Link href={`/buckets/${b.id}`} onClick={close} />
                      }
                    >
                      <Archive
                        aria-hidden="true"
                        className="text-muted-foreground"
                      />
                      <span>{b.name}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}
      </SidebarContent>

      <SidebarFooter>
        <SidebarMenu className="gap-0.5">
          <SidebarMenuItem>
            <SidebarMenuButton
              isActive={isCurrent(SETTINGS.href, path)}
              tooltip={SETTINGS.label}
              render={<Link href={SETTINGS.href} onClick={close} />}
            >
              <SETTINGS.icon aria-hidden="true" />
              <span>{SETTINGS.label}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <UserMenu />
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}
