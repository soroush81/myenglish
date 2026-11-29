import {
  BookOpen,
  Headphones,
  History,
  LayoutDashboard,
  LineChart,
  MessagesSquare,
  Mic,
  Play,
  Settings,
  type LucideIcon,
} from "lucide-react";

export type NavItem = { href: string; label: string; icon: LucideIcon; mobile?: boolean };

export const NAV_ITEMS: NavItem[] = [
  { href: "/dashboard", label: "Today", icon: LayoutDashboard, mobile: true },
  { href: "/session", label: "Daily session", icon: Play },
  { href: "/speaking", label: "Speaking", icon: MessagesSquare, mobile: true },
  { href: "/listening", label: "Listening", icon: Headphones, mobile: true },
  { href: "/shadowing", label: "Shadowing", icon: Mic },
  { href: "/vocabulary", label: "Vocabulary", icon: BookOpen, mobile: true },
  { href: "/progress", label: "Progress", icon: LineChart },
  { href: "/history", label: "History", icon: History },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}
