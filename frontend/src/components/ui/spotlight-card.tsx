"use client";

import { type MouseEvent, type ReactNode } from "react";

// Cursor-following glow over a card. Keeps the card's own border/background; only adds the glow layer.
export function SpotlightCard({ children, className = "" }: { children: ReactNode; className?: string }) {
  const move = (e: MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty("--sx", `${e.clientX - r.left}px`);
    e.currentTarget.style.setProperty("--sy", `${e.clientY - r.top}px`);
  };
  return (
    <div onMouseMove={move} className={`group/spot relative overflow-hidden ${className}`}>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300 group-hover/spot:opacity-100 motion-reduce:hidden"
        style={{ background: "radial-gradient(220px circle at var(--sx, 50%) var(--sy, 50%), color-mix(in srgb, var(--portal-primary-color, #2563eb) 14%, transparent), transparent 70%)" }}
      />
      <div className="relative">{children}</div>
    </div>
  );
}
