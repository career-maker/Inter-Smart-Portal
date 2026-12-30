"use client";

import { memo, useEffect, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { format, parseISO } from "date-fns";
import {
  ArrowRight, CalendarPlus, CheckCheck, ClipboardCheck, Clock, Cloud, CloudRain,
  CloudSnow, MessageSquare, Moon, Search, Sunrise, Sunset, Trophy, Sun, type LucideIcon,
} from "lucide-react";
import { CheckSquare3D, ClipboardCheck3D, Clock3D, Fingerprint3D, Home3D, Moon3D, Palmtree3D, PartyPopper3D, Stethoscope3D, Sun3D, Users3D } from "@/components/ui/icons3d";
import api from "@/services/api";
import { RoyalAvatar } from "@/components/ui/RoyalAvatar";
import { dayBlocks, officeMinutes, workedMinutes, type DayDetails } from "@/lib/dayBlocks";
import DayDial, { span, type DialCentre } from "./DayDial";
import DayScene, { PHASE_HOUR, phaseFor, type Phase, type Weather } from "./DayScene";
import SkyMenu from "./SkyMenu";
import { HeroMedia, PAPER_SCENE } from "./HeroMedia";
import { useCustomization } from "@/context/CustomizationContext";
import { CountUp, RiseText, Ticker, burst, stagger, trail } from "./motion";
import { TONE, fmt, type Block, type Tone } from "./store";

/*
 * The Planner theme's dashboard: the day planner's scene, dial, tiles and day board, filled with the portal's own data.
 * Nothing here is sample data; a figure the server did not send is left out.
 */

interface OpenTask { id: number; title: string; due_date?: string | null; project?: { name?: string } | null }
export interface PlannerDay { minutes: number; blocks: Block[]; tasks: OpenTask[] | null }

/** The clock, today's punches and the person's open tasks. */
export function usePlannerDay(on: boolean, withTasks: boolean): PlannerDay {
  const [minutes, setMinutes] = useState(() => officeMinutes(new Date()));
  const [details, setDetails] = useState<DayDetails | null>(null);
  const [tasks, setTasks] = useState<OpenTask[] | null>(null);

  useEffect(() => {
    if (!on) return;
    const id = setInterval(() => setMinutes(officeMinutes(new Date())), 15_000);
    return () => clearInterval(id);
  }, [on]);

  useEffect(() => {
    if (!on) return;
    let gone = false;
    const load = () => {
      const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
      api.get(`/attendance/details?date=${today}`).then((r) => !gone && setDetails(r.data)).catch(() => {});
    };
    load();
    const id = setInterval(load, 120_000);
    return () => { gone = true; clearInterval(id); };
  }, [on]);

  useEffect(() => {
    if (!on || !withTasks) return;
    let gone = false;
    api.get("/project-tasks/my", { params: { status: "active", per_page: 50 } }).then((r) => !gone && setTasks(Array.isArray(r.data?.data) ? r.data.data : [])).catch(() => {});
    return () => { gone = true; };
  }, [on, withTasks]);

  return { minutes, blocks: dayBlocks(details, minutes), tasks };
}

// ── Scene ───────────────────────────────────────────────────────────────

const PHASES: { id: Phase; Icon: LucideIcon; label: string }[] = [
  { id: "dawn", Icon: Sunrise, label: "Dawn" }, { id: "day", Icon: Sun, label: "Day" }, { id: "dusk", Icon: Sunset, label: "Dusk" }, { id: "night", Icon: Moon, label: "Night" },
];
const SKIES: { id: Weather; label: string; Icon: LucideIcon }[] = [
  { id: "clear", label: "Clear", Icon: Sun }, { id: "cloudy", label: "Cloudy", Icon: Cloud }, { id: "rain", label: "Rain", Icon: CloudRain }, { id: "snow", label: "Snow", Icon: CloudSnow },
];

function LiveClock({ minutes }: { minutes: number }) {
  const [sec, setSec] = useState(() => new Date().getSeconds());
  useEffect(() => {
    const id = setInterval(() => setSec(new Date().getSeconds()), 1000);
    return () => clearInterval(id);
  }, []);
  return <span className="tabular-nums">{fmt(minutes)}<span className="opacity-70">:{String(sec).padStart(2, "0")}</span></span>;
}

export interface HeroProps {
  day: PlannerDay;
  person: { id?: number; first_name: string; last_name?: string | null; photo?: string | null; designation?: string | null; role?: string | null };
  status?: string | null;
  lead?: { id: number; name: string } | null;
  award?: { title: string; onOpen: () => void } | null;
  lines: string[];
  /** Today's holiday or weekend, if it is one. */
  off?: string | null;
  /** Set for the admin dashboard: the dial shows how the whole office is split. */
  office?: { total: number; parts: { title: string; count: number; tone: Tone }[] };
  action: { href: string; label: string };
  /** Christmas is switched on: start with snow. */
  snow?: boolean;
}

const pill = "inline-flex min-h-8 items-center gap-1.5 rounded-full border border-white/25 bg-[#0b1030]/35 px-3 py-1 text-[13px] font-medium text-white backdrop-blur-md";

/** Greeting over the paper scene, with the dial, the search bar and the main action. */
function Hero({ day, person, status, lead, award, lines, off, office, action, snow }: HeroProps) {
  const { minutes, blocks } = day;
  const chosen = useCustomization().settings?.planner_hero_url, media = chosen && chosen !== PAPER_SCENE ? chosen : null;
  const [pinned, setPinned] = useState<Phase | null>(null);
  const [picked, setWeather] = useState<Weather | null>(null);
  const weather = picked ?? (snow ? "snow" : "clear");
  const [hop, setHop] = useState(0);
  const phase = pinned ?? phaseFor(minutes);
  const Sky = weather === "clear" && phase === "night" ? Moon : SKIES.find((s) => s.id === weather)!.Icon;
  const now = new Date();
  const hello = minutes < 720 ? "Good morning" : minutes < 1020 ? "Good afternoon" : "Good evening";

  const live = blocks.find((b) => b.live), last = blocks[blocks.length - 1], worked = workedMinutes(blocks);
  let arcs = blocks, centre: DialCentre, describe: ((b: Block) => DialCentre) | undefined;
  if (office) {
    const total = Math.max(1, office.total, office.parts.reduce((n, p) => n + p.count, 0));
    let at = 0;
    arcs = office.parts.filter((p) => p.count > 0).map((p) => { const start = at; at += (p.count / total) * 1439; return { id: p.title, title: p.title, start, end: at, tone: p.tone }; });
    centre = { eyebrow: "Today", title: "People in the office", big: String(office.parts[0].count), sub: `of ${office.total}` };
    describe = (b) => { const n = office.parts.find((p) => p.title === b.id)!.count; return { eyebrow: `${Math.round((n / total) * 100)}%`, title: b.title, big: String(n), sub: `of ${office.total}` }; };
  } else if (live) centre = { eyebrow: "Now", title: live.title, big: span(minutes - live.start), sub: `since ${fmt(live.start)}`, live: true };
  else if (last) centre = { eyebrow: "Today", title: "Worked so far", big: span(worked), sub: `last out ${fmt(last.end)}` };
  else centre = off ? { eyebrow: "Today", title: off, big: "Off", sub: "Enjoy the day" } : { eyebrow: "Today", title: "No punches yet", big: fmt(minutes), sub: "is the time now" };

  const scene = (children: React.ReactNode) => media
    ? <HeroMedia url={media} className="sm:min-h-[440px]">{children}</HeroMedia>
    : <DayScene calm phase={phase} minutes={pinned ? PHASE_HOUR[pinned] : minutes} hop={hop} weather={weather} className="sm:min-h-[440px]">{children}</DayScene>;
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
      className="dl dl-hero" id="planner-hero"
      onMouseMove={(e) => trail(e.clientX, e.clientY)}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest("button, a, [data-sky], svg g")) return;
        burst(e.clientX, e.clientY, { count: 12 });
        setHop((h) => h + 1);
      }}
    >
      {scene(
        <div className="@container h-full">
          <div className="flex h-full flex-col gap-6 p-5 sm:min-h-[440px] sm:p-7">
            <div className="flex flex-1 flex-col gap-6 @2xl:flex-row @2xl:justify-between">
              <div className="min-w-0 flex-1 sm:pt-1 sm:pl-2">
                <div className="flex flex-wrap items-center gap-3 sm:gap-4">
                  <Link href="/profile" aria-label="My profile" className="rounded-full ring-2 ring-white/70">
                    <RoyalAvatar src={person.photo ?? undefined} name={`${person.first_name} ${person.last_name ?? ""}`.trim()} userId={person.id} className="h-10 w-10 rounded-full" />
                  </Link>
                  <p className="text-[15px] font-semibold whitespace-nowrap text-white max-sm:mr-auto"><span className="sm:hidden">{format(now, "EEE d MMM")}</span><span className="max-sm:hidden">{format(now, "EEEE d MMMM")}</span></p>
                  {media ? <span className={pill}><LiveClock minutes={minutes} /></span> : <SkyMenu times={PHASES} time={phase} setTime={(id) => setPinned(id === phaseFor(minutes) ? null : (id as Phase))} skies={SKIES} sky={weather} setSky={(id) => setWeather(id as Weather)}>
                    <Sky className="h-3.5 w-3.5" /><LiveClock minutes={minutes} />
                  </SkyMenu>}
                </div>
                <h1 className="dl-hello mt-6 leading-[0.98] text-white">
                  <RiseText text={`${hello}, `} delay={0.1} />{" "}
                  <span className="italic"><RiseText text={`${person.first_name}.`} delay={0.3} /></span>
                </h1>
                <p className="mt-4 max-w-[460px] text-[17px] leading-snug font-medium text-white" style={{ textShadow: "0 1px 10px rgba(10,16,48,0.45)" }}><Ticker lines={lines} /></p>
                <div className="mt-5 flex flex-wrap items-center gap-2">
                  <span className={pill}>{[person.designation, person.role].filter((x, i, a) => x && a.indexOf(x) === i).join(", ")}</span>
                  {status && <span className={pill}><span aria-hidden className={`h-2 w-2 rounded-full ${status === "Punched In" ? "bg-[#2fd39a]" : status === "Punched Out" ? "bg-[#ffc53d]" : "bg-[#ff8fa6]"}`} />{status}</span>}
                  {lead && <Link href={`/chat?userId=${lead.id}`} className={`${pill} hover:bg-[#0b1030]/55`} title={`Message ${lead.name}`}><MessageSquare className="h-3.5 w-3.5" />Lead: {lead.name}</Link>}
                  {award && <button type="button" onClick={award.onOpen} className={`${pill} cursor-pointer hover:bg-[#0b1030]/55`}><Trophy className="h-3.5 w-3.5 text-[#ffc53d]" />{award.title}</button>}
                </div>
              </div>
              <div className="shrink-0 self-center"><DayDial blocks={arcs} minutes={office ? undefined : minutes} centre={centre} describe={describe} size={276} /></div>
            </div>
            <div className="flex gap-2.5">
              {/* opens the portal's own search, the same one as Ctrl + K */}
              <button type="button" onClick={(e) => { e.nativeEvent.stopImmediatePropagation(); document.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true })); }} className="flex h-[60px] min-w-0 flex-1 cursor-text items-center gap-3 rounded-full bg-white px-6 text-left text-[16px] text-[#4a5272] shadow-[0_18px_40px_-18px_rgba(10,16,48,.7)]">
                <Search className="h-5 w-5 shrink-0 text-[var(--dl-primary)]" /><span className="min-w-0 truncate">Search a page, a person or help</span>
              </button>
              <Link href={action.href} aria-label={action.label} className="inline-flex h-[60px] w-[60px] shrink-0 items-center justify-center gap-2 rounded-full bg-[#0b1030]/55 text-[15px] font-semibold text-white backdrop-blur-md transition-colors hover:bg-[#0b1030]/75 sm:w-auto sm:px-6">
                {office ? <ClipboardCheck className="h-[18px] w-[18px]" /> : <CalendarPlus className="h-[18px] w-[18px]" />}<span className="max-sm:hidden">{action.label}</span>
              </Link>
            </div>
          </div>
        </div>
      )}
    </motion.div>
  );
}
// the dashboard draws itself again every second for its own clock; the scene only needs to when its figures change
export const PlannerHero = memo(Hero, (a, b) => JSON.stringify(a) === JSON.stringify(b));

