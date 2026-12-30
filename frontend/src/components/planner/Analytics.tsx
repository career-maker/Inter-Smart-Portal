"use client";

import { useMemo, useRef, useState } from "react";
import { CalendarRange3D, LayoutGrid3D } from "@/components/ui/icons3d";
import { CountUp, Delta, Radar, Segmented, Tooltip, Treemap, type TipApi } from "@/components/dashboard/AnalyticsBento";
import { useAnalyticsCards } from "@/components/dashboard/AttendanceAnalytics";
import { PlannerHead } from "./Celebrations";
import { TONE, type Tone } from "./store";

const FONT = "Geist, Inter, ui-sans-serif, sans-serif";
const BAND: Record<string, Tone> = { high: "green", mid: "sun", low: "coral" };

/** Attendance by department as tiles, and leave days round a dial of the year, in the Planner's colours. */
export function PlannerAnalytics() {
  const { cards, failed } = useAnalyticsCards();
  const tip = useRef<TipApi | null>(null);
  const [period, setPeriod] = useState(0);
  const [year, setYear] = useState(0);
  // keeps the same object while the dashboard clock ticks, so the tiles do not restart
  const byTeam = useMemo(() => cards && { ...cards.categories, groups: cards.categories.groups.map((g) => ({ ...g, color: TONE[BAND[g.id]].ink, fill: TONE[BAND[g.id]].bg, ink: "dark" as const })) }, [cards]);

  if (failed) return <p role="status" className="dl dl-card p-6 text-sm text-[var(--dl-ink-2)]">Department and leave charts could not be loaded. Refresh the page to try again.</p>;
  if (!cards || !byTeam) return <div role="status" aria-label="Loading charts" className="dl dl-card h-[560px]" />;
  const leave = cards.seasonality, shown = leave.years[year];

  return (
    <div className="dl grid grid-cols-1 gap-6 xl:grid-cols-12">
      <section className="dl-card @container flex min-w-0 flex-col p-5 sm:p-6 xl:col-span-7" aria-label={byTeam.title}>
        <PlannerHead icon={LayoutGrid3D} tone="blue" title={byTeam.title} sub="Bigger tile, more people present" right={
          <ul className="hidden flex-wrap justify-end gap-x-4 gap-y-1 pt-1.5 text-[13px] text-[var(--dl-ink-2)] @min-[560px]:flex">{byTeam.groups.map((g) => <Key key={g.id} name={g.name} color={g.color} />)}</ul>
        } />
        <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-[var(--dl-ink-2)] @min-[560px]:hidden">{byTeam.groups.map((g) => <Key key={g.id} name={g.name} color={g.color} />)}</ul>
        <div role="group" aria-label="Period" className="mb-3 grid grid-cols-3 gap-2 sm:gap-3">
          {byTeam.periods.map((p, i) => (
            <button key={p.label} type="button" aria-pressed={i === period} onClick={() => setPeriod(i)} className={`dl-pick min-w-0 cursor-pointer p-2.5 text-left sm:p-4 ${i === period ? "is-on" : ""}`}>
              <span className="block text-[13px] leading-[18px] font-medium text-[var(--dl-ink-2)]">{p.label}</span>
              <span className="mt-1 flex flex-wrap items-baseline gap-x-2"><span className="dl-display text-[28px] leading-8 text-[var(--dl-ink)] tabular-nums"><CountUp value={p.total} /></span><Delta className="text-[13px]">{p.delta}</Delta></span>
              <span className="mt-0.5 hidden text-[12px] text-[var(--dl-ink-2)] @min-[560px]:block">{p.compare}</span>
            </button>
          ))}
        </div>
        <Treemap data={byTeam} period={period} mono={FONT} tip={tip} neat />
        {byTeam.table && (
          <div className="mt-5 overflow-x-auto"><table data-no-cards className="dl-figures w-full table-fixed text-[14px]">
            <colgroup><col className="w-[52px]" /><col className="w-[32%] sm:w-[43%]" /><col className="w-[20%] sm:w-[19%]" /><col className="w-[18%] sm:w-[17%]" /><col className="w-[30%] sm:w-[21%]" /></colgroup>
            <thead><tr>{byTeam.table.columns.map((h, i) => <th key={h} scope="col" className={i ? "text-right" : "text-left"}>{h}</th>)}</tr></thead>
            <tbody>{byTeam.table.rows.map((r) => <tr key={r.label}><th scope="row" className="truncate text-left" title={r.label}>{r.label}</th>{r.values.map((v, i) => <td key={i} className="text-right tabular-nums">{v}</td>)}</tr>)}</tbody>
          </table></div>
        )}
      </section>

      <section className="dl-card flex min-w-0 flex-col p-5 sm:p-6 xl:col-span-5" aria-label={leave.title}>
        <PlannerHead icon={CalendarRange3D} tone="violet" title={leave.title} sub="Approved leave, further out means more days" right={leave.years.length > 1 ? <Segmented label="Year" items={leave.years.map((y) => y.label)} value={year} onChange={setYear} /> : <span className="rounded-full bg-[var(--dl-surface-2)] px-3 py-1.5 text-[13px] font-semibold text-[var(--dl-ink)]">{shown.label}</span>} />
        <div className="flex flex-1 items-center"><Radar values={shown.values} unit={leave.unit} axis={leave.axis!} year={shown.label} color={TONE.blue.ink} prefix="" mono={FONT} tip={tip} fromZero /></div>
        <dl className="mt-4 grid grid-cols-2 gap-3">
          {shown.stats.map((s) => (
            <div key={s.label} className="min-w-0 rounded-2xl bg-[var(--dl-surface-2)] p-4">
              <dt className="truncate text-[13px] font-medium text-[var(--dl-ink-2)]">{s.label}</dt>
              <dd className="mt-1 flex flex-wrap items-baseline gap-x-2"><span className="dl-display text-[28px] leading-8 text-[var(--dl-ink)] tabular-nums">{Number(s.value.toFixed(1))}</span><Delta plain className="text-[13px]">{s.delta}</Delta></dd>
              <dd className="mt-0.5 text-[12px] text-[var(--dl-ink-2)]">{s.note}</dd>
            </div>
          ))}
        </dl>
        <dl className="mt-3 text-[14px]">
          {shown.rows.map((r) => <div key={r.label} className="flex justify-between gap-4 border-b border-[var(--dl-line)] py-3 last:border-0 last:pb-0"><dt className="text-[var(--dl-ink-2)]">{r.label}</dt><dd className="text-right font-medium text-[var(--dl-ink)] tabular-nums">{r.value}</dd></div>)}
        </dl>
      </section>
      <Tooltip apiRef={tip} mono={FONT} />
    </div>
  );
}

const Key = ({ name, color }: { name: string; color: string }) => <li className="flex items-center gap-2 whitespace-nowrap"><span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ background: color }} />{name}</li>;
