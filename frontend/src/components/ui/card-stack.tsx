"use client";

import { type ReactNode, useState } from "react";

// Stack of cards: the front one is shown, two peek out behind. Click the dots or the stack to advance.
export function CardStack<T>({ items, renderItem, height = 150 }: { items: T[]; renderItem: (item: T) => ReactNode; height?: number }) {
  const [i, setI] = useState(0);
  const n = items.length;
  if (!n) return null;
  const front = i % n;
  return (
    <div>
      <div
        className="relative cursor-pointer"
        style={{ height, marginBottom: 14 }}
        onClick={() => setI((v) => (v + 1) % n)}
        role="button"
        tabIndex={0}
        aria-label="Show next update"
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && setI((v) => (v + 1) % n)}
      >
        {[2, 1, 0].filter((d) => d < n).map((d) => (
          <div
            key={(front + d) % n}
            className="absolute inset-x-0 top-0 overflow-hidden rounded-md border border-slate-200/90 bg-white p-4 transition-all duration-300 dark:border-slate-700/60 dark:bg-slate-800 motion-reduce:transition-none"
            style={{ height: height - 4, transform: `translateY(${d * 7}px) scale(${1 - d * 0.04})`, zIndex: 3 - d, opacity: d === 0 ? 1 : 0.85 - d * 0.2 }}
          >
            {d === 0 && renderItem(items[front])}
          </div>
        ))}
      </div>
      {n > 1 && (
        <div className="flex justify-center gap-1.5">
          {items.map((_, k) => (
            <button key={k} type="button" aria-label={`Update ${k + 1}`} onClick={() => setI(k)} className={`h-1.5 rounded-full transition-all ${k === front ? "w-4 bg-[var(--portal-primary-color)]" : "w-1.5 bg-slate-300"}`} />
          ))}
        </div>
      )}
    </div>
  );
}
