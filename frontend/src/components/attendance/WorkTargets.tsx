"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Clock, Loader2 } from "lucide-react";
import api from "@/services/api";
import { RoyalAvatar, RoyalName } from "@/components/ui/RoyalAvatar";

type PeriodName = "day" | "week" | "month";
interface Period {
  start: string;
  end: string;
  required_seconds: number;
  /** what should be done by the end of yesterday */
  due_seconds: number;
  /** null: no Hubstaff account, or Hubstaff did not answer */
  tracked_seconds: number | null;
  floor_seconds: number;
}
interface TargetRow {
  user_id: number;
  name: string;
  employee_code?: string | null;
  team_id?: number | null;
  team_name?: string | null;
  avatar?: string | null;
  hubstaff_linked: boolean | null;
  periods: Record<PeriodName, Period>;
}

const PERIODS: PeriodName[] = ["day", "week", "month"];
const LABEL: Record<PeriodName, string> = { day: "Day", week: "Week", month: "Month" };

/** 28800 -> "8h", 30600 -> "8h 30m", 1800 -> "30m" */
export const hours = (sec: number) => {
  const m = Math.floor(Math.max(0, sec) / 60);
  const h = Math.floor(m / 60);
  return m === 0 ? "0h" : [h && `${h}h`, m % 60 && `${m % 60}m`].filter(Boolean).join(" ");
};

type State = "none" | "off" | "done" | "behind" | "running";
const stateOf = (done: number | null, required: number, due: number): State =>
  done === null ? "none" : required === 0 ? "off" : done >= required ? "done" : done < due ? "behind" : "running";

const TEXT: Record<State, string> = {
  none: "text-slate-500 dark:text-slate-400",
  off: "text-slate-500 dark:text-slate-400",
  done: "text-emerald-700 dark:text-emerald-300",
  behind: "text-rose-700 dark:text-rose-300",
  running: "text-slate-600 dark:text-slate-300",
};
const BAR: Record<State, string> = { none: "#94a3b8", off: "#94a3b8", done: "#059669", behind: "#e11d48", running: "#d97706" };

/** Hours done against the mandatory hours: figure, bar and what is left. */
export function HoursBar({ label, done, required, due }: { label?: string; done: number | null; required: number; due: number }) {
  const state = stateOf(done, required, due);
  const left = required - (done ?? 0);
  const note = { none: "Not available", off: "No mandatory hours", done: "Completed", behind: `${hours(left)} left, ${hours(due - (done ?? 0))} behind`, running: `${hours(left)} left` }[state];
  return (
    <div className="min-w-0 space-y-1">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-xs">
        {label && <span className="font-medium text-slate-600 dark:text-slate-300">{label}</span>}
        <span className="whitespace-nowrap font-semibold tabular-nums text-slate-900 dark:text-white">
          {done === null ? "-" : hours(done)}
          <span className="font-medium text-slate-500 dark:text-slate-400"> of {hours(required)}</span>
        </span>
      </div>
      {/* drawn as SVG because the themes recolour every small coloured div */}
      <svg width="100%" height="6" className="block" aria-hidden="true">
        <rect width="100%" height="6" rx="3" style={{ fill: "#94a3b8", fillOpacity: 0.3 }} />
        <rect width={`${required ? Math.min(100, ((done ?? 0) / required) * 100) : 0}%`} height="6" rx="3" style={{ fill: BAR[state] }} />
      </svg>
      <p className={`text-xs font-medium ${TEXT[state]}`}>{note}</p>
    </div>
  );
}

function useTargets(params: Record<string, string | number | undefined>) {
  const key = JSON.stringify(params);
  const [result, setResult] = useState<{ key: string; rows: TargetRow[] | null }>({ key: "", rows: null });
  useEffect(() => {
    let on = true;
    api
      .get("/hubstaff/targets", { params: JSON.parse(key) })
      .then((r) => on && setResult({ key, rows: r.data?.data ?? null }))
      .catch(() => on && setResult({ key, rows: null }));
    return () => { on = false; };
  }, [key]);
  return { loading: result.key !== key, rows: result.key === key ? result.rows : null };
}

