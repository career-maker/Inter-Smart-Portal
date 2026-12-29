"use client";

import { useEffect, useId, useState, useSyncExternalStore } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Bell, BellOff, Droplet, Plus, Undo2, X } from "lucide-react";
import { useAuthStore } from "@/store/auth";
import { officeMinutes } from "@/lib/dayBlocks";
import { GLASS_ML, GOAL, onDay, shouldNudge, thirsty, type WaterDay } from "@/lib/water";
import { burst } from "./motion";
import { fmt } from "./store";

// Each person's glasses are kept in their own browser, under their own id. Nothing is sent to the server.
const subs = new Set<() => void>();
const keyOf = (id?: number) => `planner_water_${id ?? "me"}`;
const read = (key: string) => { try { return localStorage.getItem(key) ?? ""; } catch { return ""; } };
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());

function useWater() {
  const key = keyOf(useAuthStore((s) => s.user?.id));
  const raw = useSyncExternalStore((f) => { subs.add(f); window.addEventListener("storage", f); return () => { subs.delete(f); window.removeEventListener("storage", f); }; }, () => read(key), () => "");
  const [now, setNow] = useState(() => officeMinutes(new Date()));
  useEffect(() => {
    const id = setInterval(() => setNow(officeMinutes(new Date())), 30_000);
    return () => clearInterval(id);
  }, []);
  let saved: WaterDay | null = null;
  try { saved = raw ? JSON.parse(raw) : null; } catch { /* unreadable: start the day again */ }
  const w = onDay(saved, today());
  const save = (next: Partial<WaterDay>) => {
    try { localStorage.setItem(key, JSON.stringify({ ...w, ...next })); } catch { /* storage blocked */ }
    subs.forEach((f) => f());
  };
  return { w, now, save, drink: () => save({ glasses: [...w.glasses, officeMinutes(new Date())].slice(0, GOAL + 4) }) };
}

const BODY = "M58 52 V66 C58 78 22 84 22 122 V276 Q22 296 42 296 H118 Q138 296 138 276 V122 C138 84 102 78 102 66 V52 Z";

