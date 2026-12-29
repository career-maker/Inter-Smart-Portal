"use client";

import DayScene from "./DayScene";
import type { Look } from "./scene-looks";
import { NAV_GROUPS } from "@/lib/navGroups";

const SEASON: Look[] = ["winter", "winter", "spring", "spring", "spring", "summer", "summer", "summer", "autumn", "autumn", "autumn", "winter"];

/** Which paper scene and words a page gets. The longest matching path wins. */
const PLACES: [path: string, look: Look | "season", title: string][] = [
  ["/leaves", "travel", "Leaves"], ["/leaves/approvals", "travel", "Approvals"], ["/leave-balances", "travel", "Leaves"], ["/manage-leaves", "travel", "Leaves"], ["/addons/leave-policy", "travel", "Leaves"],
  ["/calendar", "season", "Calendar"], ["/holidays", "season", "Holidays"], ["/wfh", "family", "Work from home"],
  ["/project-management", "plans", "Projects"], ["/project-management/hubstaff", "athlete", "Hours"], ["/work", "plans", "Project work"], ["/pmo", "plans", "Office projects"],
  ["/attendance", "student", "Attendance"], ["/reports", "student", "Reports"], ["/progress-report", "student", "Progress"], ["/audit-logs", "student", "Administration"], ["/settings", "student", "Administration"],
  ["/employees", "family", "People"], ["/teams", "family", "People"], ["/candidates", "family", "People"], ["/community", "family", "Community"], ["/birthday-wishes", "family", "Celebrations"],
  ["/hall", "athlete", "Recognition"], ["/recognitions", "athlete", "Recognition"], ["/badges", "athlete", "Recognition"], ["/appreciation", "athlete", "Recognition"], ["/hr-performance", "athlete", "Performance"], ["/game", "garden", "A short break"],
  ["/ta", "travel", "Travel allowance"], ["/sales", "money", "Sales"], ["/accounts", "money", "Accounts"],
  ["/documents", "library", "Documents"], ["/policies", "library", "HR policies"], ["/help", "library", "Help"], ["/announcements", "journal", "Updates"], ["/customer-feedback", "journal", "Feedback"], ["/meetings", "journal", "Meetings"],
  ["/profile", "account", "My account"], ["/notifications", "account", "My account"], ["/issues", "account", "My account"], ["/addons", "garden", "Add-ons"], ["/app-downloads", "garden", "Apps"],
];
/** Pages that need the whole screen, and the dashboard, which has its own scene. */
const NONE = ["/dashboard", "/chat"];
const under = (path: string, base: string) => path === base || path.startsWith(`${base}/`);

/** The paper scene at the top of every inner page of the Planner theme. */
export function PlannerBanner({ pathname }: { pathname: string }) {
  if (NONE.some((p) => under(pathname, p))) return null;
  const hit = PLACES.filter(([p]) => under(pathname, p)).sort((a, b) => b[0].length - a[0].length)[0];
  const group = NAV_GROUPS.find((g) => g.items.some((i) => under(pathname, i.href.split("?")[0])));
  const look = hit?.[1] ?? "account", title = hit?.[2] ?? group?.label ?? "Workplace";
  return (
    <div className="dl dl-banner" aria-hidden="true">
      <DayScene still look={look === "season" ? SEASON[new Date().getMonth()] : look} phase="day" minutes={600} className="dl-banner-scene" />
      <p className="dl-display dl-banner-title">{title}</p>
    </div>
  );
}