// ── Tiles ───────────────────────────────────────────────────────────────

export interface TileProps { icon: React.ElementType; tone: Tone; title: string; value: React.ReactNode; unit?: string; sub: string; pct?: number; href?: string; onClick?: () => void }

function Tile({ icon: Icon, tone, title, value, unit, sub, pct, href, onClick }: TileProps) {
  const t = TONE[tone];
  const card = "dl-card dl-tile group relative flex h-full w-full cursor-pointer flex-col overflow-hidden p-4 text-left transition-transform duration-300 hover:-translate-y-0.5";
  const style = { background: `linear-gradient(150deg, ${t.soft} 0%, ${t.soft} 55%, var(--dl-surface) 130%)`, borderColor: `color-mix(in srgb, ${t.ink} 18%, transparent)` };
  const inner = (
    <>
      <span className="pointer-events-none absolute -top-10 -right-10 h-28 w-28 rounded-full opacity-25 transition-transform duration-500 group-hover:scale-125" style={{ background: t.ink }} aria-hidden />
      <span className="pointer-events-none absolute -bottom-12 -left-6 h-24 w-24 rounded-full bg-[var(--dl-veil)]" aria-hidden />
      <span className="relative flex items-center gap-2.5">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] text-white shadow-sm" style={{ background: t.ink }}><Icon data-tile="" className="h-4 w-4" /></span>
        <span className="min-w-0 flex-1 truncate text-[13px] font-semibold" style={{ color: `color-mix(in srgb, ${t.ink} 72%, #0e1530)` }}>{title}</span>
      </span>
      <span className="relative mt-3 flex min-w-0 items-baseline gap-1.5">
        <span className="dl-display text-[30px] leading-none whitespace-nowrap text-[var(--dl-ink)] tabular-nums">{value}</span>
        {unit && <span className="truncate text-[12px] text-[var(--dl-ink-2)]">{unit}</span>}
      </span>
      <span className="relative mt-1 block truncate text-[12px] text-[var(--dl-ink-2)]" title={sub}>{sub}</span>
      {pct !== undefined && (
        <span className="relative mt-auto block pt-3">
          <span className="block h-1.5 overflow-hidden rounded-full bg-[var(--dl-tile-track)]">
            <motion.span className="block h-full rounded-full" style={{ background: t.ink }} initial={{ width: 0 }} animate={{ width: `${Math.max(0, Math.min(1, pct)) * 100}%` }} transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }} />
          </span>
        </span>
      )}
    </>
  );
  return (
    <motion.div variants={stagger.child} className="min-w-0 last:odd:col-span-2 @xl:last:odd:col-span-2 @4xl:last:odd:col-span-1">
      {href ? <Link href={href} className={card} style={style}>{inner}</Link> : <button type="button" onClick={onClick} className={card} style={style}>{inner}</button>}
    </motion.div>
  );
}

