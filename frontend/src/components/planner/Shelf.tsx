"use client";

import { LibraryBig3D } from "@/components/ui/icons3d";
import { PlannerHead } from "./Celebrations";
import { TONE, type Tone } from "./store";

const TONES: Tone[] = ["blue", "coral", "ink", "green", "sky", "violet", "sun", "pink"];
export interface ShelfBook { id: number; title: string; group: string; note?: string }

/** Documents as books on a shelf, one colour per category. Point at one to pull it out, press it to open it. */
export function PlannerShelf({ title, sub, books, onOpen }: { title: string; sub: string; books: ShelfBook[]; onOpen: (id: number) => void }) {
  const groups = [...new Set(books.map((b) => b.group))];
  return (
    <section className="dl dl-card overflow-hidden" aria-label={title}>
      <div className="p-5 pb-0 sm:p-6 sm:pb-0"><PlannerHead icon={LibraryBig3D} tone="violet" title={title} sub={sub} /></div>
      <div className="flex h-[262px] items-end gap-1 overflow-x-auto px-6 pt-6">
        <svg viewBox="0 0 60 120" className="mr-2 h-[120px] w-[60px] shrink-0" aria-hidden="true">
          <path d="M30 76 C10 60 6 34 8 20 C22 30 30 50 30 76 Z" fill="#2f9f68" /><path d="M30 76 C50 60 56 38 54 24 C40 32 30 52 30 76 Z" fill="#5fc06c" /><path d="M30 78 C22 50 24 22 31 6 C38 24 38 52 30 78 Z" fill="#7fd08a" />
          <path d="M12 76 H48 L43 120 H17 Z" fill="#f0744c" /><rect x="9" y="72" width="42" height="9" rx="2" fill="#ff8a5c" />
        </svg>
        {books.map((b, i) => {
          const tone = TONES[groups.indexOf(b.group) % TONES.length];
          return (
            <button key={b.id} type="button" onClick={() => onOpen(b.id)} title={`${b.title}, ${b.group}`} aria-label={`Open ${b.title}`} className="dl-book relative flex shrink-0 cursor-pointer flex-col items-center rounded-t-[5px] px-1 pt-5 pb-2"
              style={{ height: 168 + ((b.title.length * 13 + b.id * 29) % 56), width: b.title.length > 24 ? 58 : 46, background: TONE[tone].bg, color: tone === "sun" ? "#3a2500" : "#fff", rotate: i === 0 ? "-3deg" : undefined }}>
              <span aria-hidden="true" className="absolute inset-x-1.5 top-2 h-[5px] border-y border-current opacity-50" />
              <span className="dl-display dl-spine min-h-0 flex-1 overflow-hidden text-[16px] leading-[19px]">{b.title}</span>
              {b.note && <span className="mt-1 max-w-full truncate text-[12px] font-semibold">{b.note}</span>}
            </button>
          );
        })}
        <span aria-hidden="true" className="ml-1 flex h-[76px] w-7 shrink-0 justify-center rounded-t-full bg-[#0e1530] pt-3"><span className="h-3 w-3 rounded-full bg-[#ffc53d]" /></span>
      </div>
      <div aria-hidden="true" className="h-3.5 bg-[linear-gradient(#26305c,#0e1530)]" />
      <ul className="flex flex-wrap gap-x-5 gap-y-1.5 px-6 py-3.5 text-[13px] text-[var(--dl-ink-2)]">
        {groups.map((g, i) => <li key={g} className="flex items-center gap-2"><span aria-hidden="true" className="h-2.5 w-2.5 rounded-full" style={{ background: TONE[TONES[i % TONES.length]].bg }} />{g}</li>)}
      </ul>
    </section>
  );
}
