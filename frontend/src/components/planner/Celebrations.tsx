"use client";

import { Cake, PartyPopper } from "lucide-react";
import { format, parseISO } from "date-fns";
import { RoyalName } from "@/components/ui/RoyalAvatar";
import { TONE, type Tone } from "./store";

const TONES: Tone[] = ["pink", "sun", "violet", "sky", "green"];
const HEX: Record<string, [string, string]> = { pink: ["#e0559b", "#c23a80"], sun: ["#d48a00", "#8a5a00"], violet: ["#7c5cff", "#6a4ae8"], sky: ["#1d8fe1", "#1471b5"], green: ["#0e9f6e", "#0a7a55"] };

/** A two-layer cake. Its candles light when the row is pointed at, and stay lit on the day itself. */
function CakeArt({ color, lit }: { color: string; lit: boolean }) {
  return (
    <svg viewBox="0 0 96 78" className={`dl-cake h-[70px] w-[86px] shrink-0 ${lit ? "is-lit" : ""}`} aria-hidden="true">
      <ellipse cx="48" cy="70" rx="42" ry="6" fill="var(--dl-line)" />
      {[26, 37, 48, 59, 70].map((x, i) => (
        <g key={x}>
          <rect x={x - 2} y="12" width="4" height="16" rx="1.500" fill={["#3451e8", "#1d8fe1", "#e5486a", "#0e9f6e", "#7c5cff"][i]} />
          <path className="dl-flame" d={`M${x} 1 C${x + 4.500} 6 ${x + 3.500} 11 ${x} 11 C${x - 3.500} 11 ${x - 4.500} 6 ${x} 1 Z`} fill="#ffb020" style={{ animationDelay: `${i * -0.17}s` }} />
        </g>
      ))}
      <path d="M18 32 Q18 26 24 26 H72 Q78 26 78 32 V44 H18 Z" fill="#ffd25e" /><path d="M18 34 Q23 41 28 35 T38 35 T48 35 T58 35 T68 35 T78 34 V44 H18 Z" fill="#fff3d1" />
      <path d="M8 48 Q8 41 15 41 H81 Q88 41 88 48 V66 Q88 70 84 70 H12 Q8 70 8 66 Z" fill="#fdeef5" />
      <path d="M8 48 Q8 41 15 41 H81 Q88 41 88 48 V53 Q83 60 78 53 T68 53 T58 53 T48 53 T38 53 T28 53 T18 53 Q13 60 8 53 Z" fill={color} />
      {[20, 34, 48, 62, 76].map((x, i) => <circle key={x} cx={x} cy="63" r="2" fill={["#7c5cff", "#1d8fe1", "#e5486a", "#0e9f6e", "#ffb020"][i]} />)}
    </svg>
  );
}

export interface Celebrant { id: number; name: string; date?: string | null; days: number; sub?: string | null }

/** People with a birthday or work anniversary coming up, a cake for each, and how many days are left. */
export function CelebrationRows({ people, onWish, empty }: { people: Celebrant[]; onWish: (id: number) => void; empty: string }) {
  if (!people.length) return <p className="dl py-8 text-center text-[14px] text-[var(--dl-ink-2)]">{empty}</p>;
  return (
    <ul className="dl divide-y divide-[var(--dl-line)]">
      {people.map((p, i) => {
        const tone = TONES[i % TONES.length], [icing, ink] = HEX[tone], today = p.days === 0;
        const date = p.date ? format(parseISO(p.date), "d MMM") : "";
        return (
          <li key={p.id} className="dl-cake-row flex items-center gap-4 py-3">
            <CakeArt color={icing} lit={today} />
            <span className="min-w-0 flex-1">
              <span className="dl-display dl-name block truncate leading-6 text-[var(--dl-ink)]"><RoyalName name={p.name} userId={p.id} /></span>
              <span className="block truncate text-[13px] text-[var(--dl-ink-2)]">{[date, p.sub].filter(Boolean).join(", ")}</span>
            </span>
            {today
              ? <button type="button" onClick={() => onWish(p.id)} className="dl-btn !h-9 shrink-0 !px-4 text-white" style={{ background: TONE.pink.bg, backgroundColor: "#c23a80" }}><PartyPopper className="h-4 w-4" />Wish today</button>
              : <span className="shrink-0 text-right"><span className="dl-display dl-days block text-[28px] leading-7" style={{ "--c": ink, "--c-dark": icing } as React.CSSProperties}>{p.days}</span><span className="block text-[12px] text-[var(--dl-ink-2)]">{p.days === 1 ? "day" : "days"}</span></span>}
          </li>
        );
      })}
    </ul>
  );
}

export function PlannerHead({ icon: Icon, tone, title, sub, right }: { icon: React.ElementType; tone: Tone; title: string; sub?: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="dl mb-4 flex items-start gap-3">
      <span className="dl-badge" style={{ background: TONE[tone].soft, color: TONE[tone].ink }}><Icon data-tile="" className="h-[18px] w-[18px]" /></span>
      <div className="min-w-0 flex-1"><h2 className="dl-head">{title}</h2>{sub && <p className="mt-0.5 text-[13px] text-[var(--dl-ink-2)]">{sub}</p>}</div>
      {right}
    </div>
  );
}
