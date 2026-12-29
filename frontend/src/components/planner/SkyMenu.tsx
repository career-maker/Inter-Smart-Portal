"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronDown, type LucideIcon } from "lucide-react";

type Choice = { id: string; label: string; Icon: LucideIcon };
function Row({ name, list, on, pick }: { name: string; list: Choice[]; on: string; pick: (id: string) => void }) {
  return (
    <div role="group" aria-label={name}>
      <p className="mb-1.5 text-[13px] font-semibold text-[var(--dl-ink-2)]">{name}</p>
      <div className="flex gap-1 rounded-[14px] bg-[var(--dl-surface-2)] p-1">
        {list.map(({ id, label, Icon }) => (
          <button key={id} onClick={() => pick(id)} aria-label={label} title={label} aria-pressed={on === id} className={`flex h-10 flex-1 items-center justify-center rounded-[10px] transition-colors ${on === id ? "bg-white text-[var(--dl-primary)] shadow-sm" : "text-[var(--dl-ink-3)] hover:text-[var(--dl-ink)]"}`}><Icon className="h-[18px] w-[18px]" /></button>
        ))}
      </div>
    </div>
  );
}

/** The clock in the scene. Click it to change the time of day, and the weather in the picture. */
export default function SkyMenu({ children, times, time, setTime, skies, sky, setSky, className = "" }: { children: React.ReactNode; times: Choice[]; time: string; setTime: (id: string) => void; skies: Choice[]; sky: string; setSky: (id: string) => void; className?: string }) {
  const [open, setOpen] = useState(false), box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); box.current?.querySelector("button")?.focus(); } };
    document.addEventListener("pointerdown", away); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <div ref={box} data-sky className={`relative z-20 ${className}`}>
      <button onClick={() => setOpen(!open)} aria-expanded={open} aria-label="Change the sky" className="inline-flex h-10 items-center gap-1.5 rounded-full border border-white/25 bg-white/15 pr-3 pl-3.5 text-[13px] font-semibold text-white backdrop-blur-md transition-colors hover:bg-white/25">
        {children}<ChevronDown className={`h-3.5 w-3.5 opacity-80 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div initial={{ opacity: 0, y: -6, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -4, transition: { duration: 0.12 } }} className="absolute top-12 right-0 flex sm:right-auto sm:left-0 w-[236px] cursor-default flex-col gap-3 rounded-[20px] bg-white p-3.5 text-left shadow-[0_24px_50px_-16px_rgba(10,16,48,.55)]">
            <Row name="Time of day" list={times} on={time} pick={setTime} />
            <Row name="Scenery" list={skies} on={sky} pick={setSky} />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
