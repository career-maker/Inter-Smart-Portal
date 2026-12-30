"use client";

import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { addDays, format, parseISO, startOfWeek, subDays, subWeeks } from "date-fns";
import { CalendarRange3D, ChartColumn3D } from "@/components/ui/icons3d";
import api from "@/services/api";
import { span } from "./DayDial";
import { PlannerHead } from "./Celebrations";

const WEEKS = 12;
const SHADES = ["#eef0f6", "#c9ebff", "#7fccfa", "#3b9ae8", "#2f45d6"];
/** 0 nothing, then one shade darker for every two and a half hours or so, darkest from eight hours. */
const shade = (m: number) => (m <= 0 ? 0 : m < 180 ? 1 : m < 330 ? 2 : m < 480 ? 3 : 4);

/** The last twelve weeks of one person's working time: a square for each day, and the last fourteen days as bars. */
export function PlannerHoursHistory({ userId, name }: { userId: number; name?: string }) {
  const [got, setGot] = useState<{ id: number; days: Record<string, number> } | null>(null);
  const [on, setOn] = useState<string | null>(null);
  const end = new Date(), first = startOfWeek(subWeeks(end, WEEKS - 1), { weekStartsOn: 1 }), key = (d: Date) => format(d, "yyyy-MM-dd");

  useEffect(() => {
    let gone = false;
    const to = new Date(), from = startOfWeek(subWeeks(to, WEEKS - 1), { weekStartsOn: 1 });
    api.get("/reports/attendance-summary", { params: { start_date: format(from, "yyyy-MM-dd"), end_date: format(to, "yyyy-MM-dd"), user_id: userId } })
      .then((r) => !gone && setGot({ id: userId, days: Object.fromEntries((r.data?.data?.[0]?.daily_status ?? []).map((d: { date: string; total_working_minutes?: number | null }) => [d.date, Math.round(Number(d.total_working_minutes) || 0)])) }))
      .catch(() => {}); // an extra view: the page works without it
    return () => { gone = true; };
  }, [userId]);
  if (!got || got.id !== userId || !Object.keys(got.days).length) return null;

  const { days } = got, all = Object.entries(days), done = all.filter(([d, m]) => m > 0 && d < key(end));
  const total = done.reduce((n, [, m]) => n + m, 0), mean = done.length ? Math.round(total / done.length) : 0, best = Math.max(0, ...done.map(([, m]) => m));
  const last = Array.from({ length: 14 }, (_, i) => key(subDays(end, 13 - i))), top = Math.max(480, ...last.map((d) => days[d] ?? 0));
  const say = (d: string | null, rest: string) => (d ? `${format(parseISO(d), "EEE d MMM")}: ${days[d] ? span(days[d]) : "no work"}` : rest);
  const whose = name ? `${name}'s` : "Your";
  return (
    <div className="dl grid grid-cols-1 gap-5 lg:grid-cols-2" onMouseLeave={() => setOn(null)}>
      <section className="dl-card p-5 sm:p-6" aria-label="Last twelve weeks">
        <PlannerHead icon={CalendarRange3D} tone="sky" title="Last 12 weeks" sub={say(on, "One square a day, darker means more hours")} />
        <div className="flex gap-2">
          <div aria-hidden="true" className="grid grid-rows-7 gap-1 text-[12px] text-[var(--dl-ink-2)]">{["Mon", "", "Wed", "", "Fri", "", "Sun"].map((d, i) => <span key={i} className="flex items-center">{d}</span>)}</div>
          <div className="grid flex-1 grid-flow-col grid-rows-7 gap-1" role="img" aria-label={`${done.length} days worked, ${span(mean)} a day on average`}>
            {Array.from({ length: WEEKS * 7 }, (_, i) => { const d = key(addDays(first, i)), later = d > key(end); return <motion.span key={d} initial={{ opacity: 0, scale: 0.4 }} animate={{ opacity: later ? 0.35 : 1, scale: 1 }} transition={{ delay: Math.floor(i / 7) * 0.03, duration: 0.3 }} onMouseEnter={() => !later && setOn(d)} title={later ? undefined : say(d, "")} className="aspect-square max-h-7 min-h-4 w-full rounded-[6px]" style={{ background: SHADES[shade(days[d] ?? 0)], outline: d === key(end) ? "2px solid #2f45d6" : undefined, outlineOffset: 1 }} />; })}
          </div>
        </div>
        <p aria-hidden="true" className="mt-3 flex items-center justify-end gap-1.5 text-[12px] text-[var(--dl-ink-2)]">Less{SHADES.map((c) => <span key={c} className="h-3 w-3 rounded-[4px]" style={{ background: c }} />)}More</p>
        <dl className="mt-4 grid grid-cols-3 gap-2.5">
          {[["Longest day", span(best), "#1d8fe1"], ["Days worked", String(done.length), "#0e9f6e"], ["Average", mean ? span(mean) : "-", "#7c5cff"]].map(([k, v, c]) => <div key={k} className="rounded-2xl bg-[var(--dl-surface-2)] p-3.5"><dt className="flex items-center gap-1.5 text-[12px] font-semibold text-[var(--dl-ink-2)]"><span aria-hidden="true" className="h-1.5 w-1.5 rounded-full" style={{ background: c }} />{k}</dt><dd className="dl-display mt-1 text-[24px] leading-7 text-[var(--dl-ink)]">{v}</dd></div>)}
        </dl>
      </section>
      <section className="dl-card flex flex-col p-5 sm:p-6" aria-label="Last fourteen days">
        <PlannerHead icon={ChartColumn3D} tone="green" title={`${whose} last 14 days`} sub={say(on, mean ? `${span(mean)} a day on average over 12 weeks` : "Hours worked each day")} />
        <div className="relative flex min-h-[250px] flex-1 items-end gap-1.5 sm:gap-2.5">
          {mean > 0 && <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 z-[1] border-t border-dashed border-[#7d88ab]" style={{ bottom: `calc((100% - 28px) * ${mean / top} + 28px)` }}><span className="absolute bottom-0.5 left-0 bg-white pr-1 text-[12px] text-[var(--dl-ink-2)]">average</span></span>}
          {last.map((d, i) => { const m = days[d] ?? 0, today = i === 13; return (
            <div key={d} className="flex h-full min-w-0 flex-1 flex-col justify-end" title={say(d, "")} onMouseEnter={() => setOn(d)}>
              <motion.span className="w-full rounded-t-[9px] rounded-b-[4px]" initial={{ height: 0 }} animate={{ height: m ? `calc((100% - 28px) * ${m / top})` : 3 }} transition={{ duration: 0.7, delay: i * 0.03, ease: [0.22, 1, 0.36, 1] }} style={{ background: !m ? "#cfd5e6" : today ? "linear-gradient(150deg,#7c5cff,#2f45d6)" : "linear-gradient(150deg,#5ec8ff,#1d8fe1)" }} />
              <span className={`mt-1.5 h-[22px] text-center text-[12px] tabular-nums ${today ? "font-semibold text-[var(--dl-primary)]" : "text-[var(--dl-ink-2)]"}`}>{format(parseISO(d), "d")}</span>
            </div>
          ); })}
        </div>
      </section>
    </div>
  );
}
