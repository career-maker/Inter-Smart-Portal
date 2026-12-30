"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { addDays, format, parseISO, startOfWeek, subWeeks } from "date-fns";
import api from "@/services/api";
import { PageLoader } from "@/components/ui/PageLoader";
import StarNominations from "@/components/badges/StarNominations";
import { useAuthStore } from "@/store/auth";

type Catalogue = Record<string, { name: string; icon: string; period: "week" | "month"; rule: string }>;
type Check = { key: string; label: string; required: number; actual: number | null; passed: boolean };
type Person = {
  user_id: number;
  name: string;
  employee_code?: string;
  status: string;
  reason: string | null;
  checks: Check[];
  rank?: number;
  awarded: { assignment_type: string } | null;
};
type Result = {
  period_start: string;
  period_end: string;
  finished: boolean;
  badges: Record<string, { eligible: Person[]; others: Person[] }>;
};
type Given = {
  id: number;
  user_id: number;
  badge: string;
  period_start: string;
  period_end: string;
  assignment_type: string;
  note: string | null;
  assigned_at: string | null;
  recheck: { status: string } | null;
  user: { first_name: string; last_name: string } | null;
  assigner: { first_name: string; last_name: string } | null;
};

const STATUS: Record<string, { label: string; cls: string }> = {
  eligible: { label: "Eligible", cls: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" },
  not_eligible: { label: "Not eligible", cls: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300" },
  pending_data: { label: "Pending data", cls: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300" },
  incomplete_data: { label: "Incomplete data", cls: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300" },
  not_verifiable: { label: "Not verifiable", cls: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300" },
};
const TYPE: Record<string, string> = { automatic: "Earlier automatic award", confirmed: "Confirmed", override: "Manual override" };

const hours = (m: number) => `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
const value = (c: Check, v: number | null) => (v == null ? "no data" : c.key === "activity" ? `${v}%` : c.key === "weekdays" ? `${v} of ${c.required}` : hours(v));
const need = (c: Check) => (c.key === "activity" ? `${c.required}%` : c.key === "weekdays" ? `${c.required}` : hours(c.required));

/** Star awards: who qualifies for the week or month, the figures behind it, and the Super Admin's confirmation. */
export default function StarAwardsPage() {
  const isSuperAdmin = useAuthStore((s) => s.user?.role === "Super Admin");
  const [period, setPeriod] = useState<"week" | "month">("week");
  const [week, setWeek] = useState(format(startOfWeek(subWeeks(new Date(), 1), { weekStartsOn: 1 }), "yyyy-MM-dd"));
  const [month, setMonth] = useState(format(new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1), "yyyy-MM"));
  const [result, setResult] = useState<Result | null>(null);
  const [catalogue, setCatalogue] = useState<Catalogue>({});
  const [given, setGiven] = useState<Given[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0); // reloads the nominations after a direct award
  const [override, setOverride] = useState<{ badge: string; person: Person; note: string } | null>(null);

  const date = period === "week" ? week : `${month}-01`;

  const load = useCallback(() => {
    setLoading(true);
    setMessage(null);
    Promise.all([
      api.get("/badges/eligibility", { params: { period, date }, timeout: 180000 }),
      api.get("/badges/all"),
    ])
      .then(([e, a]) => { setResult(e.data); setCatalogue(e.data.catalogue); setGiven(a.data.data); })
      .catch((e) => {
        setResult(null);
        setMessage({ ok: false, text: e?.response?.status === 403 ? "Only admins can see this page." : e?.response?.data?.message || "Could not load eligibility." });
      })
      .finally(() => setLoading(false));
  }, [period, date]);

  useEffect(load, [load]);

  const assign = async (badge: string, p: Person, note?: string) => {
    const key = `${badge}:${p.user_id}`;
    setBusy(key);
    try {
      await api.post("/badges/assign", { user_id: p.user_id, badge, date, ...(note ? { override: true, note } : {}) });
      setOverride(null);
      setRefresh((n) => n + 1);
      load();
      setMessage({ ok: true, text: `${catalogue[badge].name} assigned to ${p.name}.` });
    } catch (e: any) {
      setMessage({ ok: false, text: e?.response?.data?.message || "Could not assign." });
    } finally {
      setBusy(null);
    }
  };

  const box = "rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900";
  const input = "h-9 rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white";
  const periodLabel = result
    ? period === "week"
      ? `${format(parseISO(result.period_start), "d MMM")} to ${format(parseISO(result.period_end), "d MMM yyyy")} (Mon-Fri)`
      : format(parseISO(result.period_start), "MMMM yyyy")
    : "";

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900 dark:text-white">Star Awards</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Only employees who meet every condition are listed for an award. ESSL and Hubstaff hours are judged separately and never added together.
        </p>
      </div>

      <StarNominations key={refresh} canDecide={isSuperAdmin} onDecided={load} />

      <div className="flex flex-wrap items-end gap-3">
        <div role="group" aria-label="Period type" className="flex gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
          {(["week", "month"] as const).map((p) => (
            <button key={p} type="button" aria-pressed={period === p} onClick={() => setPeriod(p)}
              className={`rounded-md px-3 py-1.5 text-sm font-semibold ${period === p ? "bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white" : "text-slate-600 dark:text-slate-300"}`}>
              {p === "week" ? "Weekly" : "Monthly"}
            </button>
          ))}
        </div>
        {period === "week" ? (
          <label className="flex flex-col gap-1 text-xs font-medium text-slate-600 dark:text-slate-400">
            Any day in the week
            <input type="date" value={week} max={format(addDays(new Date(), -1), "yyyy-MM-dd")} onChange={(e) => e.target.value && setWeek(e.target.value)} className={input} />
          </label>
        ) : (
          <label className="flex flex-col gap-1 text-xs font-medium text-slate-600 dark:text-slate-400">
            Month
            <input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} className={input} />
          </label>
        )}
        {periodLabel && <p className="pb-2 text-sm font-medium text-slate-700 dark:text-slate-300">{periodLabel}</p>}
      </div>

      <p role="status" className={`text-sm ${message?.ok ? "text-emerald-700 dark:text-emerald-400" : "text-red-600"}`}>{message?.text}</p>

      {loading ? (
        <PageLoader />
      ) : (
        result &&
        Object.entries(result.badges).map(([key, list]) => {
          const c = catalogue[key];
          const awardedCount = [...list.eligible, ...list.others].filter((p) => p.awarded).length;
          return (
            <section key={key} className={box}>
              <header className="border-b border-slate-200 px-5 py-4 dark:border-slate-800">
                <h2 className="text-base font-semibold text-slate-900 dark:text-white"><span aria-hidden="true">{c?.icon}</span> {c?.name}</h2>
                <p className="text-xs text-slate-600 dark:text-slate-400">Needs {c?.rule}.</p>
                <p className="mt-1 text-xs font-medium text-slate-700 dark:text-slate-300">
                  {list.eligible.length} eligible{awardedCount ? `, ${awardedCount} already awarded` : ""}
                </p>
              </header>

              {list.eligible.length === 0 ? (
                <p className="px-5 py-4 text-sm text-slate-700 dark:text-slate-300">No Eligible Employees</p>
              ) : (
                <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                  {list.eligible.map((p) => (
                    <li key={p.user_id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 text-sm">
                      <span className="w-6 font-semibold tabular-nums text-slate-500">{p.rank}</span>
                      <span className="min-w-0 flex-1">
                        <Link href={`/profile?employee_id=${p.user_id}`} className="font-medium text-slate-900 hover:underline dark:text-white">{p.name}</Link>
                        <span className="block text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                          {p.checks.map((k) => `${k.label} ${value(k, k.actual)}`).join(" · ")}
                        </span>
                      </span>
                      {p.awarded ? (
                        <span className="text-xs font-medium text-slate-600 dark:text-slate-400">Awarded</span>
                      ) : isSuperAdmin ? (
                        <button type="button" disabled={busy === `${key}:${p.user_id}`} onClick={() => assign(key, p)}
                          className="h-9 rounded-md bg-[var(--portal-primary-color)] px-4 text-sm font-semibold text-white disabled:opacity-50">
                          Assign award
                        </button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}

              {list.others.length > 0 && (
                <div className="border-t border-slate-200 dark:border-slate-800">
                  <button type="button" aria-expanded={open === key} onClick={() => setOpen(open === key ? null : key)}
                    className="w-full px-5 py-3 text-left text-sm font-medium text-slate-700 hover:underline dark:text-slate-300">
                    {open === key ? "Hide" : "Show"} {list.others.length} other employees and why they do not qualify
                  </button>
                  {open === key && (
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <caption className="sr-only">Employees who do not qualify for {c?.name}</caption>
                        <thead>
                          <tr className="text-xs text-slate-600 dark:text-slate-400">
                            <th scope="col" className="px-5 py-2 text-left">Employee</th>
                            <th scope="col" className="px-3 py-2 text-left">Result</th>
                            {list.others[0].checks.map((k) => <th key={k.key} scope="col" className="px-3 py-2 text-right whitespace-nowrap">{k.label} (need {need(k)})</th>)}
                            {isSuperAdmin && <th scope="col" className="px-5 py-2"><span className="sr-only">Override</span></th>}
                          </tr>
                        </thead>
                        <tbody>
                          {list.others.map((p) => (
                            <tr key={p.user_id} className="border-t border-slate-100 dark:border-slate-800">
                              <th scope="row" className="px-5 py-2 text-left font-medium text-slate-900 dark:text-white whitespace-nowrap">{p.name}</th>
                              <td className="px-3 py-2">
                                <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS[p.status]?.cls}`}>{STATUS[p.status]?.label}</span>
                                {p.reason && <span className="mt-0.5 block text-xs text-slate-600 dark:text-slate-400">{p.reason}</span>}
                              </td>
                              {p.checks.map((k) => (
                                <td key={k.key} className={`px-3 py-2 text-right tabular-nums whitespace-nowrap ${k.passed ? "text-emerald-700 dark:text-emerald-400" : "text-slate-700 dark:text-slate-300"}`}>
                                  {k.passed ? "Met " : ""}{value(k, k.actual)}
                                </td>
                              ))}
                              {isSuperAdmin && (
                                <td className="px-5 py-2 text-right">
                                  {p.awarded ? <span className="text-xs text-slate-600">Awarded</span> : result.finished && (
                                    <button type="button" onClick={() => setOverride({ badge: key, person: p, note: "" })}
                                      className="text-xs font-medium text-slate-700 underline dark:text-slate-300">Override</button>
                                  )}
                                </td>
                              )}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </section>
          );
        })
      )}

      {override && (
        <div role="dialog" aria-modal="true" aria-labelledby="override-title" className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form className={`${box} w-full max-w-md space-y-3 p-5`} onSubmit={(e) => { e.preventDefault(); assign(override.badge, override.person, override.note.trim()); }}>
            <h2 id="override-title" className="text-base font-semibold text-slate-900 dark:text-white">Manual override</h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              {override.person.name} does not meet the criteria for {catalogue[override.badge]?.name}. The calculated result stays as it is; this award is recorded as a manual override under your name.
            </p>
            <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">
              Reason (required)
              <textarea required maxLength={500} rows={3} value={override.note} onChange={(e) => setOverride({ ...override, note: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white p-2 text-sm dark:border-slate-700 dark:bg-slate-900" />
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setOverride(null)} className="h-9 rounded-md px-3 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800">Cancel</button>
              <button type="submit" disabled={!override.note.trim() || busy !== null} className="h-9 rounded-md bg-[var(--portal-primary-color)] px-4 text-sm font-semibold text-white disabled:opacity-50">Assign as override</button>
            </div>
          </form>
        </div>
      )}

      <section className={box}>
        <header className="border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">Awards given</h2>
          <p className="text-xs text-slate-600 dark:text-slate-400">Earlier automatic awards were given under the old rules; "Recheck" shows how they fare under the current ones. Nothing is removed.</p>
        </header>
        {given.length === 0 ? (
          <p className="px-5 py-4 text-sm text-slate-700 dark:text-slate-300">No awards given yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <caption className="sr-only">Awards given</caption>
              <thead>
                <tr className="text-xs text-slate-600 dark:text-slate-400">
                  {["Employee", "Award", "Period", "Type", "Assigned by", "Current rules"].map((h) => <th key={h} scope="col" className="px-4 py-2 text-left">{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {given.map((g) => {
                  const c = catalogue[g.badge];
                  return (
                    <tr key={g.id} className="border-t border-slate-100 dark:border-slate-800">
                      <td className="px-4 py-2 whitespace-nowrap">{g.user ? `${g.user.first_name} ${g.user.last_name}` : `#${g.user_id}`}</td>
                      <td className="px-4 py-2 whitespace-nowrap"><span aria-hidden="true">{c?.icon}</span> {c?.name ?? g.badge}</td>
                      <td className="px-4 py-2 whitespace-nowrap">{format(parseISO(g.period_start), "d MMM")} to {format(parseISO(g.period_end), "d MMM yyyy")}</td>
                      <td className="px-4 py-2">{TYPE[g.assignment_type] ?? g.assignment_type}{g.note ? <span className="block text-xs text-slate-600 dark:text-slate-400">{g.note}</span> : null}</td>
                      <td className="px-4 py-2 whitespace-nowrap">{g.assigner ? `${g.assigner.first_name} ${g.assigner.last_name}` : "-"}{g.assigned_at ? <span className="block text-xs text-slate-600 dark:text-slate-400">{format(parseISO(g.assigned_at), "d MMM yyyy")}</span> : null}</td>
                      <td className="px-4 py-2 whitespace-nowrap">{g.recheck ? <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS[g.recheck.status]?.cls}`}>{STATUS[g.recheck.status]?.label}</span> : "-"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
