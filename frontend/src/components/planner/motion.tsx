"use client";

import { useEffect, useRef, useState } from "react";
import { animate, motion, useReducedMotion } from "framer-motion";

/** Small motion helpers for the Planner theme. All of them respect prefers-reduced-motion. */

const EASE = [0.22, 1, 0.36, 1] as const;

/** Staggers a list of children in, one after another. */
export const stagger = {
  parent: {
    hidden: {},
    show: { transition: { staggerChildren: 0.06, delayChildren: 0.05 } },
  },
  child: {
    hidden: { opacity: 0, y: 16, scale: 0.96 },
    show: { opacity: 1, y: 0, scale: 1, transition: { duration: 0.5, ease: EASE } },
  },
};

/** A number that counts up to its value, and glides when it changes. */
export function CountUp({ value, decimals = 0, className = "" }: { value: number; decimals?: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const prev = useRef(0);
  const reduce = useReducedMotion();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (reduce) {
      el.textContent = value.toFixed(decimals);
      return;
    }
    const c = animate(prev.current, value, {
      duration: 1.1,
      ease: EASE,
      onUpdate: (v) => (el.textContent = v.toFixed(decimals)),
    });
    prev.current = value;
    return () => c.stop();
  }, [value, decimals, reduce]);
  return <span ref={ref} className={className}>{(0).toFixed(decimals)}</span>;
}

const CONFETTI = ["#3451e8", "#7c5cff", "#e5486a", "#0e9f6e", "#ffc53d", "#1d8fe1", "#ff8fa6"];

/** A little confetti burst from a point on screen, with an optional floating word. */
export function burst(x: number, y: number, opts: { count?: number; word?: string } = {}) {
  if (typeof window === "undefined") return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const layer = document.createElement("div");
  layer.className = "dl-burst";
  layer.style.left = `${x}px`;
  layer.style.top = `${y}px`;
  const n = opts.count ?? 16;
  for (let i = 0; i < n; i++) {
    const p = document.createElement("i");
    const a = (Math.PI * 2 * i) / n + Math.random() * 0.5;
    const d = 34 + Math.random() * 46;
    p.style.setProperty("--dx", `${Math.cos(a) * d}px`);
    p.style.setProperty("--dy", `${Math.sin(a) * d - 18}px`);
    p.style.setProperty("--r", `${Math.random() * 540 - 270}deg`);
    p.style.background = CONFETTI[i % CONFETTI.length];
    if (i % 3 === 0) p.style.borderRadius = "50%";
    layer.appendChild(p);
  }
  if (opts.word) {
    const w = document.createElement("b");
    w.textContent = opts.word;
    layer.appendChild(w);
  }
  document.body.appendChild(layer);
  setTimeout(() => layer.remove(), 1100);
}

/** Cycles through short lines of text with a soft slide. */
export function Ticker({ lines, every = 4200, className = "" }: { lines: string[]; every?: number; className?: string }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (lines.length < 2) return;
    const id = setInterval(() => setI((n) => (n + 1) % lines.length), every);
    return () => clearInterval(id);
  }, [lines.length, every]);
  return (
    <span className={`relative inline-block overflow-hidden align-bottom ${className}`}>
      <motion.span
        key={i}
        className="inline-block"
        initial={{ y: "100%", opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ duration: 0.45, ease: EASE }}
      >
        {lines[i]}
      </motion.span>
    </span>
  );
}

/** Words that rise in one by one. */
export function RiseText({ text, className = "", delay = 0 }: { text: string; className?: string; delay?: number }) {
  const reduce = useReducedMotion();
  if (reduce) return <span className={className}>{text}</span>;
  return (
    <span className={className} aria-label={text}>
      {text.split(" ").map((w, i) => (
        <span key={i} className="inline-block overflow-hidden pb-[0.08em] align-bottom" aria-hidden>
          <motion.span
            className="inline-block"
            initial={{ y: "110%" }}
            animate={{ y: 0 }}
            transition={{ duration: 0.7, ease: EASE, delay: delay + i * 0.08 }}
          >
            {w}
            {i < text.split(" ").length - 1 ? "\u00a0" : ""}
          </motion.span>
        </span>
      ))}
    </span>
  );
}

let lastTrail = 0;
/** A tiny sparkle left behind by the pointer (throttled). */
export function trail(x: number, y: number) {
  if (typeof window === "undefined") return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const now = performance.now();
  if (now - lastTrail < 45) return;
  lastTrail = now;
  const s = document.createElement("span");
  s.className = "dl-spark";
  s.style.left = `${x}px`;
  s.style.top = `${y}px`;
  s.style.setProperty("--c", CONFETTI[Math.floor(Math.random() * CONFETTI.length)]);
  s.style.setProperty("--s", `${6 + Math.random() * 7}px`);
  document.body.appendChild(s);
  setTimeout(() => s.remove(), 800);
}
