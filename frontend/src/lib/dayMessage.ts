// The short message under today's floor time. All values are minutes; `now` is minutes since midnight in the office's time zone.

const OPEN = 9 * 60 + 30, CLOSE = 18 * 60 + 30, FULL = 8 * 60;
const BREAK_FROM = 12 * 60 + 30, BREAK = 60;
/** Minutes someone may be short before the message changes: the office's own 9:45 late limit. */
const GRACE = 15;

export type DayTone = "good" | "gentle" | "done";
export interface DayMessage { tone: DayTone; text: string }

/**
 * Hours a full day should have by `now`: 2h at 11:30, 8h at 18:30. The one hour break is taken off
 * from 12:30, so a break at any time after that never makes someone look late.
 */
export function expectedBy(now: number, required = FULL): number {
  // A half day can be the morning or the afternoon, so it only counts as short when it can no longer be finished.
  if (required < FULL) return Math.max(0, required - Math.max(0, CLOSE - now));
  const spent = Math.min(Math.max(now, OPEN), CLOSE) - OPEN;
  return spent - Math.min(BREAK, Math.max(0, OPEN + spent - BREAK_FROM));
}

const span = (m: number) => [Math.floor(m / 60) && `${Math.floor(m / 60)}h`, m % 60 && `${m % 60}m`].filter(Boolean).join(" ");

/** Null on a day without mandatory hours. */
export function dayMessage(done: number, required: number, now: number): DayMessage | null {
  if (required <= 0) return null;
  if (done >= required) return { tone: "done", text: `Great work! You've completed your ${required === FULL ? "8 hours" : span(required)} for the day` };

  const left = required - done;
  if (now >= CLOSE) {
    if (done <= 0) return { tone: "gentle", text: "No floor time recorded today. If you were working, check your punches." };
    return { tone: "gentle", text: left <= 60 ? `So close! Just ${span(left)} more completes your day.` : `Thanks for today's effort. ${span(left)} is still open, and you can make it up over the coming days.` };
  }
  const short = expectedBy(now, required) - done;
  if (done <= 0) return { tone: "gentle", text: short > GRACE ? "Your day is ready when you are. Time starts counting from your first punch." : "Good to see you! Your time starts with your first punch." };
  if (short > GRACE) {
    return { tone: "gentle", text: short <= 60 ? `You're ${span(short)} behind the usual pace. No worries, there's still time to catch up.` : `A slower day so far, and that's okay. You're ${span(short)} behind the usual pace, so take it one steady hour at a time.` };
  }
  const h = (done / required) * 8; // a half day passes the same steps in half the time
  const text =
    h < 2 ? "You're off to a start! Keep going."
    : h < 4 ? "Great progress! Keep up the momentum."
    : h < 6 ? "You're halfway through your day! Keep it going."
    : h < 7 ? "Almost there! Just a little more to go."
    : "You're nearly there! Just a little more to wrap up your day.";
  return { tone: "good", text };
}
