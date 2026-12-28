"use client";

import { useState } from "react";
import { format } from "date-fns";
import { Download, FileText } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SelectCompat } from "@/components/ui/SelectCompat";
import api from "@/services/api";
import { buildDailyAttendancePdf, cells, COLUMNS, totalLine, type DailyAttendanceReport } from "@/lib/dailyAttendancePdf";

/** Admin: the eSSL style Daily Attendance Report for a chosen date or range, on screen and as a PDF. */
export function DailyAttendanceReportModal({ isOpen, onClose, employees }: {
  isOpen: boolean;
  onClose: () => void;
  employees: { id: number; first_name: string; last_name: string; employee_code?: string | null }[];
}) {
  const today = format(new Date(), "yyyy-MM-dd");
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [employee, setEmployee] = useState("");
  const [report, setReport] = useState<(DailyAttendanceReport & { file: string }) | null>(null);
  const [busy, setBusy] = useState<"load" | "pdf" | null>(null);
  const [error, setError] = useState("");

  const generate = async () => {
    setBusy("load");
    setError("");
    try {
      const res = await api.get("/reports/daily-attendance", { params: { start_date: from, end_date: to }, timeout: 120000 });
      setReport({ ...res.data, file: from === to ? from : `${from}_to_${to}` });
    } catch (e: any) {
      setReport(null);
      setError(e?.response?.data?.message || "The report could not be loaded. Try again.");
    } finally {
      setBusy(null);
    }
  };

  const shown = report && { ...report, data: employee ? report.data.filter((b) => String(b.id) === employee) : report.data };

  const download = async () => {
    if (!shown || !report) return;
    setBusy("pdf");
    setError("");
    try {
      (await buildDailyAttendancePdf(shown)).save(`Daily-Attendance-Report-${report.file}.pdf`);
    } catch (e) {
      console.error("Daily attendance PDF failed", e);
      setError("The PDF could not be created. Try again.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-none gap-0 sm:max-w-[min(960px,94vw)]">
        <DialogHeader>
          <DialogTitle>Daily Attendance Report</DialogTitle>
          <DialogDescription>Choose who and which date, or a range of up to 31 days</DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-2 gap-x-3 gap-y-4 md:grid-cols-[minmax(0,1fr)_160px_160px]">
          <div className="col-span-2 min-w-0 space-y-1.5 md:col-span-1">
            <Label htmlFor="dar-emp">Employee</Label>
            <SelectCompat id="dar-emp" value={employee} onChange={(e) => setEmployee(e.target.value)} className="w-full">
              <option value="">All employees</option>
              {[...employees].sort((a, b) => a.first_name.localeCompare(b.first_name)).map((e) => (
                <option key={e.id} value={String(e.id)}>{`${e.first_name} ${e.last_name || ""}`.trim() + (e.employee_code ? ` (${e.employee_code})` : "")}</option>
              ))}
            </SelectCompat>
          </div>
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor="dar-from">From</Label>
            <Input id="dar-from" type="date" value={from} max={today} className="w-full"
              onChange={(e) => { setFrom(e.target.value); if (!to || e.target.value > to || from === to) setTo(e.target.value); }} />
          </div>
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor="dar-to">To</Label>
            <Input id="dar-to" type="date" value={to} min={from} max={today} className="w-full" onChange={(e) => setTo(e.target.value)} />
          </div>
        </div>
        <div className="my-4 flex flex-wrap gap-2">
          <Button onClick={generate} disabled={!from || !to || busy !== null}>
            {busy !== "load" && <FileText className="h-4 w-4" />} Generate
          </Button>
          {report && (
            <Button variant="outline" onClick={download} disabled={busy !== null || !shown?.data.length}>
              {busy !== "pdf" && <Download className="h-4 w-4" />} Download PDF
            </Button>
          )}
        </div>
        {error && <p role="alert" className="mb-4 text-sm font-medium text-red-700">{error}</p>}

        {/* The sheet keeps its printed look in every theme. */}
        {shown && (
          <div className="essl-sheet min-h-[320px] flex-1 overflow-auto border border-slate-300" tabIndex={0} aria-label="Report preview">
            <div className="essl-page">
              <img src="/icon.png" alt="" className="essl-logo" />
              <p className="essl-title">Daily Attendance Report (Detailed Summary Report)</p>
              <p className="essl-range">{shown.range}</p>
              <div className="essl-company"><span><b>Company:</b> Inter Smart</span><span>Printed On : {shown.printed_on}</span></div>
              {shown.data.length === 0 && <p>No active employee found for this choice</p>}
              {shown.data.map((b, i) => (
                <section key={b.id}>
                  {b.department !== shown.data[i - 1]?.department && <p className="essl-line"><b>Department:</b>{b.department}</p>}
                  <p className="essl-line"><b>Emp Code:</b>{b.code}<b className="essl-name">Employee Name :</b>{b.name}</p>
                  <table>
                    <thead><tr data-custom="">{COLUMNS.map((c) => <th key={c} scope="col">{c}</th>)}</tr></thead>
                    <tbody>{b.rows.map((r) => <tr key={r.date}>{cells(r).map((c, n) => <td key={n}>{n === 12 ? c.replace(/\(/g, "\u200b(") : c}</td>)}</tr>)}</tbody>
                  </table>
                  <p className="essl-total">{totalLine(b)}</p>
                </section>
              ))}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
