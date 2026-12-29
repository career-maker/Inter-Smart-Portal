// One name for a person's day, from a row of /reports/attendance-summary (daily_status).

export type DayGroup = "present" | "wfh" | "leave" | "other";
export interface DayRow { status?: string | null; is_late?: boolean; unapproved?: boolean; leave_type?: string | null; wfh_type?: string | null; early_departure?: boolean; short_hours?: boolean; client_meetings?: { from: string; to: string }[] }

/** Working from home wins over present, so nobody is counted twice. "other" is a day off, a day still to come or nobody checked in yet. */
export function dayGroup(d: DayRow | null | undefined): DayGroup {
  if (!d) return "other";
  if (d.status === "L") return "leave";
  if (d.wfh_type || d.status === "W") return "wfh";
  return ({ P: "present", H: "leave" } as Record<string, DayGroup>)[d.status ?? ""] ?? "other";
}

export function dayLabel(d: DayRow | null | undefined): string {
  if (!d) return "Not checked in";
  if (d.status === "P") return d.is_late ? "Late coming" : "Present";
  if (d.leave_type === "LOP" && d.status === "L") return "Leave (LOP)";
  if (d.leave_type === "LOP" && d.status === "H") return "Half day leave (LOP)";
  return ({ N: "Not checked in", U: "Upcoming", W: "WFH", L: "Leave", H: "Half day leave", OFF: "Day off" } as Record<string, string>)[d.status ?? ""] ?? "Leave";
}

/** Extra marks shown beside the status. */
export function dayNotes(d: DayRow | null | undefined): string[] {
  return [d?.client_meetings?.length && "Client meeting", d?.early_departure && "Early departure", d?.short_hours && "Below 4 hours"].filter(Boolean) as string[];
}
