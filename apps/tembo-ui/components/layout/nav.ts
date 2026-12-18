import { Activity, Boxes, CodeXml, KeyRound, LayoutDashboard, Server, Settings } from "lucide-react";

export const NAV = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/buckets", label: "Buckets", icon: Boxes },
  { href: "/access-keys", label: "Access keys", icon: KeyRound },
  { href: "/developers", label: "Developers", icon: CodeXml },
  { href: "/activity", label: "Activity", icon: Activity },
  { href: "/server", label: "Server", icon: Server },
] as const;
export const SETTINGS = { href: "/settings", label: "Settings", icon: Settings } as const;

export const isCurrent = (href: string, path: string) => (href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`));
