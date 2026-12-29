"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useState } from "react";
import { TONE, fmt, type Block } from "./store";

/** What the middle of the dial says when no arc is pointed at. */
export interface DialCentre {
  eyebrow: string;
  title: string;
  big: string;
  sub: string;
  live?: boolean;
}

/**
 * A glass dial. With `minutes` it is a 24-hour clock: every block of the day is an arc and a needle points at now.
 * Without it the ring is a share chart: the arcs are parts of the whole and there is no needle.
 * Hover (or tap) an arc to read it in the centre.
 */

const C = 150;
const R = 112;
const SW = 15;

// Noon at the top: the day runs over the top of the ring, like the sun.
const angle = (m: number) => (m / 1440) * 360 + 90;
const pt = (m: number, r: number) => {
  const a = (angle(m) * Math.PI) / 180;
  return [C + r * Math.cos(a), C + r * Math.sin(a)];
};
const arc = (a: number, b: number, r: number) => {
  const [x0, y0] = pt(a, r);
  const [x1, y1] = pt(b, r);
  const large = b - a > 720 ? 1 : 0;
  return `M ${x0} ${y0} A ${r} ${r} 0 ${large} 1 ${x1} ${y1}`;
};
const mid = (b: Block) => (b.start + b.end) / 2;
export const span = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}h ${m % 60 ? `${m % 60}m` : ""}`.trim() : `${m}m`);

export default function DayDial({ blocks, minutes, centre, describe, size = 300 }: { blocks: Block[]; minutes?: number; centre: DialCentre; describe?: (b: Block) => DialCentre; size?: number }) {
  const [hover, setHover] = useState<string | null>(null);
  const clock = minutes !== undefined;
  const sorted = [...blocks].sort((a, b) => a.start - b.start);
  const shown = sorted.find((b) => b.id === hover) ?? null;
  const [dx, dy] = pt(minutes ?? 0, R);
  const { eyebrow, title, big, sub, live: on } = shown
    ? describe?.(shown) ?? { eyebrow: shown.live ? "Now" : "Earlier", title: shown.title, big: span(shown.end - shown.start), sub: `${fmt(shown.start)}–${shown.live ? "now" : fmt(shown.end)}`, live: shown.live }
    : centre;

  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <div className="absolute inset-[6%] rounded-full bg-[#0b1030]/30 backdrop-blur-xl" />
      <svg viewBox="0 0 300 300" className="relative h-full w-full overflow-visible">
        {/* Night band 22:00–06:00 */}
        <path d={arc(22 * 60, 30 * 60, R)} stroke="rgba(10,16,48,0.28)" strokeWidth={SW} fill="none" />
        <path d={arc(6 * 60, 22 * 60, R)} stroke="rgba(255,255,255,0.18)" strokeWidth={SW} fill="none" />

        {/* Hour ticks */}
        {clock && [0, 6, 12, 18].map((h) => {
          const [x0, y0] = pt(h * 60, R + SW / 2 + 4);
          const [x1, y1] = pt(h * 60, R + SW / 2 + (h % 6 === 0 ? 11 : 7));
          return <line key={h} x1={x0} y1={y0} x2={x1} y2={y1} stroke="#fff" strokeOpacity={h % 6 === 0 ? 0.9 : 0.4} strokeWidth={h % 6 === 0 ? 2 : 1.2} strokeLinecap="round" />;
        })}
        {clock && [0, 6, 12, 18].map((h) => {
          const [x, y] = pt(h * 60, R + SW / 2 + 22);
          return (
            <text key={h} x={x} y={y + 4} textAnchor="middle" fontSize="11" fontWeight="700" fill="#fff" fillOpacity="0.85" style={{ fontFamily: "var(--font-dl)" }}>
              {String(h).padStart(2, "0")}
            </text>
          );
        })}

        {/* Blocks */}
        {sorted.map((b, i) => {
          const live = !!b.live;
          const col = TONE[b.tone].ink === TONE.ink.ink ? "#ffc53d" : TONE[b.tone].ink;
          const isOn = hover === b.id;
          return (
            <g key={b.id} onMouseEnter={() => setHover(b.id)} onMouseLeave={() => setHover(null)} onClick={() => setHover(isOn ? null : b.id)} style={{ cursor: "pointer" }}>
              <path d={arc(b.start, b.end, R)} stroke="transparent" strokeWidth={SW + 14} fill="none" />
              {live && <path d={arc(b.start, b.end, R)} stroke={col} strokeWidth={SW + 12} strokeOpacity="0.35" fill="none" strokeLinecap="round" className="dl-breathe" />}
              <motion.path
                d={arc(Math.min(b.start + 3, mid(b)), Math.max(b.end - 3, mid(b) + 0.1), R)}
                stroke={col}
                strokeWidth={isOn ? SW + 5 : SW}
                strokeLinecap="round"
                fill="none"
                initial={{ pathLength: 0, opacity: 0 }}
                animate={{ pathLength: 1, opacity: 1 }}
                transition={{ delay: 0.3 + i * 0.08, duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
                style={{ transition: "stroke-width 0.2s" }}
              />
            </g>
          );
        })}

        {/* Needle + now dot */}
        {clock && <motion.g initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 1 }}>
          <circle cx={dx} cy={dy} r="11" fill="#fff" opacity="0.35" className="dl-breathe" style={{ transformOrigin: `${dx}px ${dy}px` }} />
          <circle cx={dx} cy={dy} r="6.5" fill="#fff" stroke="#e5486a" strokeWidth="3" />
        </motion.g>}
      </svg>

      {/* Centre */}
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <div className="relative flex h-[58%] w-[58%] flex-col items-center justify-center rounded-full bg-white px-3 text-center shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_10px_30px_-12px_rgba(10,16,48,0.5)]">
          <AnimatePresence mode="wait">
            <motion.div key={shown?.id ?? "free"} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.2 }} className="flex w-full flex-col items-center">
              <span className="flex items-center gap-1.5 text-[12px] font-semibold" style={{ color: "var(--dl-primary)" }}>
                {on && <span className="dl-live" />} {eyebrow}
              </span>
              <span className="mt-0.5 line-clamp-2 text-[12.5px] leading-tight font-semibold text-[var(--dl-ink)]">{title}</span>
              <span className="dl-display mt-1 text-[30px] leading-none text-[var(--dl-ink)] tabular-nums" style={{ fontSize: size < 260 ? 24 : 30 }}>{big}</span>
              <span className="mt-1 text-[12px] text-[var(--dl-ink-2)]">{sub}</span>
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}
