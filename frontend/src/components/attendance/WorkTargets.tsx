"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, Smile } from "lucide-react";
import { Clock3D, Coffee3D, PartyPopper3D, Smile3D } from "@/components/ui/icons3d";
import api from "@/services/api";
import { RoyalAvatar, RoyalName } from "@/components/ui/RoyalAvatar";
import { officeMinutes } from "@/lib/dayBlocks";
import { dayMessage, type DayMessage, type DayTone } from "@/lib/dayMessage";

type PeriodName = "day" | "week" | "month";
interface Average { seconds: number; days: number }
interface Period {
  start: string;
  end: string;
  required_seconds: number;
  /** what should be done by the end of yesterday */
  due_seconds: number;
  /** null: no Hubstaff account, or Hubstaff did not answer */
  tracked_seconds: number | null;
  floor_seconds: number;
  /** a day's average over the finished days with any time; null when there is none yet */
  tracked_average?: Average | null;
  floor_average?: Average | null;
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

const averageText = (a: Average) => `Average ${hours(a.seconds)} a day (${a.days} ${a.days === 1 ? "day" : "days"})`;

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
export function HoursBar({ label, done, required, due, average }: { label?: string; done: number | null; required: number; due: number; average?: Average | null }) {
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
      {average && <p className="text-xs text-slate-600 dark:text-slate-300">{averageText(average)}</p>}
    </div>
  );
}

/** `refresh`: ask again every so many ms while the page is in view; a failed refresh keeps the figures shown. */
function useTargets(params: Record<string, string | number | undefined>, refresh?: number) {
  const key = JSON.stringify(params);
  const [result, setResult] = useState<{ key: string; rows: TargetRow[] | null; at?: Date }>({ key: "", rows: null });
  useEffect(() => {
    let on = true;
    const load = () =>
      api
        .get("/hubstaff/targets", { params: JSON.parse(key) })
        .then((r) => on && setResult({ key, rows: r.data?.data ?? null, at: new Date() }))
        .catch(() => on && setResult((old) => (old.key === key ? old : { key, rows: null })));
    load();
    const timer = refresh ? setInterval(() => !document.hidden && load(), refresh) : undefined;
    return () => { on = false; clearInterval(timer); };
  }, [key, refresh]);
  return { loading: result.key !== key, rows: result.key === key ? result.rows : null, at: result.at };
}