export function PlannerTiles({ tiles }: { tiles: TileProps[] }) {
  return (
    <div className="dl @container">
      <motion.div variants={stagger.parent} initial="hidden" animate="show" className="grid grid-cols-2 gap-3 @xl:grid-cols-3 @xl:gap-5 @4xl:grid-cols-5">
        {tiles.map((t) => <Tile key={t.title} {...t} />)}
      </motion.div>
    </div>
  );
}

const half = (n: number) => <CountUp value={n} decimals={Number.isInteger(n) ? 0 : 1} />;
const DAY = 864e5;
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const daysTo = (iso: string) => Math.round((startOfDay(parseISO(iso)) - startOfDay(new Date())) / DAY);

/** An employee's or team lead's five figures. */
export function employeeTiles(day: PlannerDay, leave: Record<string, any>, holidays: { name: string; date: string }[]): TileProps[] {
  const { blocks, tasks } = day, worked = workedMinutes(blocks), first = blocks[0];
  const late = tasks?.filter((t) => t.due_date && daysTo(t.due_date) < 0).length ?? 0, due = tasks?.filter((t) => t.due_date && daysTo(t.due_date) === 0).length ?? 0;
  const cl = Number(leave.casual_leave_balance ?? 0), cf = Number(leave.cl_carry_forward ?? 0), sl = Number(leave.sick_leave_balance ?? 0);
  const clAll = Number(leave.cl_total ?? 0), slAll = Number(leave.sl_total ?? 0), next = holidays[0], away = next ? daysTo(next.date) : 0;
  return [
    { icon: Clock3D, tone: "blue", title: "Worked today", value: worked ? span(worked) : "0h", sub: first ? `In since ${fmt(first.start)}` : "No punches yet", href: "/attendance" },
    { icon: Palmtree3D, tone: "green", title: "Casual leave", value: half(cl), unit: clAll ? `of ${clAll} left` : "left", sub: leave.is_in_probation ? "In probation" : leave.pending_leaves ? `${leave.pending_leaves} waiting for approval` : cf ? `${cf} carried forward` : "Nothing waiting", pct: clAll ? cl / clAll : undefined, href: "/leaves" },
    { icon: Stethoscope3D, tone: "coral", title: "Sick leave", value: half(sl), unit: slAll ? `of ${slAll} left` : "left", sub: `${Number(leave.sl_used ?? 0)} used this year`, pct: slAll ? sl / slAll : undefined, href: "/leaves" },
    { icon: CheckSquare3D, tone: "violet", title: "Open tasks", value: tasks ? <CountUp value={tasks.length} /> : "-", sub: late ? `${late} overdue` : due ? `${due} due today` : "Nothing overdue", href: "/project-management/tasks/my" },
    { icon: PartyPopper3D, tone: "sun", title: "Next holiday", value: !next ? "-" : away <= 0 ? "Today" : <><CountUp value={away} />d</>, unit: next && away > 0 ? `to ${format(parseISO(next.date), "d MMM")}` : "", sub: next?.name ?? "None listed", href: "/calendar" },
  ];
}

