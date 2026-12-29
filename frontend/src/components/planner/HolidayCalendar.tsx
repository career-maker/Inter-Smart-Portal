"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { addDays, addMonths, differenceInCalendarDays, eachDayOfInterval, endOfMonth, endOfWeek, format, isSameMonth, isToday, parseISO, startOfMonth, startOfToday, startOfWeek } from "date-fns";
import { ChevronDown, ChevronLeft, ChevronRight, Plus, Trash2 } from "lucide-react";
import DayScene from "./DayScene";
import { SEASON } from "./scene-looks";
import { TONE, type Tone } from "./store";

export interface Holiday { id: number; name: string; date: string; type?: string }
export interface Override { id: number | string; date: string; reason?: string | null }
interface Person { user: { id: number; name: string } }
type People = Record<string, { leave: Person[]; wfh: Person[] }>;

interface Props {
  date: Date;
  setDate: (d: Date) => void;
  holidays: Holiday[];
  overrides: Override[];
  /** Only for people who may see who is away. */
  people: People | null;
  canEdit: boolean;
  adminMenu: React.ReactNode;
  onAdd: (day: string) => void;
  onEdit: (h: Holiday) => void;
  onDelete: (id: number) => void;
  onWorking: (day: string) => void;
  onRevert: (id: number | string) => void;
  onPeople: (day: string, tab: "leave" | "wfh") => void;
}

const WEEK = { weekStartsOn: 1 as const };
const LEGEND: [string, Tone][] = [["Company holiday", "coral"], ["Working weekend", "violet"], ["On leave", "green"], ["Work from home", "sky"]];
const glass = "flex h-9 items-center justify-center rounded-full bg-[#0b1030]/40 text-white backdrop-blur-md transition-colors hover:bg-[#0b1030]/60 cursor-pointer";
const quiet = "opacity-0 transition-opacity group-hover/day:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100";
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** One entry of a day: a colour bar and its words. */
function Entry({ tone, children, onClick, label }: { tone: Tone; children: React.ReactNode; onClick?: () => void; label?: string }) {
  const inner = <><span aria-hidden="true" className="w-[3px] shrink-0 self-stretch rounded-full" style={{ background: TONE[tone].ink }} /><span className="min-w-0 truncate">{children}</span></>;
  const cls = "flex min-w-0 max-w-full items-center gap-2 text-left text-[13px] leading-[18px] font-medium text-[var(--dl-ink)]";
  return onClick ? <button type="button" onClick={onClick} title={label} aria-label={label} className={`${cls} cursor-pointer hover:underline`}>{inner}</button> : <span className={cls} title={label}>{inner}</span>;
}

