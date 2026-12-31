/* Late comers report: rows from GET /reports/attendance-summary, as text and as a portrait A4 PDF. */
export interface LateRow { date: string; code: string; name: string; department: string; arrival: string; minutes: number }
export interface LateReport { from: string; to: string; limit: string; rows: LateRow[] }
export type Period = "day" | "week" | "month" | "custom";

const two = (n: number) => String(n).padStart(2, "0");
const iso = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
const parse = (day: string) => new Date(`${day}T00:00:00`);

/** First and last day of the period around `day`; a week runs Monday to Sunday. Never goes past `today`. */
export function periodRange(period: "day" | "week" | "month", day: string, today: string): [string, string] {
  const from = parse(day);
  const to = parse(day);
  if (period === "week") {
    from.setDate(from.getDate() - ((from.getDay() + 6) % 7));
    to.setTime(from.getTime());
    to.setDate(to.getDate() + 6);
  } else if (period === "month") {
    from.setDate(1);
    to.setMonth(to.getMonth() + 1, 0);
  }
  return [iso(from), iso(to) > today ? today : iso(to)];
}

interface SummaryDay { date: string; is_late: boolean; late_arrival?: string | null; late_minutes?: number | null }
interface SummaryEmployee {
  employee_code?: string | null; first_name?: string | null; last_name?: string | null;
  team?: { name?: string | null } | null; daily_status?: SummaryDay[];
}

/** Late days only, by date, then the latest arrival first. */
export function lateRows(employees: SummaryEmployee[]): LateRow[] {
  return employees
    .flatMap((e) => (e.daily_status || []).filter((d) => d.is_late && d.late_arrival).map((d) => ({
      date: d.date, code: e.employee_code || "", name: `${e.first_name || ""} ${e.last_name || ""}`.trim(),
      department: e.team?.name || "", arrival: d.late_arrival || "", minutes: d.late_minutes || 0,
    })))
    .sort((a, b) => a.date.localeCompare(b.date) || b.minutes - a.minutes || a.name.localeCompare(b.name));
}

export const lateBy = (m: number) =>
  m < 1 ? "under 1 min" : [m >= 60 ? `${Math.floor(m / 60)} hr` : "", m % 60 ? `${m % 60} min` : ""].filter(Boolean).join(" ");
export const time12 = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return `${two(h % 12 || 12)}:${two(m)} ${h < 12 ? "AM" : "PM"}`;
};
export const dayText = (day: string) =>
  parse(day).toLocaleDateString("en-GB", { weekday: "short", day: "2-digit", month: "short", year: "numeric" });
export const rangeText = (r: LateReport) => (r.from === r.to ? dayText(r.from) : `${dayText(r.from)} to ${dayText(r.to)}`);
export const totalText = ({ rows }: LateReport) => {
  const people = new Set(rows.map((r) => `${r.code}|${r.name}`)).size;
  return `${people} ${people === 1 ? "employee" : "employees"}, ${rows.length} late ${rows.length === 1 ? "arrival" : "arrivals"}`;
};
export const noteText = (r: LateReport) =>
  `Late after ${time12(r.limit)} (02:30 PM after a morning leave). Arrivals counted as LOP are not listed.`;

export function lateComersText(r: LateReport): string {
  const lines = ["Late Comers Report", rangeText(r), totalText(r)];
  let date = "";
  let n = 0;
  for (const row of r.rows) {
    if (row.date !== date) {
      date = row.date;
      n = 0;
      lines.push("");
      if (r.from !== r.to) lines.push(dayText(date));
    }
    lines.push(`${++n}. ${row.name}${row.code ? ` (${row.code})` : ""} - ${time12(row.arrival)} - late by ${lateBy(row.minutes)}`);
  }
  return [...lines, "", noteText(r)].join("\n");
}

export const LATE_COLUMNS = ["Date", "Code", "Employee", "Department", "Arrival", "Late by"];
export const lateCells = (r: LateRow) => [dayText(r.date), r.code, r.name, r.department, time12(r.arrival), lateBy(r.minutes)];

export async function buildLateComersPdf(r: LateReport) {
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ unit: "pt", format: "a4", compress: true });
  const X = [40, 130, 180, 320, 430, 490, 555];
  const bottom = pdf.internal.pageSize.getHeight() - 45;
  const font = (size: number, bold = false) => { pdf.setFont("helvetica", bold ? "bold" : "normal"); pdf.setFontSize(size); };
  pdf.setLineWidth(0.5);
  pdf.setDrawColor(190);

  font(15, true);
  pdf.text("Late Comers Report", 40, 50);
  font(10);
  pdf.text("Inter Smart", 555, 50, { align: "right" });
  pdf.text(rangeText(r), 40, 68);
  pdf.text(totalText(r), 555, 68, { align: "right" });
  font(8);
  pdf.text(noteText(r), 40, 83);

  let y = 95;
  const head = () => {
    pdf.setFillColor(236, 236, 236);
    pdf.rect(40, y, 515, 20, "FD");
    font(9, true);
    LATE_COLUMNS.forEach((c, i) => pdf.text(c, X[i] + 4, y + 13));
    y += 20;
    font(9);
  };
  head();
  for (const row of r.rows) {
    const cols = lateCells(row).map((c, i) => pdf.splitTextToSize(c, X[i + 1] - X[i] - 8) as string[]);
    const h = Math.max(...cols.map((c) => c.length)) * 11 + 8;
    if (y + h > bottom) { pdf.addPage(); pdf.setLineWidth(0.5); pdf.setDrawColor(190); y = 40; head(); }
    cols.forEach((c, i) => pdf.text(c, X[i] + 4, y + 13));
    y += h;
    pdf.line(40, y, 555, y);
  }
  const pages = pdf.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    pdf.setPage(p);
    font(8);
    pdf.text(`Page ${p} of ${pages}`, 555, bottom + 20, { align: "right" });
  }
  return pdf;
}