/** The office's five figures. */
export function officeTiles(kpis: Record<string, any>, openList: (title: string, list: any[]) => void): TileProps[] {
  const all = Math.max(1, Number(kpis.total_employees ?? 0)), share = (n: any) => Number(n ?? 0) / all, text = (n: any) => `${Math.round(share(n) * 100)}% of the office`;
  return [
    { icon: Users3D, tone: "blue", title: "Employees", value: <CountUp value={kpis.total_employees ?? 0} />, sub: "Open the list", pct: 1, href: "/employees" },
    { icon: Fingerprint3D, tone: "green", title: "ESSL entries", value: <CountUp value={kpis.present_today ?? 0} />, sub: text(kpis.present_today), pct: share(kpis.present_today), onClick: () => openList("Essl Entries Today", kpis.present_today_list || []) },
    { icon: Palmtree3D, tone: "sun", title: "On Leave", value: <CountUp value={kpis.on_leave_today ?? 0} />, sub: text(kpis.on_leave_today), pct: share(kpis.on_leave_today), onClick: () => openList("On Leave Today", kpis.on_leave_today_list || []) },
    { icon: Home3D, tone: "sky", title: "WFH", value: <CountUp value={kpis.wfh_today ?? 0} />, sub: text(kpis.wfh_today), pct: share(kpis.wfh_today), onClick: () => openList("Working From Home Today", kpis.wfh_today_list || []) },
    { icon: ClipboardCheck3D, tone: "coral", title: "Pending items", value: <CountUp value={kpis.pending_requests ?? 0} />, sub: "Awaiting review", href: "/leaves/approvals" },
  ];
}

