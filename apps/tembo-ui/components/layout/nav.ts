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
  { href: "/server", label: "Server", icon: Server },
] as const;
export const SETTINGS = { href: "/settings", label: "Settings", icon: Settings } as const;

export const isCurrent = (href: string, path: string) => (href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`));
