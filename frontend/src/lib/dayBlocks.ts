// Turns an /attendance/details answer into the blocks the Planner theme draws on its dial and day board.
import type { Block } from "../components/planner/store";

interface Span { start?: string | null; end?: string | null }
export interface DayDetails {
  working_sessions?: Span[] | null;
  completed_breaks?: Span[] | null;
  open_break_start?: string | null;
  wfh_type?: string | null;
}

const clock = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** Minutes since midnight in the office's time zone, whatever the device is set to. NaN when there is no valid time. */
export function officeMinutes(at: Date | string | null | undefined): number {
  const d = at ? new Date(at) : null;
  if (!d || Number.isNaN(d.getTime())) return NaN;
  const [h, m] = clock.format(d).split(":").map(Number);
  return h * 60 + m;
}

/** Work and break blocks in time order. An open one runs up to `now`. Punches in the same minute leave no block. */
export function dayBlocks(d: DayDetails | null | undefined, now: number): Block[] {
  if (!d) return [];
  const make = (list: Span[], kind: "work" | "break"): Block[] =>
    list.map((s, i) => {
      const live = !s.end;
      return {
        id: `${kind}-${i}`,
        title: kind === "break" ? "Break" : d.wfh_type === "Full" ? "Work from home" : "At work",
        start: officeMinutes(s.start),
        end: live ? now : officeMinutes(s.end),
        tone: kind === "break" ? ("sun" as const) : ("blue" as const),
        live,
      };
    });
  return [
    ...make(d.working_sessions ?? [], "work"),
    ...make([...(d.completed_breaks ?? []), ...(d.open_break_start ? [{ start: d.open_break_start }] : [])], "break"),
  ]
    .filter((b) => b.end > b.start)
    .sort((a, b) => a.start - b.start);
}

export const workedMinutes = (blocks: Block[]) => blocks.filter((b) => b.id.startsWith("work")).reduce((n, b) => n + b.end - b.start, 0);
