"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  endOfMonth, endOfQuarter, endOfWeek, endOfYear, format, parseISO,
  startOfMonth, startOfQuarter, startOfWeek, startOfYear,
} from "date-fns";
import { Printer } from "lucide-react";
import api from "@/services/api";
import { SelectCompat } from "@/components/ui/SelectCompat";
import { Alert, Label, Page, Panel, Primary, Quiet, Spinner, errMsg, field } from "@/components/clean";

type PeriodType = "week" | "month" | "quarter" | "year" | "custom";
type Person = { id: number; name: string; employee_code?: string; designation?: string; team?: string };

const iso = (d: Date) => format(d, "yyyy-MM-dd");
const nice = (s: string) => format(parseISO(s), "d MMM yyyy");
const hours = (m: number | null) => (m === null ? "-" : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`);
const pct = (v: number | null) => (v === null || v === undefined ? "N/A" : `${Number(Number(v).toFixed(1))}%`);

/** Score colour: brand colour when good, amber when middling, red when poor. */
function tone(v: number | null) {
  if (v === null) return "#94a3b8";
  if (v >= 75) return "var(--portal-primary-color, #1F5C4E)";
  if (v >= 60) return "#d97706";
  return "#dc2626";
}

function periodRange(type: PeriodType, anchor: string, from: string, to: string): [string, string] {
  if (type === "custom") return [from, to];
  const d = parseISO(anchor);
  switch (type) {
    case "week": return [iso(startOfWeek(d, { weekStartsOn: 1 })), iso(endOfWeek(d, { weekStartsOn: 1 }))];
    case "month": return [iso(startOfMonth(d)), iso(endOfMonth(d))];
    case "quarter": return [iso(startOfQuarter(d)), iso(endOfQuarter(d))];
    default: return [iso(startOfYear(d)), iso(endOfYear(d))];
  }
}

export default function ProgressReportPage() {
  const today = iso(new Date());
  const [people, setPeople] = useState<Person[] | null>(null);
  const [canEditThresholds, setCanEditThresholds] = useState(false);
  const [denied, setDenied] = useState("");
  const [userId, setUserId] = useState("");
  const [type, setType] = useState<PeriodType>("month");
  const [anchor, setAnchor] = useState(today);
  const [from, setFrom] = useState(iso(startOfMonth(new Date())));
  const [to, setTo] = useState(today);
  const [report, setReport] = useState<any>(null);
  const [error, setError] = useState("");
  const [showThresholds, setShowThresholds] = useState(false);

  useEffect(() => {
    api.get("/progress-report/people")
      .then((r) => { setPeople(r.data.people); setCanEditThresholds(r.data.can_edit_thresholds); })
      .catch((e) => setDenied(errMsg(e)));
  }, []);

  const [start, end] = useMemo(() => periodRange(type, anchor, from, to), [type, anchor, from, to]);

  const generate = async () => {
    setError("");
    setReport(null);
    try {
      const r = await api.get("/progress-report", { params: { user_id: userId, start_date: start, end_date: end } });
      setReport(r.data);
    } catch (e) {
      setError(errMsg(e));
    }
  };

  if (denied) return <Page title="Progress reports" hint={denied} children={null} />;
  if (!people) return <Spinner />;

  return (
    <Page title="Progress reports" hint="Generate a report card for an employee over a week, month, quarter, year or any date range.">
      {/* Print only the report card. */}
      <style>{`@media print {
        body * { visibility: hidden !important; }
        #progress-report-card, #progress-report-card * { visibility: visible !important; }
        #progress-report-card { position: absolute; left: 0; top: 0; width: 100%; border: 0 !important; }
        @page { margin: 12mm; }
      }`}</style>

      <Panel className="space-y-4 print:hidden">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <Label>Employee</Label>
            <SelectCompat className={field} value={userId} onChange={(e) => setUserId(e.target.value)} aria-label="Employee">
              <option value="">Choose an employee</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>{p.name}{p.team ? `, ${p.team}` : ""}</option>
              ))}
            </SelectCompat>
          </div>
          <div>
            <Label>Period</Label>
            <SelectCompat className={field} value={type} onChange={(e) => setType(e.target.value as PeriodType)} aria-label="Period">
              <option value="week">Week</option>
              <option value="month">Month</option>
              <option value="quarter">Quarter</option>
              <option value="year">Year</option>
              <option value="custom">Date range</option>
            </SelectCompat>
          </div>
          {type === "custom" ? (
            <>
              <div><Label>From</Label><input type="date" className={field} value={from} max={to} onChange={(e) => setFrom(e.target.value)} aria-label="From" /></div>
              <div><Label>To</Label><input type="date" className={field} value={to} min={from} onChange={(e) => setTo(e.target.value)} aria-label="To" /></div>
            </>
          ) : (
            <div>
              <Label>{type === "week" ? "Any day in the week" : type === "month" ? "Month" : type === "quarter" ? "Any day in the quarter" : "Any day in the year"}</Label>
              {type === "month" ? (
                <input type="month" className={field} value={anchor.slice(0, 7)} onChange={(e) => e.target.value && setAnchor(`${e.target.value}-01`)} aria-label="Month" />
              ) : (
                <input type="date" className={field} value={anchor} onChange={(e) => e.target.value && setAnchor(e.target.value)} aria-label="Date in period" />
              )}
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <Primary onClick={generate} disabled={!userId || !start || !end || start > end}>Generate report</Primary>
          <span className="text-sm text-slate-600 dark:text-slate-300">{start && end ? `${nice(start)} to ${nice(end)}` : ""}</span>
          {canEditThresholds && <Quiet onClick={() => setShowThresholds((v) => !v)}>{showThresholds ? "Hide" : "Set"} Hubstaff minimum by team</Quiet>}
        </div>
      </Panel>

      {showThresholds && <ThresholdEditor />}
      {error && <Alert>{error}</Alert>}
      {report && <ReportCard r={report} />}
    </Page>
  );
}

function ScoreRow({ label, value, detail }: { label: string; value: number | null; detail: string }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[200px_minmax(0,1fr)_64px] items-center gap-x-4 gap-y-1 py-3 border-b border-slate-200 dark:border-white/10 last:border-0">
      <div className="text-sm font-medium text-slate-900 dark:text-white">{label}</div>
      <div className="order-3 col-span-2 sm:order-none sm:col-span-1">
        <div className="h-2 rounded-full bg-slate-100 dark:bg-white/10 overflow-hidden" role="presentation">
          <div className="h-full rounded-full" style={{ width: `${value ?? 0}%`, background: tone(value) }} />
        </div>
        <div className="mt-1 text-xs text-slate-500">{detail}</div>
      </div>
      <div className="text-right text-sm font-semibold tabular-nums" style={{ color: tone(value) }}>{pct(value)}</div>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-1.5 text-sm border-b border-dashed border-slate-200 dark:border-white/10 last:border-0">
      <span className="text-slate-600 dark:text-slate-300">{label}</span>
      <span className="font-medium text-slate-900 dark:text-white tabular-nums text-right">{value}</span>
    </div>
  );
}

function ReportCard({ r }: { r: any }) {
  const { employee: e, scores: s, tasks: t, attendance: a, floor_time: f, hubstaff: h } = r;
  const b = r.badges || { earned: [], count: 0, possible: 0, note: null };
  const overall = r.overall.score;
  return (
    <div id="progress-report-card" className="rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900/40 text-slate-900 dark:text-white">
      <header className="flex flex-wrap items-start justify-between gap-4 p-6 border-b border-slate-200 dark:border-white/10">
        <div>
          <p className="text-xs text-slate-500">Intersmart · Employee progress report</p>
          <h2 className="mt-1 text-xl font-semibold">{e.name}</h2>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {[e.designation, e.team, e.employee_code].filter(Boolean).join(" · ")}
          </p>
          <p className="mt-2 text-sm">Period: <span className="font-medium">{nice(r.period.start_date)} to {nice(r.period.end_date)}</span></p>
        </div>
        <div className="text-right">
          <div className="text-[32px] leading-10 font-semibold tabular-nums" style={{ color: tone(overall) }}>{overall === null ? "N/A" : overall}</div>
          <div className="text-sm text-slate-600 dark:text-slate-300">Overall performance{r.overall.rating ? `: ${r.overall.rating}` : ""}</div>
          <button type="button" onClick={() => window.print()} className="mt-3 inline-flex items-center gap-2 h-9 px-3 rounded-lg border border-slate-300 dark:border-white/15 text-sm print:hidden">
            <Printer className="h-4 w-4" aria-hidden="true" /> Print or save as PDF
          </button>
        </div>
      </header>

      <section className="p-6 border-b border-slate-200 dark:border-white/10">
        <h3 className="text-sm font-semibold mb-1">Scores</h3>
        <ScoreRow label="Task completion" value={s.task_completion} detail={`${t.completed} of ${t.total_due - t.open_not_yet_due} due tasks completed`} />
        <ScoreRow label="Overdue" value={s.overdue} detail={`${t.completed_with_overdue} completed with overdue, ${t.open_overdue} still open past due`} />
        <ScoreRow label="Attendance" value={s.attendance} detail={`${a.absent} on leave without approval, of ${a.present + a.wfh + a.half_day + a.absent} working days (approved leave not counted)`} />
        <ScoreRow label="Floor time, 8 hours a day" value={s.floor_time} detail={`${f.days_short} of ${f.days_judged} full office days under 8 hours`} />
        <ScoreRow label={`Hubstaff activity, min ${h.min_activity}%`} value={s.hubstaff} detail={h.has_hubstaff && !h.note ? `${h.days_met} of ${h.days_judged} present days at or above ${h.min_activity}%` : h.note || "No days to judge"} />
        <ScoreRow label="Badges earned" value={s.badges ?? null} detail={b.note || `${b.count} of ${b.possible} possible badges (2 per full week, 2 per full month)`} />
        <p className="mt-3 text-xs text-slate-500">Overall performance is the average of the scores shown; a score marked N/A is left out and does not lower it.</p>
      </section>

      <div className="grid gap-6 p-6 md:grid-cols-2">
        <section>
          <h3 className="text-sm font-semibold mb-2">Tasks</h3>
          <Fact label="Tasks due in period" value={t.total_due} />
          <Fact label="Completed on time" value={t.completed_on_time} />
          <Fact label="Completed with overdue" value={t.completed_with_overdue} />
          <Fact label="Open past due date" value={t.open_overdue} />
          <Fact label="Open, not yet due" value={t.open_not_yet_due} />
        </section>
        <section>
          <h3 className="text-sm font-semibold mb-2">Attendance</h3>
          <Fact label="Present in office" value={a.present} />
          <Fact label="Work from home" value={a.wfh} />
          <Fact label="Half days" value={a.half_day} />
          <Fact label="Leave days" value={a.leave} />
          <Fact label="Leave without approval (LOP)" value={a.absent} />
          <Fact label="Late coming" value={a.late} />
        </section>
        <section>
          <h3 className="text-sm font-semibold mb-2">Floor time</h3>
          <Fact label="Full office days judged" value={f.days_judged} />
          <Fact label="Days with 8 hours or more" value={f.days_met} />
          <Fact label="Days under 8 hours" value={f.days_short} />
          <Fact label="Average floor time" value={hours(f.average_minutes)} />
        </section>
        <section>
          <h3 className="text-sm font-semibold mb-2">Hubstaff</h3>
          {h.has_hubstaff ? (
            <>
              <Fact label="Team minimum activity" value={`${h.min_activity}%`} />
              <Fact label="Average activity" value={pct(h.average_activity)} />
              <Fact label="Days at or above minimum" value={h.days_met} />
              <Fact label="Days below minimum" value={h.days_below} />
              <Fact label="Present days not tracked" value={h.days_untracked} />
              {h.note && <p className="mt-2 text-xs text-slate-500">{h.note}</p>}
            </>
          ) : (
            <p className="text-sm text-slate-600 dark:text-slate-300">{h.note}</p>
          )}
        </section>
      </div>

      {b.earned.length > 0 && (
        <section className="px-6 pb-6">
          <h3 className="text-sm font-semibold mb-2">Badges in this period</h3>
          <ul className="flex flex-wrap gap-2">
            {b.earned.map((x: any) => (
              <li key={`${x.badge}-${x.period_start}`} className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 dark:border-white/10 px-3 py-1 text-xs">
                <span aria-hidden="true">{x.icon}</span>
                <span className="font-medium">{x.name}</span>
                <span className="text-slate-500">{x.period_start === x.period_end ? nice(x.period_start) : `${nice(x.period_start)} to ${nice(x.period_end)}`}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {(a.late_dates.length > 0 || f.short_days.length > 0 || h.below_days.length > 0) && (
        <section className="px-6 pb-6 grid gap-6 md:grid-cols-3 text-xs text-slate-600 dark:text-slate-300">
          {a.late_dates.length > 0 && <div><h4 className="font-semibold text-slate-900 dark:text-white mb-1">Late coming dates</h4>{a.late_dates.map(nice).join(", ")}</div>}
          {f.short_days.length > 0 && <div><h4 className="font-semibold text-slate-900 dark:text-white mb-1">Days under 8 hours</h4>{f.short_days.map((d: any) => `${nice(d.date)} (${hours(d.minutes)})`).join(", ")}</div>}
          {h.below_days.length > 0 && <div><h4 className="font-semibold text-slate-900 dark:text-white mb-1">Hubstaff below minimum</h4>{h.below_days.map((d: any) => `${nice(d.date)} (${d.activity === null ? "not tracked" : pct(d.activity)})`).join(", ")}</div>}
        </section>
      )}

      <footer className="flex flex-wrap justify-between gap-2 px-6 py-4 border-t border-slate-200 dark:border-white/10 text-xs text-slate-500">
        <span>Generated by {r.generated_by} on {format(parseISO(r.generated_at), "d MMM yyyy, h:mm a")}</span>
        <span>Days before today only; today is still in progress.</span>
      </footer>
    </div>
  );
}

/** Super Admin: Hubstaff minimum activity per team (blank = the default). */
function ThresholdEditor() {
  const [data, setData] = useState<{ default: number; teams: { id: number; name: string; min_activity: number | null }[] } | null>(null);
  const [msg, setMsg] = useState("");
  useEffect(() => { api.get("/progress-report/hubstaff-thresholds").then((r) => setData(r.data)).catch((e) => setMsg(errMsg(e))); }, []);
  if (!data) return msg ? <Alert>{msg}</Alert> : <Spinner />;

  const save = async () => {
    setMsg("");
    try {
      const r = await api.post("/progress-report/hubstaff-thresholds", data);
      setMsg(r.data.message);
    } catch (e) {
      setMsg(errMsg(e));
    }
  };
  const num = (v: string) => (v === "" ? null : Math.max(0, Math.min(100, Number(v))));

  return (
    <Panel className="space-y-4 print:hidden">
      <div>
        <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Hubstaff minimum activity</h2>
        <p className="text-xs text-slate-500">A present day counts as met when the day's Hubstaff activity is at or above the team's minimum. Leave a team blank to use the default.</p>
      </div>
      <div className="max-w-xs">
        <Label>Default for all teams, %</Label>
        <input type="number" min={0} max={100} className={field} value={data.default} onChange={(e) => setData({ ...data, default: num(e.target.value) ?? 0 })} aria-label="Default minimum activity" />
      </div>
      <div className="grid gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
        {data.teams.map((t, i) => (
          <label key={t.id} className="flex items-center justify-between gap-4 text-sm text-slate-700 dark:text-slate-200">
            <span className="truncate">{t.name}</span>
            <input
              type="number" min={0} max={100} placeholder={String(data.default)}
              className="h-9 w-24 rounded-lg border border-slate-300 dark:border-white/15 bg-transparent px-2 text-sm"
              value={t.min_activity ?? ""}
              onChange={(e) => {
                const teams = [...data.teams];
                teams[i] = { ...t, min_activity: num(e.target.value) };
                setData({ ...data, teams });
              }}
              aria-label={`${t.name} minimum activity`}
            />
          </label>
        ))}
      </div>
      <div className="flex items-center gap-4">
        <Primary onClick={save}>Save minimums</Primary>
        {msg && <span className="text-sm text-slate-600 dark:text-slate-300" role="status">{msg}</span>}
      </div>
    </Panel>
  );
}
