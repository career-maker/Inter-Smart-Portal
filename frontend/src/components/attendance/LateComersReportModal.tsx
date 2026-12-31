"use client";

import { useState } from "react";
import { format } from "date-fns";
import { Check, Copy, Download, FileText } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SelectCompat } from "@/components/ui/SelectCompat";
import api from "@/services/api";
import {
  buildLateComersPdf, LATE_COLUMNS, lateCells, lateComersText, lateRows, noteText, periodRange, rangeText, totalText,
  type LateReport, type Period,
} from "@/lib/lateComers";

/** Super Admin: who came late, when and by how much, for a day, week, month or range; as a PDF or copied text. */
export function LateComersReportModal({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const today = format(new Date(), "yyyy-MM-dd");
  const [period, setPeriod] = useState<Period>("day");
  const [day, setDay] = useState(today);
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [report, setReport] = useState<LateReport | null>(null);
  const [busy, setBusy] = useState<"load" | "pdf" | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");

  const valid = period === "custom" ? !!from && !!to && from <= to && to <= today : !!day && day <= today;

  const generate = async () => {
    const [start, end] = period === "custom" ? [from, to] : periodRange(period, day, today);
    setBusy("load");
    setError("");
    setCopied(false);
    try {
      const res = await api.get("/reports/attendance-summary", { params: { start_date: start, end_date: end }, timeout: 180000 });
      setReport({ from: start, to: end, limit: res.data.late_limit, rows: lateRows(res.data.data || []) });
    } catch (e) {
      setReport(null);
      setError((e as { response?: { data?: { message?: string } } })?.response?.data?.message || "The report could not be loaded. Try again.");
    } finally {
      setBusy(null);
    }
  };

  const copy = async () => {
    if (!report) return;
    setError("");
    try {
      await navigator.clipboard.writeText(lateComersText(report));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("The text could not be copied. Try again.");
    }
  };

  const download = async () => {
    if (!report) return;
    setBusy("pdf");
    setError("");
    try {
      const file = report.from === report.to ? report.from : `${report.from}_to_${report.to}`;
      (await buildLateComersPdf(report)).save(`Late-Comers-Report-${file}.pdf`);
    } catch (e) {
      console.error("Late comers PDF failed", e);
      setError("The PDF could not be created. Try again.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-none gap-0 sm:max-w-[min(860px,94vw)]">
        <DialogHeader>
          <DialogTitle>Late Comers Report</DialogTitle>
          <DialogDescription>Who came late, at what time and by how much</DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-2 gap-x-3 gap-y-4 md:grid-cols-3">
          <div className="col-span-2 min-w-0 space-y-1.5 md:col-span-1">
            <Label htmlFor="lcr-period">Period</Label>
            <SelectCompat id="lcr-period" value={period} onChange={(e) => setPeriod(e.target.value as Period)} className="w-full">
              <option value="day">One day</option>
              <option value="week">Week</option>
              <option value="month">Month</option>
              <option value="custom">Custom range</option>
            </SelectCompat>
          </div>
          {period === "custom" ? (
            <>
              <div className="min-w-0 space-y-1.5">
                <Label htmlFor="lcr-from">From</Label>
                <Input id="lcr-from" type="date" value={from} max={today}
                  onChange={(e) => { setFrom(e.target.value); if (e.target.value > to) setTo(e.target.value); }} />
              </div>
              <div className="min-w-0 space-y-1.5">
                <Label htmlFor="lcr-to">To</Label>
                <Input id="lcr-to" type="date" value={to} min={from} max={today} onChange={(e) => setTo(e.target.value)} />
              </div>
            </>
          ) : (
            <div className="col-span-2 min-w-0 space-y-1.5 md:col-span-1">
              <Label htmlFor="lcr-day">{period === "day" ? "Date" : period === "week" ? "Any date in the week" : "Month"}</Label>
              {period === "month" ? (
                <Input id="lcr-day" type="month" value={day.slice(0, 7)} max={today.slice(0, 7)}
                  onChange={(e) => setDay(e.target.value ? `${e.target.value}-01` : "")} />
              ) : (
                <Input id="lcr-day" type="date" value={day} max={today} onChange={(e) => setDay(e.target.value)} />
              )}
            </div>
          )}
        </div>

        <div className="my-4 flex flex-wrap gap-2">
          <Button onClick={generate} disabled={!valid || busy !== null}>
            {busy !== "load" && <FileText className="h-4 w-4" />} Generate
          </Button>
          {report && (
            <>
              <Button variant="outline" onClick={download} disabled={busy !== null || !report.rows.length}>
                {busy !== "pdf" && <Download className="h-4 w-4" />} Download PDF
              </Button>
              <Button variant="outline" onClick={copy} disabled={busy !== null || !report.rows.length}>
                {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />} <span aria-live="polite">{copied ? "Copied" : "Copy as text"}</span>
              </Button>
            </>
          )}
        </div>
        {error && <p role="alert" className="mb-4 text-sm font-medium text-red-700 dark:text-red-400">{error}</p>}

        {report && (
          <>
            <p className="text-sm font-semibold">{rangeText(report)}: {report.rows.length ? totalText(report) : "nobody came late"}</p>
            <p className="mb-3 mt-1 text-xs text-slate-600 dark:text-slate-400">{noteText(report)}</p>
            {report.rows.length > 0 && (
              <div className="min-h-0 overflow-auto rounded-lg border border-slate-200 dark:border-slate-700" tabIndex={0} aria-label="Late comers">
                <table className="w-full text-sm">
                  <thead>
                    <tr>{LATE_COLUMNS.map((c) => <th key={c} scope="col" className="whitespace-nowrap px-3 py-2 text-left font-semibold">{c}</th>)}</tr>
                  </thead>
                  <tbody>
                    {report.rows.map((r) => (
                      <tr key={`${r.date}-${r.code}-${r.name}`} className="border-t border-slate-200 dark:border-slate-700">
                        {lateCells(r).map((c, i) => <td key={i} className="whitespace-nowrap px-3 py-2">{c}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
