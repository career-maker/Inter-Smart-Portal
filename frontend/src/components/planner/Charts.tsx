"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import { ChartColumn3D, ChartPie3D } from "@/components/ui/icons3d";
import { RoyalAvatar, RoyalName } from "@/components/ui/RoyalAvatar";
import { PlannerHead } from "./Celebrations";
import { TONE, type Tone } from "./store";

/** The people with the most awards as gradient bars standing over their photos. */
export function AwardBars({ leaders }: { leaders: { user_id: number; name: string; employee_code?: string; profile_photo_path?: string | null; total_achievements: number }[] }) {
  const top = Math.max(1, ...leaders.map((l) => l.total_achievements)), mean = leaders.reduce((n, l) => n + l.total_achievements, 0) / Math.max(1, leaders.length);
  const tones: Tone[] = ["coral", "blue", "sun", "violet", "green", "sky"], H = 150;
  return (
    <div className="dl relative mt-2 grid gap-2" style={{ gridTemplateColumns: `repeat(${leaders.length}, minmax(0, 1fr))` }}>
      {leaders.length > 1 && <span aria-hidden="true" className="pointer-events-none absolute inset-x-0 border-t border-dashed border-[#a9b2cc]" style={{ top: H - (mean / top) * H }}><span className="absolute right-0 bottom-0.5 bg-white pl-1 text-[12px] text-[var(--dl-ink-2)]">average {Number.isInteger(mean) ? mean : mean.toFixed(1)}</span></span>}
      {leaders.map((l, i) => (
        <div key={l.user_id} className="flex min-w-0 flex-col items-center" title={`${l.name}: ${l.total_achievements} ${l.total_achievements === 1 ? "award" : "awards"}`}>
          <div className="flex w-full items-end justify-center" style={{ height: H }}>
            <motion.div className="relative flex w-14 max-w-full justify-center overflow-hidden rounded-t-[16px] rounded-b-[6px] pt-2" style={{ background: TONE[tones[i % 6]].bg, color: tones[i % 6] === "sun" ? "#3a2500" : "#fff" }}
              initial={{ height: 0 }} animate={{ height: Math.max(40, (l.total_achievements / top) * H) }} transition={{ duration: 0.8, delay: 0.1 + i * 0.08, ease: [0.22, 1, 0.36, 1] }}>
              <span aria-hidden="true" className="absolute -top-4 -right-4 h-10 w-10 rounded-full bg-white/20" /><span className="dl-display relative text-[24px] leading-7">{l.total_achievements}</span>
            </motion.div>
          </div>
          <RoyalAvatar src={l.profile_photo_path ?? undefined} name={l.name} userId={l.user_id} employeeCode={l.employee_code} className="mt-3 h-9 w-9 rounded-full" />
          <span className="mt-1.5 w-full truncate text-center text-[13px] font-semibold text-[var(--dl-ink)]"><RoyalName name={l.name.split(" ")[0]} userId={l.user_id} showCrownIcon={false} /></span>
        </div>
      ))}
    </div>
  );
}
export const AwardHead = ({ leader, total, right }: { leader?: string; total: number; right: React.ReactNode }) => (
  <PlannerHead icon={ChartColumn3D} tone="blue" title="Hall of Fame" right={right} sub={leader ? <><span className="font-semibold text-[#c92f52]">{leader}</span> is leading, {total} {total === 1 ? "award" : "awards"} in all</> : "No awards recorded yet"} />
);

/** A thick ring with round ends, its total in the middle and a list beside it. Point at a slice to read it. */
export function PlannerDonut({ title, sub, parts, total, unit }: { title: string; sub: string; parts: { name: string; value: number; tone: Tone | "track" }[]; total: number; unit: string }) {
  const [on, setOn] = useState<string | null>(null);
  const R = 70, W = 26, C = 2 * Math.PI * R, sum = Math.max(1, parts.reduce((n, p) => n + p.value, 0)), at = parts.find((p) => p.name === on);
  const ink = (t: Tone | "track") => (t === "track" ? "#cfd5e6" : TONE[t].ink);
  let from = 0;
  const arcs = parts.filter((p) => p.value > 0).map((p) => { const a = from; from += p.value / sum; return { ...p, a, share: p.value / sum }; });
  return (
    <section className="dl dl-card flex h-full flex-col p-5 sm:p-6" aria-label={title}>
      <PlannerHead icon={ChartPie3D} tone="violet" title={title} sub={sub} />
      <div className="flex flex-1 flex-wrap items-center justify-center gap-x-8 gap-y-4" onMouseLeave={() => setOn(null)}>
        <div className="relative h-[196px] w-[196px] shrink-0">
          <svg viewBox="0 0 196 196" className="h-full w-full -rotate-90" role="img" aria-label={parts.map((p) => `${p.name} ${p.value}`).join(", ")}>
            {/* drawn last to first, so each round end lies over the slice after it */}
            {[...arcs].reverse().map((p) => (
              <motion.circle key={p.name} cx="98" cy="98" r={R} fill="none" stroke={ink(p.tone)} strokeLinecap={arcs.length > 1 ? "round" : "butt"} strokeWidth={on === p.name ? W + 6 : W} onMouseEnter={() => setOn(p.name)}
                style={{ rotate: p.a * 360, transformOrigin: "98px 98px", transition: "stroke-width .2s" }} initial={{ strokeDasharray: `0 ${C}` }} animate={{ strokeDasharray: `${Math.max(0.1, p.share * C)} ${C}` }} transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }} />
            ))}
          </svg>
          <span className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center"><span className="max-w-[92px] text-center text-[12px] leading-4 text-[var(--dl-ink-2)]">{at?.name ?? "In all"}</span><span className="dl-display text-[34px] leading-9 text-[var(--dl-ink)]">{at?.value ?? total}</span><span className="text-[12px] text-[var(--dl-ink-2)]">{unit}</span></span>
        </div>
        <ul className="min-w-[180px] flex-1">
          {parts.map((p) => <li key={p.name} onMouseEnter={() => setOn(p.name)} className="flex items-center gap-2.5 py-1.5 text-[14px]"><span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: ink(p.tone) }} /><span className="min-w-0 flex-1 font-medium text-[var(--dl-ink)]">{p.name}</span><span className="tabular-nums text-[var(--dl-ink-2)]">{p.value}</span></li>)}
        </ul>
      </div>
    </section>
  );
}

const GRADIENTS: [string, string, string][] = [["blue", "#4f6bff", "#2f45d6"], ["sky", "#5ec8ff", "#1d8fe1"], ["green", "#2fd39a", "#0e9f6e"], ["teal", "#4fd8cc", "#14a39a"], ["sun", "#ffd25e", "#f5a700"], ["orange", "#ffb066", "#f07a1a"], ["coral", "#ff8fa6", "#e5486a"], ["red", "#ff8a80", "#e5404a"], ["ink", "#6b75a3", "#3a4370"]];
/** Colour fills for every chart in the portal; themes.css points the chart shapes at them. */
export const ChartFills = () => <svg width="0" height="0" className="absolute" aria-hidden="true"><defs>{GRADIENTS.map(([n, a, b]) => <linearGradient key={n} id={`dl-g-${n}`} x1="0" y1="0" x2="0.3" y2="1"><stop offset="0" stopColor={a} /><stop offset="1" stopColor={b} /></linearGradient>)}</defs></svg>;
