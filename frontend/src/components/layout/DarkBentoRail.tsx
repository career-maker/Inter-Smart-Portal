import Link from "next/link";
import {
  Award, BookOpen, Briefcase, CalendarDays, CalendarOff, CircleHelp, Clock, Download, FolderKanban, Handshake, Headphones, Home, LineChart, LogOut,
  MessageSquare, Palette, Puzzle, ScrollText, Settings, Star, Target, UserRound, Users, Video, Wallet, Laptop, type LucideIcon,
} from "lucide-react";

/** Line icons for the menu (by group id, or address for single links): this theme has no 3D pictures in its menu. */
export const DARK_BENTO_ICONS: Record<string, LucideIcon> = {
  "/dashboard": Home, "/help": CircleHelp, leaves: CalendarOff, wfh: Laptop, "client-meetings": Handshake, "project-management": FolderKanban,
  addons: Puzzle, "app-downloads": Download, "knowledge-hub": BookOpen, ta: Briefcase, "hr-services": Headphones, people: Users, "my-account": UserRound,
  sales: Target, work: ScrollText, appreciation: Award, hr_performance: LineChart, customer_feedback: Star, meetings: Video, pmo: FolderKanban,
  accounts: Wallet, admin: Settings,
};

const LINKS = [
  { href: "/dashboard", label: "Home", icon: Home },
  { href: "/chat", label: "Chat", icon: MessageSquare },
  { href: "/attendance", label: "Attendance", icon: Clock },
  { href: "/calendar", label: "Calendar", icon: CalendarDays },
];

/** Dark Bento theme: the narrow icon rail beside the open side menu. */
export function DarkBentoRail({ pathname, onTheme, onLogout }: { pathname: string; onTheme: () => void; onLogout: () => void }) {
  return (
    <div className="db-rail" role="group" aria-label="Shortcuts">
      {/* eslint-disable-next-line @next/next/no-img-element -- the company's own small icon */}
      <span className="db-rail-logo"><img src="/icon.png" alt="" /></span>
      <i aria-hidden="true" />
      {LINKS.map(({ href, label, icon: Icon }) => (
        <Link key={href} href={href} aria-label={label} title={label} aria-current={pathname === href ? "page" : undefined}><Icon aria-hidden="true" /></Link>
      ))}
      <span className="flex-1" />
      <button type="button" onClick={onTheme} aria-label="Change theme" title="Change theme"><Palette aria-hidden="true" /></button>
      <i aria-hidden="true" />
      <button type="button" onClick={onLogout} aria-label="Logout" title="Logout"><LogOut aria-hidden="true" /></button>
    </div>
  );
}
