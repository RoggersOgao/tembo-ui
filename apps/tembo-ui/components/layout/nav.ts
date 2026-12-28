import {
  Activity,
  ArchiveRestore,
  Boxes,
  CodeXml,
  Gauge,
  KeyRound,
  LayoutDashboard,
  Network,
  Repeat,
  ScrollText,
  Server,
  Settings,
  Trash2,
  type LucideIcon,
} from "lucide-react"
import type { Permission } from "@/lib/permissions"

// Each page, and what a person's role must allow for it to be shown (docs/PERMISSIONS.md)
export const NAV = [
  {
    href: "/dashboard",
    label: "Overview",
    icon: LayoutDashboard,
    permission: "buckets.view",
  },
  {
    href: "/buckets",
    label: "Buckets",
    icon: Boxes,
    permission: "buckets.view",
  },
  {
    href: "/backups",
    label: "Backups",
    icon: ArchiveRestore,
    permission: "backups.view",
  },
  {
    href: "/replication",
    label: "Replication",
    icon: Repeat,
    permission: "replication.view",
  },
  {
    href: "/deleted",
    label: "Recently deleted",
    icon: Trash2,
    permission: "files.restore",
  },
  {
    href: "/access-keys",
    label: "Access keys",
    icon: KeyRound,
    permission: "access-keys.view",
  },
  {
    href: "/developers",
    label: "Developers",
    icon: CodeXml,
    permission: "developers.view",
  },
  {
    href: "/activity",
    label: "Activity",
    icon: Activity,
    permission: "activity.view",
  },
  // The server itself: only for the people who run it
  {
    href: "/server",
    label: "Server",
    icon: Server,
    permission: "server.manage",
  },
  {
    href: "/limits",
    label: "Limits",
    icon: Gauge,
    permission: "server.manage",
  },
  {
    href: "/cluster",
    label: "Cluster",
    icon: Network,
    permission: "server.manage",
  },
  {
    href: "/audit",
    label: "Audit log",
    icon: ScrollText,
    permission: "server.manage",
  },
] as const satisfies readonly {
  href: string
  label: string
  icon: LucideIcon
  permission: Permission
}[]

/** The pages this person may open. */
export const navFor = (can: (permission: Permission) => boolean) =>
  NAV.filter((item) => can(item.permission))

/** What the page at `path` needs, or null for one anyone signed in may open (settings, for one). */
export const needsFor = (path: string): Permission | null =>
  NAV.find((item) => isCurrent(item.href, path))?.permission ?? null

export const SETTINGS = {
  href: "/settings",
  label: "Settings",
  icon: Settings,
} as const

export const isCurrent = (href: string, path: string) =>
  path === href || path.startsWith(`${href}/`)