// ── Your day ────────────────────────────────────────────────────────────

const START = 6 * 60, LABELS = 104, ROW = 94, GAP = 10;
const PARTS = [{ name: "Morning", Icon: Sunrise, tone: "sun" as const }, { name: "Afternoon", Icon: Sun3D, tone: "sky" as const }, { name: "Evening", Icon: Moon3D, tone: "violet" as const }];

/** Today from 6:00 to midnight in rows: work, breaks and the time now, with the person's open tasks above. */
export function PlannerBoard({ day }: { day: PlannerDay }) {
  const { blocks, minutes, tasks } = day;
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const [full, setFull] = useState(0);
  const [all, setAll] = useState(false);
  useEffect(() => {
    if (!box) return;
    const o = new ResizeObserver(() => setFull(box.clientWidth));
    o.observe(box);
    return () => o.disconnect();
  }, [box]);

  const small = full < 560 + LABELS, len = small ? 180 : 360, px = Math.max(1, full - (small ? 0 : LABELS)) / len;
  const pct = (m: number) => `${(m / len) * 100}%`;
  const rows = Array.from({ length: 1080 / len }, (_, i) => {
    const a = START + i * len, z = a + len;
    return { a, z, top: i * (ROW + GAP), part: PARTS[Math.floor((a - START) / 360)], work: blocks.filter((b) => b.tone === "blue").reduce((n, b) => n + Math.max(0, Math.min(z, b.end) - Math.max(a, b.start)), 0) };
  });
  const height = rows.length * (ROW + GAP) - GAP, worked = workedMinutes(blocks), rest = blocks.filter((b) => b.tone === "sun").reduce((n, b) => n + b.end - b.start, 0), live = blocks.find((b) => b.live);
  const shown = all ? tasks ?? [] : (tasks ?? []).slice(0, small ? 2 : 3);

  return (
    <section className="dl dl-card p-5 sm:p-6" aria-label="Your day">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="dl-title leading-none">Your day</h2>
          <p className="mt-2 text-[14.5px] text-[var(--dl-ink-2)]">{worked ? `${span(worked)} worked` : "No punches yet today"}{rest ? `, ${span(rest)} on breaks` : ""}{live && <>, now <span className="font-semibold text-[var(--dl-ink)]">{live.tone === "sun" ? "on a break" : live.title === "At work" ? "at work" : "working from home"}</span></>}</p>
        </div>
        <Link href="/attendance" className="dl-btn dl-btn-ghost !h-11 !px-5 !text-[14px]"><Clock className="h-4 w-4" />Attendance</Link>
      </div>

      {tasks && (
        <div className="my-6 flex flex-wrap items-center gap-x-4 gap-y-3">
          {tasks.length ? (
            <>
              <span className="flex h-10 items-center self-start text-[14.5px] font-semibold text-[var(--dl-ink)]">{tasks.length} open {tasks.length === 1 ? "task" : "tasks"}</span>
              <div className={`flex min-w-0 flex-1 flex-wrap items-center gap-2 ${small ? "order-3 basis-full" : ""}`}>
                {shown.map((t) => {
                  const n = t.due_date ? daysTo(t.due_date) : null, tone: Tone = n === null ? "ink" : n < 0 ? "coral" : n === 0 ? "sun" : "blue";
                  return (
                    <Link key={t.id} href="/project-management/tasks/my" title={`${t.title}${t.project?.name ? `, ${t.project.name}` : ""}`} className="flex h-10 max-w-[260px] items-center gap-2 rounded-full bg-[var(--dl-surface-2)] px-3.5 text-[13.5px] font-medium text-[var(--dl-ink)] transition-transform hover:-translate-y-0.5">
                      <span aria-hidden className="h-2 w-2 shrink-0 rounded-full" style={{ background: TONE[tone].bg }} />
                      <span className="truncate">{t.title}</span>
                      {n !== null && <span className="shrink-0 text-[12px] text-[var(--dl-ink-2)]">{n < 0 ? "Overdue" : n === 0 ? "Today" : format(parseISO(t.due_date!), "d MMM")}</span>}
                    </Link>
                  );
                })}
                {tasks.length > (small ? 2 : 3) && <button type="button" onClick={() => setAll(!all)} aria-expanded={all} className="h-10 cursor-pointer px-2 text-[13.5px] font-semibold whitespace-nowrap text-[var(--dl-primary)]">{all ? "Show less" : `${tasks.length - shown.length} more`}</button>}
              </div>
              <Link href="/project-management/tasks/my" className={`dl-btn dl-btn-ai !h-11 !px-5 !text-[14px] ${small ? "ml-auto" : "self-start"}`}>My tasks<ArrowRight className="h-4 w-4" /></Link>
            </>
          ) : <p className="flex h-10 items-center gap-2 text-[14.5px] font-semibold text-[var(--dl-ink)]"><CheckCheck className="h-[18px] w-[18px] text-[var(--dl-mint)]" />No open tasks.</p>}
        </div>
      )}

      <div ref={setBox} className={`flex gap-3 ${tasks ? "" : "mt-6"}`}>
        {!small && (
          <div className="relative w-[92px] shrink-0" style={{ height }}>
            {rows.map((r) => (
              <div key={r.a} className="absolute inset-x-0 flex flex-col justify-center" style={{ top: r.top, height: ROW }}>
                <r.part.Icon className="h-[18px] w-[18px]" style={{ color: TONE[r.part.tone].ink }} />
                <span className="mt-1.5 text-[14.5px] font-semibold text-[var(--dl-ink)]">{r.part.name}</span>
                <span className="text-[13px] text-[var(--dl-ink-2)]">{r.work ? `${span(r.work)} worked` : r.a > minutes ? "ahead" : "no work"}</span>
              </div>
            ))}
          </div>
        )}
        <div className="relative min-w-0 flex-1" style={{ height }}>
          {full > 0 && rows.map((r) => (
            <div key={r.a} className="absolute inset-x-0 overflow-hidden rounded-[18px] bg-[var(--dl-surface-2)]" style={{ top: r.top, height: ROW }}>
              {Array.from({ length: len / 60 }, (_, i) => (
                <span key={i} className="absolute inset-y-0 border-[var(--dl-line)]" style={{ left: pct(i * 60), borderLeftWidth: i ? 1 : 0, borderLeftStyle: "solid" }}>
                  <span className="absolute top-1.5 left-2.5 text-[12px] font-medium text-[var(--dl-ink-2)] tabular-nums">{fmt(r.a + i * 60)}</span>
                </span>
              ))}
              {blocks.filter((b) => b.start < r.z && b.end > r.a).map((b, i) => {
                const a = Math.max(b.start, r.a), z = Math.min(b.end, r.z), w = (z - a) * px - 2, cut = a > b.start, runs = z < b.end;
                return (
                  <motion.div key={b.id} initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} transition={{ type: "spring", stiffness: 340, damping: 32, delay: Math.min(i, 8) * 0.04 }}
                    title={`${b.title}, ${fmt(b.start)} to ${b.live ? "now" : fmt(b.end)}`} role="img" aria-label={`${b.title}, ${fmt(b.start)} to ${b.live ? "now" : fmt(b.end)}`}
                    className="absolute flex h-14 flex-col justify-center overflow-hidden"
                    style={{ left: `calc(${pct(a - r.a)} + 1px)`, width: `max(3px, calc(${pct(z - a)} - 2px))`, top: 30, background: TONE[b.tone].bg, color: b.tone === "sun" ? "#3a2500" : "#fff", borderRadius: w < 24 ? 5 : `${cut ? 4 : 14}px ${runs ? 4 : 14}px ${runs ? 4 : 14}px ${cut ? 4 : 14}px`, paddingInline: w < 60 ? 0 : 10 }}>
                    {w >= 60 && <span className="truncate text-[13px] leading-tight font-semibold">{b.title}</span>}
                    {w >= 100 && <span className="mt-0.5 truncate text-[12px] tabular-nums">{fmt(b.start)}–{b.live ? "now" : fmt(b.end)}</span>}
                  </motion.div>
                );
              })}
              {minutes >= r.a && minutes < r.z && (
                <span aria-hidden className="pointer-events-none absolute inset-y-0" style={{ left: pct(minutes - r.a) }}>
                  <span className="absolute inset-y-0 w-[2px] -translate-x-1/2 bg-[var(--dl-coral)]" />
                  <span className="absolute top-0.5 -translate-x-1/2 rounded-full bg-[#c92f52] px-1.5 text-[12px] leading-[18px] font-bold text-white tabular-nums">{fmt(minutes)}</span>
                </span>
              )}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

// ── Attendance this week (admin) ────────────────────────────────────────

/** The last working days' attendance as the planner's week bars. */
export function PlannerWeek() {
  const [data, setData] = useState<{ average: number; series: { date: string; value: number }[] } | null>(null);
  const [on, setOn] = useState<number | null>(null);
  useEffect(() => {
    let gone = false;
    api.get("/dashboard/analytics").then((r) => !gone && r.data?.daily?.series && setData(r.data.daily)).catch(() => {});
    return () => { gone = true; };
  }, []);
  const days = data?.series.slice(-7) ?? [];
  if (!days.length) return null;
  const mean = days.reduce((n, d) => n + d.value, 0) / days.length, at = on === null ? null : days[on];
  return (
    <section className="dl dl-card p-5 sm:p-6" aria-label="Attendance by day">
      <h2 className="dl-title leading-none">Attendance by day</h2>
      <p className="mt-2 text-[14.5px] text-[var(--dl-ink-2)]">{at ? `${format(parseISO(at.date), "EEEE d MMMM")}: ${at.value.toFixed(1)}%` : `Last ${days.length} working days, ${mean.toFixed(1)}% on average`}</p>
      <div className="relative mt-6 grid h-[210px] gap-2 sm:gap-4" style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }} onMouseLeave={() => setOn(null)}>
        <span aria-hidden className="pointer-events-none absolute inset-x-0 z-[1] border-t border-dashed border-[#7d88ab]" style={{ bottom: `calc((100% - 46px) * ${Math.min(100, mean) / 100} + 46px)` }} />
        {days.map((d, i) => (
          <div key={d.date} className="flex h-full min-w-0 flex-col items-center gap-1.5" onMouseEnter={() => setOn(i)}>
            <div className="relative flex w-full flex-1 items-end overflow-hidden rounded-xl bg-[var(--dl-surface-2)]">
              <motion.span className="flex w-full justify-center rounded-xl pt-2 text-[13px] font-semibold tabular-nums" initial={{ height: 0 }} animate={{ height: `${Math.max(3, Math.min(100, d.value))}%` }} transition={{ duration: 0.8, delay: 0.1 + i * 0.06, ease: [0.22, 1, 0.36, 1] }}
                style={{ background: i === days.length - 1 ? "var(--dl-primary)" : "#8cc8f5", color: i === days.length - 1 ? "#fff" : "#0e1530" }}>{Math.round(d.value)}%</motion.span>
            </div>
            <span className="text-[12px] leading-4 font-semibold text-[var(--dl-ink-2)]">{format(parseISO(d.date), "EEE")}</span>
            <span className="text-[13px] leading-5 font-semibold text-[var(--dl-ink)]">{format(parseISO(d.date), "d")}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
