import { Activity, ArchiveRestore, Boxes, CodeXml, KeyRound, LayoutDashboard, Repeat, Server, Settings, Trash2 } from "lucide-react";

export const NAV = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/buckets", label: "Buckets", icon: Boxes },
  { href: "/backups", label: "Backups", icon: ArchiveRestore },
  { href: "/replication", label: "Replication", icon: Repeat },
  { href: "/deleted", label: "Recently deleted", icon: Trash2 },
  { href: "/access-keys", label: "Access keys", icon: KeyRound },
  { href: "/developers", label: "Developers", icon: CodeXml },
  { href: "/activity", label: "Activity", icon: Activity },
  // The server itself: only for the people who run it (the project's super admins)
  { href: "/server", label: "Server", icon: Server, adminOnly: true },
] as const;
/** What this person may open: the admin-only pages only for admins. */
export const navFor = (admin: boolean) => NAV.filter((item) => admin || !("adminOnly" in item && item.adminOnly));

export const SETTINGS = { href: "/settings", label: "Settings", icon: Settings } as const;

export const isCurrent = (href: string, path: string) => (href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`));
