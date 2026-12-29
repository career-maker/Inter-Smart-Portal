// One name for a person's day, from a row of /reports/attendance-summary (daily_status).

export type DayGroup = "present" | "wfh" | "absent" | "leave" | "other";
export interface DayRow { status?: string | null; is_late?: boolean; wfh_type?: string | null }

/** Working from home wins over present, so nobody is counted twice. "other" is a day off or a day still to come. */
export function dayGroup(d: DayRow | null | undefined): DayGroup {
  if (!d) return "absent";
  if (d.status === "L") return "leave";
  if (d.wfh_type || d.status === "W") return "wfh";
  return ({ P: "present", A: "absent", H: "leave" } as Record<string, DayGroup>)[d.status ?? ""] ?? "other";
}

export function dayLabel(d: DayRow | null | undefined): string {
  if (!d) return "Absent";
  if (d.status === "P") return d.is_late ? "Late" : "Present";
  return ({ A: "Absent", U: "Upcoming", W: "WFH", L: "Leave", H: "Half day leave", OFF: "Day off" } as Record<string, string>)[d.status ?? ""] ?? "Leave";
}
