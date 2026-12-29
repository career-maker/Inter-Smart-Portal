// The water reminder: when a glass is due. Times are minutes since midnight, in the office's time zone.

export const GOAL = 8;
export const GLASS_ML = 250;
export const EVERY = 60;
const OPEN = 9 * 60 + 30, CLOSE = 19 * 60;

export interface WaterDay { date: string; glasses: number[]; nudged?: number; quiet?: boolean }

/** Today's record. A record from another day starts again, but keeps the "reminders off" choice. */
export const onDay = (w: WaterDay | null | undefined, date: string): WaterDay => (w?.date === date ? w : { date, glasses: [], quiet: w?.quiet });

/** An hour in office hours without a glass, and the goal not reached. */
export function thirsty(w: WaterDay, now: number): boolean {
  if (w.glasses.length >= GOAL || now < OPEN || now >= CLOSE) return false;
  return now - Math.max(OPEN, w.glasses[w.glasses.length - 1] ?? 0) >= EVERY;
}

/** Whether to pop up the reminder: at most once an hour, on weekdays, unless it is switched off. */
export const shouldNudge = (w: WaterDay, now: number, weekday: number) => !w.quiet && weekday >= 1 && weekday <= 5 && thirsty(w, now) && now - (w.nudged ?? -EVERY) >= EVERY;