/** The holiday calendar as in the day planner: a season scene with the month's name over a calm grid of days. */
export function PlannerHolidayCalendar({ date, setDate, holidays, overrides, people, canEdit, adminMenu, onAdd, onEdit, onDelete, onWorking, onRevert, onPeople }: Props) {
  const [view, setView] = useState<"month" | "week">("month");
  const [picking, setPicking] = useState(false);
  const month = view === "month";
  const from = startOfWeek(month ? startOfMonth(date) : date, WEEK), to = endOfWeek(month ? endOfMonth(date) : date, WEEK);
  const days = eachDayOfInterval({ start: from, end: to });

  const holidayOn = new Map(holidays.map((h) => [h.date.slice(0, 10), h]));
  const workingOn = new Map(overrides.map((o) => [o.date.slice(0, 10), o]));
  const read = (d: Date) => {
    const key = format(d, "yyyy-MM-dd"), weekend = d.getDay() === 0 || d.getDay() === 6;
    const holiday = holidayOn.get(key), working = weekend ? workingOn.get(key) : undefined, off = !!holiday || (weekend && !working);
    // a leave that runs over a weekend or holiday is not a leave day there
    const here = off ? undefined : people?.[key];
    const names = (list?: Person[]) => [...new Map((list ?? []).map((e) => [e.user.id, e.user.name])).values()];
    return { key, weekend, holiday, working, off, leave: names(here?.leave), wfh: names(here?.wfh) };
  };

  const inMonth = eachDayOfInterval({ start: startOfMonth(date), end: endOfMonth(date) }).map(read);
  const nHoliday = inMonth.filter((d) => d.holiday).length, nWeekend = inMonth.filter((d) => d.weekend && !d.working).length, nOff = inMonth.filter((d) => d.off).length;
  const next = holidays.filter((h) => parseISO(h.date.slice(0, 10)) >= startOfToday()).sort((a, b) => a.date.localeCompare(b.date))[0];
  const wait = next ? differenceInCalendarDays(parseISO(next.date.slice(0, 10)), startOfToday()) : 0;
  const move = (by: 1 | -1) => setDate(month ? addMonths(startOfMonth(date), by) : addDays(date, by * 7));

  const entries = (d: ReturnType<typeof read>, day: Date) => (
    <>
      {d.holiday && (
        <span className="flex min-w-0 items-center gap-1">
          <Entry tone="coral" label={canEdit ? `Edit ${d.holiday.name}` : d.holiday.name} onClick={canEdit ? () => onEdit(d.holiday!) : undefined}>{d.holiday.name}</Entry>
          {canEdit && <button type="button" onClick={() => onDelete(d.holiday!.id)} aria-label={`Delete ${d.holiday.name}`} title="Delete holiday" className={`${quiet} shrink-0 cursor-pointer rounded-md p-1 text-[var(--dl-red)] hover:bg-[var(--dl-soft-coral)]`}><Trash2 className="h-3.5 w-3.5" /></button>}
        </span>
      )}
      {d.working && (
        <>
          <Entry tone="violet" label={d.working.reason || "Working day"}>{d.working.reason || "Working day"}</Entry>
          {canEdit && <button type="button" onClick={() => onRevert(d.working!.id)} className={`${quiet} cursor-pointer text-left text-[12px] font-medium text-[var(--dl-red)] hover:underline`}>Back to weekend</button>}
        </>
      )}
      {d.leave.length > 0 && <Entry tone="green" onClick={() => onPeople(d.key, "leave")} label={`${d.leave.length} on leave on ${format(day, "d MMMM")}`}>{month ? `${d.leave.length} on leave` : `On leave: ${d.leave.join(", ")}`}</Entry>}
      {d.wfh.length > 0 && <Entry tone="sky" onClick={() => onPeople(d.key, "wfh")} label={`${d.wfh.length} working from home on ${format(day, "d MMMM")}`}>{month ? `${d.wfh.length} from home` : `From home: ${d.wfh.join(", ")}`}</Entry>}
    </>
  );
  const listed = (month ? days.filter((d) => isSameMonth(d, date)) : days).map((d) => [d, read(d)] as const).filter(([, d]) => d.holiday || d.working || d.leave.length || d.wfh.length);

  return (
    <div className="dl space-y-5">
      <header className="relative z-20 max-sm:min-h-[236px] rounded-[28px] sm:h-[190px]">
        <DayScene still look={SEASON[date.getMonth()]} phase="day" minutes={600} className="!absolute inset-0 h-full" />
        <span aria-hidden="true" className="absolute inset-0 rounded-[28px] max-sm:bg-[#0b1030]/60 sm:bg-[linear-gradient(90deg,rgba(11,16,48,.78),rgba(11,16,48,.5)_38%,rgba(11,16,48,.1)_65%,rgba(11,16,48,.2))]" />
        <div className="relative flex h-full flex-col gap-4 p-5 sm:flex-row sm:items-start sm:justify-between sm:p-7">
          <div className="relative min-w-0">
            <h1 className="dl-cal-title">
              <button type="button" onClick={() => setPicking((p) => !p)} aria-expanded={picking} aria-label={`${format(date, "MMMM yyyy")}, choose another month`} className="flex cursor-pointer items-baseline gap-3 text-left">
                {month ? <>{format(date, "MMMM")} <small>{format(date, "yyyy")}</small></> : `${format(from, "d MMM")} to ${format(to, "d MMM")}`}
                <ChevronDown className="h-5 w-5 shrink-0 self-center" aria-hidden="true" />
              </button>
            </h1>
            <p className="mt-2 text-[15px] font-medium text-white">{next ? `${next.name}, ${wait === 0 ? "today" : wait === 1 ? "tomorrow" : `in ${wait} days`}` : "No holidays ahead in the list"}</p>
            <p className="mt-0.5 text-[14px] text-white">{plural(nHoliday, "holiday")} and {plural(nWeekend, "weekend day")}, {plural(nOff, "day")} off in {format(date, "MMMM")}</p>
            {picking && (
              <div className="dl-card absolute top-[60px] left-0 z-30 w-[276px] p-4" onKeyDown={(e) => e.key === "Escape" && setPicking(false)}>
                <div className="mb-3 flex items-center justify-between">
                  <button type="button" aria-label="Year before" onClick={() => setDate(addMonths(date, -12))} className="cursor-pointer rounded-full p-1.5 text-[var(--dl-ink)] hover:bg-[var(--dl-surface-2)]"><ChevronLeft className="h-4 w-4" /></button>
                  <span className="dl-display text-[22px] text-[var(--dl-ink)]">{format(date, "yyyy")}</span>
                  <button type="button" aria-label="Year after" onClick={() => setDate(addMonths(date, 12))} className="cursor-pointer rounded-full p-1.5 text-[var(--dl-ink)] hover:bg-[var(--dl-surface-2)]"><ChevronRight className="h-4 w-4" /></button>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {Array.from({ length: 12 }, (_, i) => {
                    const on = i === date.getMonth();
                    return <button key={i} type="button" aria-pressed={on} onClick={() => { setDate(new Date(date.getFullYear(), i, 1)); setPicking(false); }} className={`cursor-pointer rounded-full py-2 text-[13px] font-medium ${on ? "dl-on" : "text-[var(--dl-ink)] hover:bg-[var(--dl-surface-2)]"}`}>{format(new Date(2026, i, 1), "MMM")}</button>;
                  })}
                </div>
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:justify-end">
            <div role="group" aria-label="View" className="flex h-9 rounded-full bg-[#0b1030]/40 p-[3px] backdrop-blur-md">
              {(["month", "week"] as const).map((v) => <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={`dl-seg cursor-pointer rounded-full px-4 text-[13px] font-semibold ${view === v ? "is-on" : ""}`}>{v === "month" ? "Month" : "Week"}</button>)}
            </div>
            <button type="button" onClick={() => setDate(new Date())} className={`${glass} px-4 text-[13px] font-semibold`}>Today</button>
            <button type="button" aria-label={month ? "Previous month" : "Previous week"} onClick={() => move(-1)} className={`${glass} w-9`}><ChevronLeft className="h-4 w-4" /></button>
            <button type="button" aria-label={month ? "Next month" : "Next week"} onClick={() => move(1)} className={`${glass} w-9`}><ChevronRight className="h-4 w-4" /></button>
            {adminMenu}
          </div>
        </div>
      </header>

      <section className="dl-card overflow-hidden" aria-label={month ? format(date, "MMMM yyyy") : `Week of ${format(from, "d MMMM")}`}>
        <div className="grid grid-cols-7 px-2 pt-4 sm:px-4">
          {days.slice(0, 7).map((d) => <span key={d.getDay()} className="px-2 text-[13px] text-[var(--dl-ink-2)] max-sm:text-center">{format(d, "EEE")}</span>)}
        </div>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={format(from, "yyyy-MM-dd") + view} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }} className="grid grid-cols-7 px-2 pb-3 sm:px-4">
            {days.map((day, i) => {
              const d = read(day), out = month && !isSameMonth(day, date), now = isToday(day);
              const dots: Tone[] = [d.holiday && "coral", d.working && "violet", d.leave.length && "green", d.wfh.length && "sky"].filter(Boolean) as Tone[];
              return (
                <div key={d.key} className={`group/day relative min-w-0 px-1 py-2.5 sm:px-2 ${i > 6 ? "border-t border-[var(--dl-line)]" : ""} ${month ? "min-h-[64px] sm:min-h-[104px]" : "min-h-[64px] sm:min-h-[320px]"}`}>
                  <div className="flex items-center justify-between max-sm:justify-center">
                    <span aria-current={now ? "date" : undefined} className={`flex h-7 items-center text-[15px] font-semibold tabular-nums ${now ? "dl-on w-7 justify-center rounded-full" : d.holiday ? "text-[var(--dl-red)]" : d.off || out ? "text-[var(--dl-mute)]" : "text-[var(--dl-ink)]"}`}>{format(day, "d")}</span>
                    {canEdit && !out && (
                      <span className="flex gap-1 max-sm:hidden">
                        <button type="button" onClick={() => onAdd(d.key)} title="Add holiday" aria-label={`Add holiday on ${format(day, "d MMMM")}`} className={`${quiet} cursor-pointer rounded-full p-1 text-[var(--dl-primary)] hover:bg-[var(--dl-soft-blue)]`}><Plus className="h-4 w-4" /></button>
                      </span>
                    )}
                  </div>
                  <div className={`mt-1 flex flex-col gap-1.5 max-sm:hidden ${out ? "opacity-60" : ""}`}>
                    {entries(d, day)}
                    {d.weekend && d.off && !d.holiday && <span className="flex flex-wrap items-center gap-x-2 text-[13px] leading-[18px] text-[var(--dl-mute)]">Weekend{canEdit && !out && <button type="button" onClick={() => onWorking(d.key)} className={`${quiet} cursor-pointer text-[12px] font-medium text-[var(--dl-primary)] hover:underline`}>Mark working</button>}</span>}
                  </div>
                  {dots.length > 0 && <span aria-hidden="true" className="mt-1.5 flex justify-center gap-1 sm:hidden">{dots.map((t) => <i key={t} className="h-1.5 w-1.5 rounded-full" style={{ background: TONE[t].ink }} />)}</span>}
                </div>
              );
            })}
          </motion.div>
        </AnimatePresence>
        {/* a phone has no room for words in the grid, so they follow it as a list */}
        <ul className="border-t border-[var(--dl-line)] px-4 sm:hidden">
          {listed.map(([day, d]) => <li key={d.key} className="group/day flex gap-4 border-b border-[var(--dl-line)] py-3 last:border-0"><span className="w-12 shrink-0 text-[13px] text-[var(--dl-ink-2)]"><b className="block text-[15px] font-semibold text-[var(--dl-ink)]">{format(day, "d MMM")}</b>{format(day, "EEE")}</span><span className="flex min-w-0 flex-1 flex-col justify-center gap-1.5">{entries(d, day)}</span></li>)}
          {!listed.length && <li className="py-4 text-[14px] text-[var(--dl-ink-2)]">Nothing marked {month ? "this month" : "this week"}.</li>}
        </ul>
        <ul className="flex flex-wrap gap-x-6 gap-y-2 border-t border-[var(--dl-line)] px-6 py-4 text-[13px] text-[var(--dl-ink)]">
          {LEGEND.slice(0, people ? 4 : 2).map(([name, tone]) => <li key={name} className="flex items-center gap-2"><span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ background: TONE[tone].ink }} />{name}</li>)}
        </ul>
      </section>
    </div>
  );
}
