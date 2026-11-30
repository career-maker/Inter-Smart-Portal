"use client";

import { useEffect, useState } from "react";
import { format, parseISO } from "date-fns";
import api from "@/services/api";

type Earned = { id: number; badge: string; period_start: string; period_end: string };
type Catalogue = Record<string, { name: string; icon: string; period: "week" | "month"; rule: string }>;

const when = (b: Earned, period?: string) =>
  period === "month"
    ? format(parseISO(b.period_start), "MMMM yyyy")
    : `${format(parseISO(b.period_start), "d MMM")} to ${format(parseISO(b.period_end), "d MMM yyyy")}`;

/** Automatic badges an employee has earned so far: a count per badge and the recent awards. */
export default function BadgesSection({ userId }: { userId?: string | number | null }) {
  const [data, setData] = useState<{ data: Earned[]; counts: Record<string, number>; catalogue: Catalogue } | null>(null);

  useEffect(() => {
    api.get("/badges", { params: userId ? { user_id: userId } : {} })
      .then((r) => setData(r.data))
      .catch(() => setData(null));
  }, [userId]);

  if (!data) return null;
  const keys = Object.keys(data.catalogue);

  return (
    <section id="badges" aria-labelledby="badges-title" className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/80">
      <header className="flex items-center justify-between gap-3 px-6 py-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h2 id="badges-title" className="text-base font-semibold text-slate-900 dark:text-white">Badges</h2>
          <p className="text-xs text-slate-600 dark:text-slate-400">Earned automatically from ESSL and Hubstaff time</p>
        </div>
        <span className="text-sm font-medium tabular-nums text-slate-700 dark:text-slate-300">{data.data.length} earned</span>
      </header>

      <ul className="grid gap-3 p-6 sm:grid-cols-2">
        {keys.map((k) => {
          const c = data.catalogue[k];
          const n = data.counts[k] || 0;
          return (
            <li key={k} className={`flex gap-3 rounded-lg border p-4 ${n ? "border-amber-200 bg-amber-50/60 dark:border-amber-500/30 dark:bg-amber-500/10" : "border-slate-200 dark:border-slate-800"}`}>
              <span aria-hidden="true" className={`text-2xl leading-none ${n ? "" : "grayscale opacity-50"}`}>{c.icon}</span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  {c.name} <span className="font-normal text-slate-500">· {c.period === "week" ? "weekly" : "monthly"}</span>
                </p>
                <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">{c.rule}</p>
                <p className="mt-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 tabular-nums">
                  {n ? `Earned ${n} ${n === 1 ? "time" : "times"}` : "Not earned yet"}
                </p>
              </div>
            </li>
          );
        })}
      </ul>

      {data.data.length > 0 && (
        <div className="px-6 pb-6">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white mb-2">Recent badges</h3>
          <ul className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
            {data.data.slice(0, 10).map((b) => {
              const c = data.catalogue[b.badge];
              return (
                <li key={b.id} className="flex items-center justify-between gap-3 py-2">
                  <span className="text-slate-900 dark:text-white"><span aria-hidden="true">{c?.icon} </span>{c?.name || b.badge}</span>
                  <span className="text-slate-600 dark:text-slate-400 text-xs">{when(b, c?.period)}</span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