/** One person's mandatory hours for the day, week and month, with a notice that turns red when they are behind. */
export function WorkTargetCard({ userId, name, date }: { userId?: number; name?: string; date?: string }) {
  const { loading, rows } = useTargets({ user_id: userId, date });
  const row = rows?.[0];
  if (!row) {
    return (
      <div role="status" className="wave-card rounded-md border border-slate-200 bg-white p-5 text-sm text-slate-600 dark:border-slate-700/60 dark:bg-slate-800 dark:text-slate-300">
        {loading ? "Loading mandatory hours..." : "Mandatory hours could not be loaded. Refresh the page to try again."}
      </div>
    );
  }

  const { day, week, month } = row.periods;
  const who = name ? `${name} is` : "You are";
  const behind = ([["this week", week], ["this month", month]] as const).flatMap(([when, p]) => [
    p.tracked_seconds !== null && p.tracked_seconds < Math.min(p.due_seconds, p.required_seconds) ? `${hours(p.due_seconds - p.tracked_seconds)} behind on Hubstaff time ${when}` : "",
    p.floor_seconds < Math.min(p.due_seconds, p.required_seconds) ? `${hours(p.due_seconds - p.floor_seconds)} behind on floor time ${when}` : "",
  ]).filter(Boolean);
  // the week is what people can still act on; the month only when the week is fine
  const message = behind.some((b) => b.endsWith("week")) ? behind.filter((b) => b.endsWith("week")) : behind;

  return (
    <section aria-label="Mandatory hours" className="wave-card rounded-md border border-slate-200 bg-white p-5 dark:border-slate-700/60 dark:bg-slate-800">
      <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
        <Clock className="h-4 w-4" aria-hidden="true" /> Mandatory hours
      </h2>
      <p
        role={message.length ? "alert" : "status"}
        className={`mt-3 flex items-start gap-2 rounded-md border px-3 py-2 text-sm font-medium ${
          message.length
            ? "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200"
            : "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
        }`}
      >
        {message.length ? <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> : <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}
        <span>{message.length ? `${who} ${message.join(" and ")}.` : `${who} on track.`}</span>
      </p>
      <div className="mt-4 grid gap-5 sm:grid-cols-3">
        {([["day", day], ["week", week], ["month", month]] as const).map(([k, p]) => (
          <div key={k} className="space-y-3">
            <h3 className="text-xs font-semibold text-slate-900 dark:text-white">{LABEL[k]}</h3>
            <HoursBar label="Hubstaff" done={p.tracked_seconds} required={p.required_seconds} due={p.due_seconds} />
            <HoursBar label="Floor time (ESSL)" done={p.floor_seconds} required={p.required_seconds} due={p.due_seconds} />
          </div>
        ))}
      </div>
      <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
        8 hours for each working day. Holidays and approved leave are taken off, extra working days are added.
        {row.hubstaff_linked === false && " No Hubstaff account is linked, so Hubstaff time is not shown."}
        {row.hubstaff_linked === null && " Hubstaff time is not available right now. Try again in a few minutes."}
      </p>
    </section>
  );
}

/** Everyone the viewer may see, against their mandatory hours. */
export function WorkTargetTable({ date, teamId }: { date: string; teamId: number | "all" }) {
  const { loading, rows } = useTargets({ scope: "team", date });
  const [period, setPeriod] = useState<PeriodName>("week");
  const [search, setSearch] = useState("");
  const [onlyBehind, setOnlyBehind] = useState(false);

  const list = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (rows ?? []).filter((r) => {
      const p = r.periods[period];
      return (
        (teamId === "all" || Number(r.team_id) === Number(teamId)) &&
        (!q || r.name.toLowerCase().includes(q) || (r.employee_code ?? "").toLowerCase().includes(q)) &&
        (!onlyBehind || [p.tracked_seconds, p.floor_seconds].some((s) => stateOf(s, p.required_seconds, p.due_seconds) === "behind"))
      );
    });
  }, [rows, period, search, onlyBehind, teamId]);
  const range = rows?.[0]?.periods[period];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
        <div role="group" aria-label="Period" className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1 text-xs font-semibold dark:border-slate-700 dark:bg-slate-800">
          {PERIODS.map((p) => (
            <button key={p} type="button" aria-pressed={period === p} onClick={() => setPeriod(p)}
              className={`cursor-pointer rounded-lg px-3 py-1.5 ${period === p ? "bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white" : "text-slate-600 dark:text-slate-400"}`}>
              {LABEL[p]}
            </button>
          ))}
        </div>
        <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name or code" aria-label="Search employees"
          className="min-w-[200px] flex-1 rounded-lg border border-slate-200 bg-transparent px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:text-white" />
        <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
          <input type="checkbox" checked={onlyBehind} onChange={(e) => setOnlyBehind(e.target.checked)} /> Only behind
        </label>
        {range && <span className="text-xs text-slate-500 dark:text-slate-400">{range.start === range.end ? range.start : `${range.start} to ${range.end}`}</span>}
      </div>
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-semibold text-slate-600 dark:border-slate-800 dark:text-slate-400">
                <th className="px-4 py-3">Employee</th>
                <th className="px-4 py-3">Team</th>
                <th className="px-4 py-3">Mandatory</th>
                <th className="w-[26%] px-4 py-3">Hubstaff</th>
                <th className="w-[26%] px-4 py-3">Floor time (ESSL)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
              {list.map((r) => {
                const p = r.periods[period];
                return (
                  <tr key={r.user_id}>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <RoyalAvatar src={r.avatar ?? undefined} name={r.name} userId={r.user_id} employeeCode={r.employee_code ?? undefined} className="h-8 w-8 shrink-0 rounded-full text-xs font-semibold" />
                        <div className="min-w-0">
                          <RoyalName name={r.name} userId={r.user_id} employeeCode={r.employee_code ?? undefined} className="block truncate text-sm font-semibold text-slate-900 dark:text-white" />
                          <span className="text-xs text-slate-500 dark:text-slate-400">{r.employee_code}</span>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700 dark:text-slate-300">{r.team_name || "General"}</td>
                    <td className="px-4 py-3 text-sm font-semibold tabular-nums text-slate-900 dark:text-white">{hours(p.required_seconds)}</td>
                    <td className="px-4 py-3">
                      {r.hubstaff_linked === false ? <span className="text-xs text-slate-500 dark:text-slate-400">No Hubstaff account linked</span> : <HoursBar done={p.tracked_seconds} required={p.required_seconds} due={p.due_seconds} />}
                    </td>
                    <td className="px-4 py-3"><HoursBar done={p.floor_seconds} required={p.required_seconds} due={p.due_seconds} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!list.length && (
          <p role="status" className="flex items-center justify-center gap-2 py-12 text-sm text-slate-600 dark:text-slate-300">
            {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            {loading ? "Loading mandatory hours..." : rows ? "No employees match." : "Mandatory hours could not be loaded. Refresh the page to try again."}
          </p>
        )}
      </div>
    </div>
  );
}
