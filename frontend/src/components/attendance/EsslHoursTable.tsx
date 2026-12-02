"use client";

import { useMemo, useState } from "react";
import { eachMonthOfInterval, format, parseISO } from "date-fns";

const hours = (minutes: number) => `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;

/** Total ESSL hours of each employee for every month of the range. Click a column heading to sort. */
export function EsslHoursTable({ employees, start, end }: { employees: any[]; start: string; end: string }) {
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 }>({ key: "name", dir: 1 });
  const months = useMemo(
    () => (start && end ? eachMonthOfInterval({ start: parseISO(start), end: parseISO(end) }).map((d) => format(d, "yyyy-MM")) : []),
    [start, end]
  );

  const rows = useMemo(
    () =>
      employees.map((emp) => {
        const byMonth: Record<string, number> = {};
        let total = 0;
        for (const day of emp.daily_status || []) {
          const minutes = Number(day.total_working_minutes) || 0;
          const month = String(day.date).slice(0, 7);
          byMonth[month] = (byMonth[month] || 0) + minutes;
          total += minutes;
        }
        return { id: emp.id, name: `${emp.first_name || ""} ${emp.last_name || ""}`.trim(), code: emp.employee_code || "", team: emp.team?.name || "", byMonth, total };
      }),
    [employees]
  );

  const sorted = [...rows].sort((a, b) => {
    const value = (r: (typeof rows)[number]) =>
      sort.key === "name" ? r.name : sort.key === "team" ? r.team : sort.key === "total" ? r.total : r.byMonth[sort.key] || 0;
    const x = value(a);
    const y = value(b);
    const cmp = typeof x === "number" ? x - (y as number) : x.localeCompare(y as string);
    return cmp * sort.dir || a.name.localeCompare(b.name);
  });

  const heading = (key: string, label: string, numeric = false) => (
    <th key={key} scope="col" aria-sort={sort.key === key ? (sort.dir === 1 ? "ascending" : "descending") : "none"} className="p-0">
      <button
        type="button"
        // Hours start with the most; names start from A.
        onClick={() => setSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : numeric ? -1 : 1 }))}
        className={`w-full px-3 py-3 font-semibold whitespace-nowrap cursor-pointer hover:underline ${numeric ? "text-right" : "text-left"}`}
      >
        {label}
        <span aria-hidden="true">{sort.key === key ? (sort.dir === 1 ? " \u25b2" : " \u25bc") : ""}</span>
      </button>
    </th>
  );

  if (rows.length === 0) return <p className="py-8 text-center text-xs text-slate-500">No employees match the search.</p>;

  return (
    <div className="border border-slate-200 dark:border-slate-700/80 rounded-xl overflow-x-auto bg-white dark:bg-slate-900">
      <table className="w-full text-sm">
        <caption className="sr-only">Total ESSL hours per employee per month, {start} to {end}</caption>
        <thead className="bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300">
          <tr>
            {heading("name", "Employee")}
            {heading("team", "Department")}
            {months.map((m) => heading(m, format(parseISO(`${m}-01`), "MMM yyyy"), true))}
            {heading("total", "Total", true)}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {sorted.map((r) => (
            <tr key={r.id}>
              <th scope="row" className="px-3 py-2.5 text-left font-medium text-slate-900 dark:text-white whitespace-nowrap">
                {r.name}
                {r.code && <span className="ml-2 font-mono text-xs font-normal text-slate-500">{r.code}</span>}
              </th>
              <td className="px-3 py-2.5 text-slate-600 dark:text-slate-300 whitespace-nowrap">{r.team || "-"}</td>
              {months.map((m) => (
                <td key={m} className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">{hours(r.byMonth[m] || 0)}</td>
              ))}
              <td className="px-3 py-2.5 text-right font-semibold tabular-nums whitespace-nowrap">{hours(r.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
