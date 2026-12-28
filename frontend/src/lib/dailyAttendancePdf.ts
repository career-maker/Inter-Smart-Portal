/* The eSSL "Daily Attendance Report (Detailed Summary Report)" as a landscape A4 PDF.
   Positions were measured on a printout, in units of 1930 to the page width. */
export interface AttendanceRow {
  date: string; in: string; out: string; shift: string; s_in: string; s_out: string;
  minutes: number; late: number; early: number; status: string; punches: string;
}
export interface AttendanceBlock {
  id: number; code: string; name: string; department: string; rows: AttendanceRow[];
  totals: { minutes: number; present: number; leaves: number; holiday: number; absent: number; weekly_off: number };
}
export interface DailyAttendanceReport { data: AttendanceBlock[]; printed_on: string; range: string }

const two = (n: number) => String(n).padStart(2, "0");
export const duration = (m: number) => `${Math.floor(m / 60)}:${two(m % 60)}`;
export const clock = (m: number) => `${two(Math.floor(m / 60))}:${two(m % 60)}`;

export const COLUMNS = ["Att. Date", "InTime", "OutTime", "Shift", "S. InTime", "S. OutTime", "Work Dur.", "OT", "Tot. Dur.", "LateBy", "EarlyGoingBy", "Status", "Punch Records"];
/* eSSL's overtime is off for the office shift, so OT is always 00:00 and work and total duration are equal. */
export const cells = (r: AttendanceRow) => [r.date, r.in, r.out, r.shift, r.s_in, r.s_out, duration(r.minutes), "00:00", duration(r.minutes), clock(r.late), clock(r.early), r.status, r.punches];
export const totalLine = ({ totals: t }: AttendanceBlock) =>
  `Total Duration=${Math.floor(t.minutes / 60)} Hrs ${t.minutes % 60} Min , PresentDays=${t.present} , Leaves=${t.leaves} , Holiday=${t.holiday} , AbsentDays=${t.absent} , Weekly Off =${t.weekly_off}`;

const EDGES = [33, 190, 273, 377, 439, 543, 668, 793, 876, 980, 1084, 1229, 1479, 1896];
const LINE = 21.3;

async function logo(): Promise<string> {
  const blob = await (await fetch("/icon.png")).blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export async function buildDailyAttendancePdf(report: DailyAttendanceReport) {
  const [{ jsPDF }, image] = await Promise.all([import("jspdf"), logo()]);
  const pdf = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4", compress: true });
  const k = pdf.internal.pageSize.getWidth() / 1930;
  const bottom = pdf.internal.pageSize.getHeight() / k - 40;
  const text = (s: string, x: number, y: number, size = 18.5, bold = false, align: "left" | "center" | "right" = "left") => {
    pdf.setFont("helvetica", bold ? "bold" : "normal");
    pdf.setFontSize(size * k);
    pdf.text(s, x * k, y * k, { align });
  };
  const line = (x1: number, y1: number, x2: number, y2: number) => pdf.line(x1 * k, y1 * k, x2 * k, y2 * k);
  pdf.setLineWidth(2 * k);

  text("Daily Attendance Report (Detailed Summary Report)", 969, 84, 27, true, "center");
  text(report.range, 969, 154, 23, false, "center");
  pdf.addImage(image, "PNG", 152 * k, 94 * k, 144 * k, 80 * k);
  text("Company:", 46, 246, 23, true);
  text("Inter Smart", 194, 246, 23);
  text(`Printed On : ${report.printed_on}`, 1890, 245, 21, false, "right");
  line(33, 261, 1896, 261);

  let y = 325;
  let department = "";
  const newPage = () => { pdf.addPage(); pdf.setLineWidth(2 * k); y = 60; };
  const tableHead = () => {
    line(33, y, 1896, y);
    COLUMNS.forEach((c, i) => text(c, EDGES[i] + 5, y + 24, 19, true));
    EDGES.forEach((x) => line(x, y, x, y + 41));
    y += 41;
    line(33, y, 1896, y);
  };

  for (const block of report.data) {
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(18.5 * k);
    const rows = block.rows.map((r) => cells(r).map((c, i) => {
      const width = (EDGES[i + 1] - EDGES[i] - 10) * k;
      if (i !== 12) return pdf.splitTextToSize(c, width) as string[];
      // punch list: eSSL runs it together and breaks only before a bracket
      return c.split(/(?=\()/).reduce<string[]>((out, part) => {
        const last = out[out.length - 1];
        if (last !== undefined && pdf.getTextWidth(last + part) <= width) out[out.length - 1] = last + part;
        else out.push(part);
        return out;
      }, []);
    }));
    const height = (r: string[][]) => Math.max(1, ...r.map((c) => c.length)) * LINE + 14;
    if (y + 100 + height(rows[0]) + 40 > bottom) newPage();
    if (block.department !== department) {
      department = block.department;
      text("Department:", 46, y, 18.5, true);
      text(department, 194, y);
      y += 42;
    }
    text("Emp Code:", 46, y, 18.5, true);
    text(block.code, 194, y);
    text("Employee Name :", 277, y, 18.5, true);
    text(block.name, 547, y);
    y += 18;
    tableHead();
    for (const row of rows) {
      const h = height(row);
      if (y + h > bottom) { newPage(); tableHead(); }
      row.forEach((c, i) => c.forEach((s, n) => text(s, EDGES[i] + 5, y + 24 + n * LINE)));
      EDGES.forEach((x) => line(x, y, x, y + h));
      y += h;
      line(33, y, 1896, y);
    }
    text(totalLine(block), 46, y + 26, 20.8, true);
    y += 90;
  }
  return pdf;
}
