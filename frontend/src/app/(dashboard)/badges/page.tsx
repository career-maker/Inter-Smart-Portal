"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { format, parseISO } from "date-fns";
import api from "@/services/api";
import { PageLoader } from "@/components/ui/PageLoader";

type Catalogue = Record<string, { name: string; icon: string; period: "week" | "month"; rule: string }>;
type Row = {
  id: number;
  user_id: number;
  badge: string;
  period_start: string;
  period_end: string;
  created_at: string;
  metrics: { essl_minutes?: number; hubstaff_minutes?: number; average_activity?: number | null } | null;
  user: { id: number; first_name: string; last_name: string; employee_code?: string; designation?: string } | null;
};

// One decimal at most; stored figures can carry float noise (71.90000000000002).
const pct = (v?: number | null) => (v == null ? "-" : `${Number(v.toFixed(1))}%`);
const hours = (m?: number) => (m == null ? "-" : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`);

/** Admin list of every automatic badge given, with the figures it was judged on. */
export default function BadgesPage() {
  const [rows, setRows] = useState<Row[]>([]);
  const [catalogue, setCatalogue] = useState<Catalogue>({});
  const [badge, setBadge] = useState("");
  const [month, setMonth] = useState(""); // yyyy-MM, filters by the period's start
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    setLoading(true);
    const params: Record<string, string> = {};
    if (badge) params.badge = badge;
    if (month) {
      const start = parseISO(`${month}-01`);
      params.from = format(start, "yyyy-MM-dd");
      params.to = format(new Date(start.getFullYear(), start.getMonth() + 1, 0), "yyyy-MM-dd");
    }
    api.get("/badges/all", { params })
      .then((r) => { setRows(r.data.data); setCatalogue(r.data.catalogue); setError(""); })
      .catch((e) => setError(e?.response?.status === 403 ? "Only admins can see this page." : "Could not load badges."))
      .finally(() => setLoading(false));
  }, [badge, month]);

  const when = (r: Row) =>
    catalogue[r.badge]?.period === "month"
      ? format(parseISO(r.period_start), "MMMM yyyy")
      : `${format(parseISO(r.period_start), "d MMM")} to ${format(parseISO(r.period_end), "d MMM yyyy")}`;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900 dark:text-white">Badges</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">Employees who earned automatic badges from ESSL and Hubstaff time.</p>
      </div>

      <div className="flex flex-wrap gap-3">
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-600 dark:text-slate-400">
          Badge
          <select value={badge} onChange={(e) => setBadge(e.target.value)} className="h-9 rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white">
            <option value="">All badges</option>
            {Object.entries(catalogue).map(([k, c]) => (
              <option key={k} value={k}>{c.icon} {c.name}</option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-slate-600 dark:text-slate-400">
          Period starting in
          <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="h-9 rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white" />
        </label>
        {(badge || month) && (
          <button type="button" onClick={() => { setBadge(""); setMonth(""); }} className="self-end h-9 rounded-md px-3 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800">
            Clear filters
          </button>
        )}
      </div>

      {loading ? (
        <PageLoader />
      ) : error ? (
        <p role="alert" className="text-sm text-red-600">{error}</p>
      ) : rows.length === 0 ? (
        <p className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">No badges given yet for this selection.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <table className="w-full text-sm">
            <caption className="sr-only">Badges earned</caption>
            <thead>
              <tr>
                <th scope="col" className="px-4 py-3 text-left">Employee</th>
                <th scope="col" className="px-4 py-3 text-left">Badge</th>
                <th scope="col" className="px-4 py-3 text-left">Period</th>
                <th scope="col" className="px-4 py-3 text-right">ESSL</th>
                <th scope="col" className="px-4 py-3 text-right">Hubstaff</th>
                <th scope="col" className="px-4 py-3 text-right">Activity</th>
                <th scope="col" className="px-4 py-3 text-left">Awarded on</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const c = catalogue[r.badge];
                const name = r.user ? `${r.user.first_name} ${r.user.last_name}`.trim() : `Employee #${r.user_id}`;
                return (
                  <tr key={r.id} className="border-t border-slate-100 dark:border-slate-800">
                    <td className="px-4 py-3">
                      <Link href={`/profile?employee_id=${r.user_id}`} className="font-medium text-slate-900 hover:underline dark:text-white">{name}</Link>
                      {r.user?.designation && <div className="text-xs text-slate-500">{r.user.designation}{r.user.employee_code ? ` • ${r.user.employee_code}` : ""}</div>}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap"><span aria-hidden="true">{c?.icon}</span> {c?.name ?? r.badge}</td>
                    <td className="px-4 py-3 whitespace-nowrap">{when(r)}</td>
                    <td className="px-4 py-3 text-right tabular-nums whitespace-nowrap">{hours(r.metrics?.essl_minutes)}</td>
                    <td className="px-4 py-3 text-right tabular-nums whitespace-nowrap">{hours(r.metrics?.hubstaff_minutes)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{pct(r.metrics?.average_activity)}</td>
                    <td className="px-4 py-3 whitespace-nowrap">{format(parseISO(r.created_at), "d MMM yyyy")}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