/** A bottle that fills up a glass at a time, and says when the next one is due. */
export function PlannerWater() {
  const { w, now, save, drink } = useWater();
  const clip = useId();
  const n = w.glasses.length, last = w.glasses[n - 1], due = thirsty(w, now), level = 292 - 206 * Math.min(1, n / GOAL);
  return (
    <section className="dl dl-card flex h-full flex-col p-5 sm:p-6" aria-label="Water">
      <div className="flex items-start gap-3">
        <span className="dl-badge" style={{ background: "var(--dl-soft-sky)", color: "var(--dl-tone-sky)" }}><Droplet className="h-[18px] w-[18px]" /></span>
        <div className="min-w-0 flex-1">
          <h2 className="dl-head">Water</h2>
          <p className="mt-0.5 text-[13px] text-[var(--dl-ink-2)]">{n} of {GOAL} glasses</p>
        </div>
        {n > 0 && <button type="button" onClick={() => save({ glasses: w.glasses.slice(0, -1) })} className="dl-btn dl-btn-ghost !h-9 !px-3.5"><Undo2 className="h-3.5 w-3.5" />Undo</button>}
        <button type="button" onClick={() => save({ quiet: !w.quiet })} aria-pressed={!w.quiet} aria-label="Hourly water reminders" title={w.quiet ? "Reminders are off" : "Reminders are on"} className="dl-btn dl-btn-ghost !h-9 !w-9 !p-0">{w.quiet ? <BellOff className="h-4 w-4" /> : <Bell className="h-4 w-4" />}</button>
      </div>

      <button type="button" aria-label="Drink a glass" onClick={(e) => { drink(); burst(e.clientX, e.clientY, { count: 8, word: n + 1 === GOAL ? "Goal reached" : undefined }); }} className="dl-bottle relative mx-auto mt-3 flex min-h-[270px] w-full max-w-[250px] flex-1 cursor-pointer items-center justify-center">
        <AnimatePresence>
          {due && <motion.span initial={{ opacity: 0, y: 6, scale: 0.9 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0 }} className="absolute top-1 right-0 z-[1] rounded-[14px] rounded-bl-[4px] bg-[#1471b5] px-3 py-1.5 text-[13px] font-semibold text-white shadow-lg">Time for a glass</motion.span>}
        </AnimatePresence>
        <svg viewBox="0 0 160 304" className="h-[270px] w-auto" aria-hidden="true">
          <defs>
            <clipPath id={clip}><path d={BODY} /></clipPath>
            <linearGradient id={`${clip}w`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#7fd0ff" /><stop offset="1" stopColor="#4fb4fa" /></linearGradient>
          </defs>
          <path d={BODY} fill="#eef7ff" />
          <g clipPath={`url(#${clip})`}>
            <motion.g initial={false} animate={{ y: level }} transition={{ type: "spring", stiffness: 60, damping: 14 }}>
              <path className="dl-swell" d="M-80 0 Q-60 -9 -40 0 T0 0 T40 0 T80 0 T120 0 T160 0 T200 0 T240 0 V320 H-80 Z" fill="#a9e0ff" />
              <path className="dl-swell dl-swell-2" d="M-80 7 Q-60 -2 -40 7 T0 7 T40 7 T80 7 T120 7 T160 7 T200 7 T240 7 V320 H-80 Z" fill={`url(#${clip}w)`} />
              {n > 0 && [[52, 40], [84, 26], [106, 52]].map(([x, y], i) => <circle key={x} className="dl-bubble" cx={x} cy={y + 20} r={2.6 + i * 0.6} fill="#fff" opacity=".7" style={{ animationDelay: `${i * -0.9}s` }} />)}
            </motion.g>
            <path d="M112 118 H128 M118 146 H128 M112 174 H128 M118 202 H128 M112 230 H128 M118 258 H128" stroke="#fff" strokeWidth="3" strokeLinecap="round" />
          </g>
          <path d="M40 130 V252" stroke="#fff" strokeWidth="7" strokeLinecap="round" opacity=".85" />
          <path d={BODY} fill="none" stroke="#cfd8ea" strokeWidth="4" />
          <rect x="50" y="22" width="60" height="30" rx="7" fill="var(--dl-primary)" /><rect x="50" y="22" width="60" height="10" rx="5" fill="#fff" opacity=".22" />
        </svg>
        <span className="dl-display pointer-events-none absolute top-[60%] left-1/2 -translate-x-1/2 text-[36px] leading-none whitespace-nowrap text-[var(--dl-ink)]">{n * GLASS_ML} ml</span>
      </button>

      <div className="mt-3 flex justify-center gap-2" aria-hidden="true">
        {Array.from({ length: GOAL }, (_, i) => <svg key={i} viewBox="0 0 16 22" className="h-[22px] w-4"><path d="M8 1 C11 7 15 10 15 14.500 A7 7 0 0 1 1 14.500 C1 10 5 7 8 1 Z" fill={i < n ? "#1d8fe1" : "#e4e7f1"} /></svg>)}
      </div>
      <p className="mt-2 text-center text-[13px] text-[var(--dl-ink-2)]">{last === undefined ? "Tap the bottle after your first glass" : n >= GOAL ? `Goal reached. Last glass ${fmt(last)}` : `Last glass ${fmt(last)}. Tap the bottle for another`}</p>
    </section>
  );
}

/** The hourly pop-up, on any page: no more than one an hour, in office hours, until the goal is reached. */
export function PlannerWaterNudge() {
  const { w, now, save, drink } = useWater();
  const [open, setOpen] = useState(false);
  const ask = shouldNudge(w, now, new Date().getDay());
  useEffect(() => {
    if (!ask) return;
    save({ nudged: now });
    setOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- saving `nudged` turns `ask` off again
  }, [ask]);
  useEffect(() => {
    if (!open) return;
    const id = setTimeout(() => setOpen(false), 12_000);
    return () => clearTimeout(id);
  }, [open]);
  return (
    <div className="dl pointer-events-none fixed inset-x-3 top-[76px] z-[60] flex justify-center" aria-live="polite">
      <AnimatePresence>
        {open && (
          <motion.div initial={{ opacity: 0, y: -14, scale: 0.94 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -10 }} transition={{ type: "spring", stiffness: 320, damping: 26 }}
            className="pointer-events-auto flex min-h-12 items-center gap-2.5 rounded-full bg-white py-1.5 pr-1.5 pl-2 text-[13.5px] text-[#4a5272] shadow-[0_14px_34px_-14px_rgba(14,21,48,.5)]">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#1d8fe1] text-white"><Droplet className="h-4 w-4" /></span>
            <span><b className="font-semibold text-[#0e1530]">Time for a glass of water</b><span className="max-sm:hidden"> {w.glasses.length} of {GOAL} today</span></span>
            <button type="button" onClick={() => { drink(); setOpen(false); }} className="flex h-9 cursor-pointer items-center gap-1 rounded-full bg-[#1471b5] px-3.5 font-semibold text-white"><Plus className="h-4 w-4" />Done</button>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close the reminder" className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-full hover:bg-[#f2f4fa]"><X className="h-4 w-4" /></button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