/** Runs from 0 (or the last value) to `value` in 0.8 s; jumps when the person prefers no motion. */
function useCountUp(value: number) {
  const [shown, setShown] = useState(0);
  const from = useRef(0);
  useEffect(() => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const start = performance.now();
    const base = from.current;
    let frame = requestAnimationFrame(function step(now) {
      const t = still ? 1 : Math.min(1, (now - start) / 800);
      from.current = base + (value - base) * (1 - (1 - t) ** 3);
      setShown(from.current);
      if (t < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return shown;
}

const RING = 2 * Math.PI * 42;

const NOTE: Record<DayTone, { icon: React.ElementType; box: string }> = {
  good: { icon: Smile3D, box: "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200" },
  gentle: { icon: Coffee3D, box: "bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200" },
  done: { icon: PartyPopper3D, box: "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200" },
};

/** How today is going, in one friendly line. */
function DayNote({ note, today, wide }: { note: DayMessage; today: boolean; /** has half the card to itself */ wide?: boolean }) {
  const { icon: Icon, box } = NOTE[note.tone];
  if (wide) return (
    <div role="status" className={`flex h-full flex-col justify-center gap-2 rounded-2xl p-5 sm:p-6 ${box}`}>
      <p className="flex items-center gap-2 text-sm font-semibold"><Icon className="h-5 w-5 shrink-0" aria-hidden="true" />Today</p>
      <p className="max-w-[46ch] text-base font-medium leading-relaxed">{note.text}</p>
    </div>
  );
  return (
    <p role="status" className={`flex max-w-xs items-start gap-2 rounded-lg px-3 py-2 text-sm font-medium ${box}`}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <span>{today && <span className="font-semibold">Today: </span>}{note.text}</span>
    </p>
  );
}

/** Hubstaff or floor time of one period: ring with the share done, then what is completed and what is still to do. */
function HoursPanel({ label, colors, done, required, due, has, unavailable, average, note }: {
  label: string;
  colors: [string, string];
  done: number | null;
  required: number;
  due: number;
  has: string;
  unavailable: string;
  average?: Average | null;
  note?: React.ReactNode;
}) {
  const id = useId();
  const state = stateOf(done, required, due);
  const share = required ? Math.min(1, (done ?? 0) / required) : 0;
  const shown = useCountUp(share);
  const shownDone = useCountUp(done ?? 0);
  const [from, to] = state === "done" ? ["#6DB58F", "#2F7A5B"] : colors;

  return (
    <div className="flex items-center gap-4 sm:gap-6">
      <div className="relative h-28 w-28 shrink-0 sm:h-32 sm:w-32 @2xl:h-36 @2xl:w-36">
        <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90" aria-hidden="true">
          <defs>
            <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor={from} />
              <stop offset="100%" stopColor={to} />
            </linearGradient>
          </defs>
          <circle cx="50" cy="50" r="42" style={{ fill: "none", stroke: to, strokeOpacity: 0.14, strokeWidth: 10 }} />
          {shown > 0 && (
            <circle cx="50" cy="50" r="42" strokeLinecap="round" strokeDasharray={`${shown * RING} ${RING}`} style={{ fill: "none", stroke: `url(#${id})`, strokeWidth: 10 }} />
          )}
        </svg>
        <span className="absolute inset-0 flex items-center justify-center text-xl font-semibold tabular-nums text-slate-900 dark:text-white">
          {done === null || !required ? "-" : `${Math.floor(shown * 100)}%`}
        </span>
      </div>
      <div className="min-w-0 space-y-2">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{label}</h3>
        {done === null ? (
          <p className="text-sm text-slate-600 dark:text-slate-300">{unavailable}</p>
        ) : (
          <>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {has} completed{" "}
              <strong className="block text-2xl font-semibold tabular-nums text-emerald-700 dark:text-emerald-300">{hours(shownDone)}</strong>
            </p>
            {required === 0 ? (
              <p className="text-sm text-slate-600 dark:text-slate-300">No mandatory hours</p>
            ) : state === "done" ? (
              <p className="flex items-center gap-1.5 text-sm font-medium text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                All {hours(required)} done{done - required >= 60 && `, ${hours(done - required)} extra`}
              </p>
            ) : (
              <p className="text-sm text-slate-600 dark:text-slate-300">
                Still to complete <strong className="font-semibold tabular-nums text-amber-700 dark:text-amber-300">{hours(required - done)}</strong> of {hours(required)}
              </p>
            )}
            {state === "behind" && (
              <p className="flex items-start gap-1.5 text-sm font-medium text-rose-700 dark:text-rose-300">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                {hours(due - done)} to catch up
              </p>
            )}
            {note}
            {average && <p className="text-sm text-slate-600 dark:text-slate-300">{averageText(average)}</p>}
          </>
        )}
      </div>
    </div>
  );
}

const CARD = "wave-card @container flex h-full flex-col rounded-md border border-slate-200 bg-white p-5 dark:border-slate-700/60 dark:bg-slate-800 sm:p-6";

/** One person's completed and remaining mandatory hours for the day, week and month. */
export function WorkTargetCard({ userId, name, date }: { userId?: number; name?: string; date?: string }) {
  const { loading, rows, at } = useTargets({ user_id: userId, date }, 5 * 60_000);
  const [period, setPeriod] = useState<PeriodName>("day");
  const row = rows?.[0];

  if (!row && loading) {
    return (
      <div role="status" aria-label="Loading hours" className={`${CARD} motion-safe:animate-pulse`}>
        <div className="h-5 w-32 rounded bg-slate-200 dark:bg-slate-700" />
        <div className="my-auto grid gap-6 pt-6 @2xl:grid-cols-2">
          {[0, 1].map((i) => (
            <div key={i} className="flex items-center gap-6">
              <div className="h-28 w-28 shrink-0 rounded-full bg-slate-200 dark:bg-slate-700 sm:h-32 sm:w-32" />
              <div className="flex-1 space-y-3">
                <div className="h-4 w-28 rounded bg-slate-200 dark:bg-slate-700" />
                <div className="h-7 w-24 rounded bg-slate-200 dark:bg-slate-700" />
                <div className="h-4 w-40 max-w-full rounded bg-slate-200 dark:bg-slate-700" />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }
  if (!row) {
    return <p role="status" className={`${CARD} text-sm text-slate-600 dark:text-slate-300`}>Hours could not be loaded. Refresh the page to try again.</p>;
  }

  const p = row.periods[period];
  const usesHubstaff = row.hubstaff_linked !== false; // people without Hubstaff only see their floor time
  const has = name ? `${name} has` : "You have";
  const late = (k: PeriodName) => [row.periods[k].tracked_seconds, row.periods[k].floor_seconds].some((s) => stateOf(s, row.periods[k].required_seconds, row.periods[k].due_seconds) === "behind");
  // Only on the person's own card, and only for today. Measured at the moment the figures came in.
  const own = !name && at && row.periods.day.start === new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(at);
  const note = own ? dayMessage(Math.floor(row.periods.day.floor_seconds / 60), row.periods.day.required_seconds / 60, officeMinutes(at)) : null;
  const label: Record<PeriodName, string> = date ? LABEL : { day: "Today", week: "This week", month: "This month" };

  return (
    <section aria-label="Working hours" className={CARD}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-white">
          <Clock3D className="h-4 w-4" aria-hidden="true" /> {name ? `${name}'s hours` : "Your hours"}
        </h2>
        <div role="group" aria-label="Period" className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1 text-xs font-semibold dark:border-slate-700 dark:bg-slate-900">
          {PERIODS.map((k) => (
            <button key={k} type="button" aria-pressed={period === k} onClick={() => setPeriod(k)}
              className={`flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 transition-colors ${period === k ? "bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white" : "text-slate-600 dark:text-slate-400"}`}>
              {label[k]}
              {late(k) && <svg width="6" height="6" role="img" aria-label="hours to catch up"><circle cx="3" cy="3" r="3" style={{ fill: "#e11d48" }} /></svg>}
            </button>
          ))}
        </div>
      </div>
      <div className="my-auto grid gap-6 pt-6 @2xl:grid-cols-2">
        {usesHubstaff && (
          <HoursPanel label="Hubstaff time" colors={["#7FA8D1", "#3E6FA3"]} done={p.tracked_seconds} required={p.required_seconds} due={p.due_seconds} has={has} average={period === "day" ? null : p.tracked_average}
            unavailable="Hubstaff time is not available right now. Try again in a few minutes." />
        )}
        <HoursPanel label="Floor time (ESSL)" colors={["#EBC77E", "#CF8A2E"]} done={p.floor_seconds} required={p.required_seconds} due={p.due_seconds} has={has} unavailable="" average={period === "day" ? null : p.floor_average}
          note={note && usesHubstaff && <DayNote note={note} today={period !== "day"} />} />
        {note && !usesHubstaff && <DayNote note={note} today wide />}
      </div>
      <p className="pt-5 text-xs text-slate-500 dark:text-slate-400">
        8 hours for each working day. Holidays and approved leave are taken off, extra working days are added.
      </p>
    </section>
  );
}

/** Everyone the viewer may see, against their mandatory hours. */
export function WorkTargetTable({ date, teamId }: { date?: string; teamId: number | "all" }) {
  const { loading, rows } = useTargets({ scope: "team", date });
  const [period, setPeriod] = useState<PeriodName>("day");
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
          className="w-full rounded-lg sm:w-auto sm:flex-1 border border-slate-200 bg-transparent px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:text-white" />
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
                      {r.hubstaff_linked === false ? <span className="text-xs text-slate-500 dark:text-slate-400">Does not use Hubstaff</span> : <HoursBar done={p.tracked_seconds} required={p.required_seconds} due={p.due_seconds} average={period === "day" ? null : p.tracked_average} />}
                    </td>
                    <td className="px-4 py-3"><HoursBar done={p.floor_seconds} required={p.required_seconds} due={p.due_seconds} average={period === "day" ? null : p.floor_average} /></td>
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
