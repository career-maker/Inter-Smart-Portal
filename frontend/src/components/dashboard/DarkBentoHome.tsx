"use client";

import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { format, parseISO, subDays } from "date-fns";
import {
  BarChart3, CalendarDays, CalendarOff, ClipboardList, Fingerprint, Home, HeartPulse, ListChecks, Palmtree,
  Sparkles, TrendingUp, Trophy, Users, type LucideIcon,
} from "lucide-react";
import api from "@/services/api";

/* The Dark Bento theme's dashboard: the reference picture's blocks (headline over the planet, three small charts, seven
   cylinders, the orb, the lit card and the row of cards), filled with the portal's own figures. Styles: themes.css, ".db-". */

type Point = { label: string; value: number };
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
const pct = (part: number, all: number) => (all > 0 ? Math.min(100, Math.round((part / all) * 100)) : 0);
const num = (n: number) => Number(n.toFixed(1)).toLocaleString("en-IN");
const hm = (minutes: number) => `${Math.floor(minutes / 60)}h ${String(Math.round(minutes % 60)).padStart(2, "0")}m`;
const change = (now: number, before: number) => (before > 0 ? Math.round(((now - before) / before) * 100) : 0);
const signed = (n: number) => `${n > 0 ? "+" : ""}${n}%`;

// ── Pieces ──

function Tile({ icon: Icon }: { icon: LucideIcon }) {
  return <span className="db-icon" aria-hidden="true"><Icon /></span>;
}

/** Small card with a chart. The chart repeats the last days, so it is described once in words. */
function Mini({ icon, label, value, kind, points }: { icon: LucideIcon; label: string; value: string; kind: "line" | "bars" | "steps"; points: Point[] }) {
  const id = useId();
  const W = 132, H = 58, max = Math.max(1, ...points.map((p) => p.value)), min = kind === "bars" ? 0 : Math.min(...points.map((p) => p.value), max) * 0.9;
  const x = (i: number) => (points.length > 1 ? (i / (points.length - 1)) * (W - 8) + 4 : W / 2);
  const y = (v: number) => H - 8 - ((v - min) / Math.max(0.001, max - min)) * (H - 22);
  const pts = points.map((p, i) => [x(i), y(p.value)] as const);
  const curve = pts.map(([a, b], i) => (i ? `C${(pts[i - 1][0] + a) / 2},${pts[i - 1][1]} ${(pts[i - 1][0] + a) / 2},${b} ${a},${b}` : `M${a},${b}`)).join("");
  const straight = pts.map(([a, b], i) => `${i ? "L" : "M"}${a},${b}`).join("");
  const last = pts[pts.length - 1];
  return (
    <article className="db-mini">
      <header><Tile icon={icon} /><p><span>{label}</span><strong>{value}</strong></p></header>
      {points.length > 1 && (
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${label}: ${points.map((p) => `${p.label} ${num(p.value)}`).join(", ")}`}>
          <defs>
            <linearGradient id={`${id}g`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#1fd12e" stopOpacity=".3" /><stop offset="1" stopColor="#1fd12e" stopOpacity="0" /></linearGradient>
            <linearGradient id={`${id}b`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#58b0ff" /><stop offset=".55" stopColor="#2563eb" /><stop offset="1" stopColor="#2563eb" stopOpacity=".1" /></linearGradient>
            <linearGradient id={`${id}t`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#1fb893" stopOpacity=".75" /><stop offset="1" stopColor="#1fb893" stopOpacity="0" /></linearGradient>
          </defs>
          {kind === "line" && <>
            <path d={`${curve}L${last[0]},${H}L${pts[0][0]},${H}Z`} fill={`url(#${id}g)`} />
            <path d={curve} className="db-green" />
            <circle cx={last[0]} cy={last[1]} r="3" fill="#7bf08a" />
          </>}
          {kind === "bars" && points.map((p, i) => {
            const w = (W - 8) / points.length, on = i === points.length - 1;
            return <rect key={p.label} x={4 + i * w + w * 0.14} y={y(p.value)} width={w * 0.72} height={H - y(p.value)} rx="3" fill={on ? `url(#${id}b)` : "#4a5870"} fillOpacity={on ? 1 : 0.55} className={on ? "db-glow" : undefined} />;
          })}
          {kind === "bars" && <line x1="4" x2={W - 4} y1={y(sum(points.map((p) => p.value)) / points.length)} y2={y(sum(points.map((p) => p.value)) / points.length)} stroke="#7e8aa0" strokeOpacity=".6" strokeWidth=".7" strokeDasharray="3 2.5" />}
          {kind === "steps" && <>
            {pts.map(([a, b]) => <line key={a} x1={a} x2={a} y1={b} y2={H} stroke={`#1fb893`} strokeOpacity=".4" strokeWidth=".8" />)}
            <path d={`${straight}L${last[0]},${H}L${pts[0][0]},${H}Z`} fill={`url(#${id}t)`} fillOpacity=".3" />
            <path d={straight} fill="none" stroke="#1fb893" strokeWidth="1.3" strokeLinejoin="round" />
            <circle cx={last[0]} cy={last[1]} r="2.6" fill="#3fdcb4" />
          </>}
        </svg>
      )}
    </article>
  );
}

/** One glass tube: grey when it is an ordinary day, the lit nebula for the chosen one. */
function Tube({ value, text, share, on }: { value: string; text: string; share: number; on: boolean }) {
  const id = useId();
  const top = 146 - Math.max(0.05, Math.min(1, share)) * 112; // surface of the filling
  return (
    <li className={on ? "is-on" : undefined}>
      <svg viewBox="0 0 52 160" aria-hidden="true">
        <defs>
          <linearGradient id={`${id}f`} x1="0" x2="1" y1="0" y2="0"><stop offset="0" stopColor="#14171d" /><stop offset=".5" stopColor="#343945" /><stop offset="1" stopColor="#14171d" /></linearGradient>
          <linearGradient id={`${id}d`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#0c0e13" stopOpacity="0" /><stop offset="1" stopColor="#0c0e13" stopOpacity=".85" /></linearGradient>
          <clipPath id={`${id}c`}><path d={`M3,${top} V146 A23,7.5 0 0 0 49,146 V${top} A23,7.5 0 0 1 3,${top}Z`} /></clipPath>
        </defs>
        <path d="M2,12 V147 A24,8.5 0 0 0 50,147 V12" fill="#10141b" fillOpacity=".35" stroke="#3a404c" strokeWidth=".8" />
        <g clipPath={`url(#${id}c)`}>
          {on ? <image href="/images/dark-bento/nebula.webp" x="2" y="40" width="48" height="118" preserveAspectRatio="xMidYMax slice" />
            : <><rect x="2" y={top} width="48" height="160" fill={`url(#${id}f)`} /><rect x="2" y={top} width="48" height={158 - top} fill={`url(#${id}d)`} /></>}
        </g>
        <ellipse cx="26" cy={top} rx="23" ry="7.5" fill={on ? "#1d5fae" : "#0b0d11"} stroke={on ? "#dff3ff" : "#4b515d"} strokeWidth={on ? 1.3 : 0.8} />
        <ellipse cx="26" cy="12" rx="24" ry="8.5" fill="#0b0d11" stroke="#3a404c" strokeWidth=".8" />
        <text x="26" y="15.4" textAnchor="middle">{value}</text>
      </svg>
      <span>{text}</span>
    </li>
  );
}

interface HomeProps {
  title: string; note: ReactNode;
  headline: { label: string; value: string; faint?: string; pill: string; mark: string; good?: boolean };
  minis: { icon: LucideIcon; label: string; value: string; kind: "line" | "bars" | "steps"; points: Point[] }[];
  chart: { label: string; value: string; faint?: string; delta?: string; down?: boolean; note: string; chip: { href: string; text: string }; days: { key: string; text: string; value: string; amount: number }[]; empty: string };
  orb: { title: string; share: number; rows: { label: string; value: string; tone?: "red" | "blue" }[] };
  lit: { label: string; title: string; chip: string; href: string };
  rowTitle: string;
  cards: { icon: LucideIcon; title: string; sub: string; badge: string; tone: "blue" | "green"; facts: [string, string][]; href?: string; onClick?: () => void }[];
}

function DarkBentoHome({ title, note, headline, minis, chart, orb, lit, rowTitle, cards }: HomeProps) {
  const top = Math.max(1, ...chart.days.map((d) => d.amount));
  const level = 100 - Math.max(4, Math.min(100, orb.share));
  return (
    <div className="db-home">
      <div className="db-head">
        <div className="db-headline">
          <h1>{title}</h1>
          <div className="db-note">{note}</div>
          <p className="db-label">{headline.label}</p>
          <p className="db-figure">{headline.value}{headline.faint && <span>{headline.faint}</span>}
            <span className="db-pill">{headline.pill}<b data-good={headline.good === false ? "false" : "true"}>{headline.mark}</b></span>
          </p>
        </div>
        <div className="db-minis">{minis.map((m) => <Mini key={m.label} {...m} />)}</div>
      </div>

      <div className="db-main">
        <section className="db-panel" aria-label={chart.label}>
          <div className="db-panel-head">
            <div>
              <h2>{chart.label}</h2>
              <p className="db-sum">{chart.value}{chart.faint && <span>{chart.faint}</span>} {chart.delta && <b data-down={chart.down ? "true" : "false"}>{chart.delta}</b>}<small>{chart.note}</small></p>
            </div>
            <Link href={chart.chip.href} className="db-chip"><ClipboardList aria-hidden="true" />{chart.chip.text}</Link>
          </div>
          {chart.days.length ? (
            <>
              <ul className="db-tubes" aria-hidden="true">{chart.days.map((d, i) => <Tube key={d.key} value={d.value} text={d.text} share={d.amount / top} on={i === chart.days.length - 1} />)}</ul>
              <ul className="sr-only">{chart.days.map((d) => <li key={d.key}>{d.text}: {d.value}</li>)}</ul>
            </>
          ) : <p className="db-empty" role="status">{chart.empty}</p>}
        </section>

        <section className="db-side" aria-label={orb.title}>
          <h2>{orb.title}</h2>
          <div className="db-side-top">
            <div className="db-orb" role="img" aria-label={`${Math.round(orb.share)}%`}>
              <span className="db-orb-in"><i style={{ top: `${level}%` }} /><b>{Math.round(orb.share)}%</b></span>
              <span className="db-pour" />
            </div>
            <dl>{orb.rows.map((r) => <div key={r.label}><dt>{r.label}</dt><dd data-tone={r.tone}>{r.value}</dd></div>)}</dl>
          </div>
          <Link href={lit.href} className="db-lit">
            <Sparkles aria-hidden="true" className="db-lit-mark" />
            <span>{lit.label}</span><strong>{lit.title}</strong><em>{lit.chip}</em>
            <svg viewBox="0 0 90 100" aria-hidden="true" className="db-stars">
              {[[34, 54, 32], [70, 22, 16], [70, 82, 15]].map(([x, y, r]) => <path key={r} d={`M${x},${y - r} Q${x + r * 0.16},${y - r * 0.16} ${x + r},${y} Q${x + r * 0.16},${y + r * 0.16} ${x},${y + r} Q${x - r * 0.16},${y + r * 0.16} ${x - r},${y} Q${x - r * 0.16},${y - r * 0.16} ${x},${y - r}Z`} />)}
            </svg>
          </Link>
        </section>
      </div>

      <h2 className="db-row-title">{rowTitle}</h2>
      <div className="db-cards">
        {cards.map((c) => {
          const inner = (
            <>
              <span className="db-card-top"><Tile icon={c.icon} /><i data-tone={c.tone}>{c.badge}</i></span>
              <strong>{c.title}</strong><span className="db-card-sub">{c.sub}</span>
              <span className="db-facts">{c.facts.map(([k, v]) => <span key={k}><small>{k}:</small>{v}</span>)}</span>
            </>
          );
          return c.onClick ? <button key={c.title} type="button" onClick={c.onClick} className="db-card">{inner}</button> : <Link key={c.title} href={c.href || "/dashboard"} className="db-card">{inner}</Link>;
        })}
      </div>
    </div>
  );
}

// ── Super Admin: the whole office ──

interface Analytics {
  daily: { average: number; previous: number; series: { date: string; value: number }[] };
  departments: { teams: { name: string; people: number; rate: number }[] };
  leave_years: { months: number[] }[];
  month: number;
}
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function DarkBentoOffice({ name, date, kpis, onOpenList }: { name: string; date: string; kpis: Record<string, any>; onOpenList: (title: string, list: any[]) => void }) {
  const [data, setData] = useState<Analytics | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let on = true;
    api.get("/dashboard/analytics").then((r) => { if (on) { if (r.data?.daily?.series) setData(r.data); else setFailed(true); } }).catch(() => on && setFailed(true));
    return () => { on = false; };
  }, []);

  const n = (k: string) => Number(kpis[k] ?? 0);
  const all = n("total_employees"), present = n("present_today"), leave = n("on_leave_today"), wfh = n("wfh_today"), pending = n("pending_requests");
  const series = data?.daily.series ?? [], week = series.slice(-7), before = series.slice(-14, -7);
  const total = sum(week.map((d) => d.value)), delta = before.length === week.length ? change(total, sum(before.map((d) => d.value))) : 0;
  const best = data ? [...data.departments.teams].filter((t) => t.people > 0).sort((a, b) => b.rate - a.rate)[0] : undefined;
  const months = data?.leave_years[0]?.months.slice(0, data.month) ?? [];
  const points = (rows: { date: string; value: number }[]) => rows.map((d) => ({ label: format(parseISO(d.date), "d MMM"), value: d.value }));
  const share = (v: number) => `${pct(v, all)}%`;

  return (
    <DarkBentoHome
      title={`Good to see you, ${name}`}
      note={date}
      headline={{ label: "Present today", value: num(present), faint: ` / ${num(all)}`, pill: "Of the office", mark: share(present), good: true }}
      minis={[
        { icon: BarChart3, label: "Average a day", value: data ? num(data.daily.average) : "-", kind: "line", points: points(series.slice(-10)) },
        { icon: TrendingUp, label: "Last working day", value: week.length ? num(week[week.length - 1].value) : "-", kind: "bars", points: points(week) },
        { icon: Palmtree, label: "Leave this month", value: months.length ? `${num(months[months.length - 1])} days` : "-", kind: "steps", points: months.slice(-8).map((v, i, a) => ({ label: MONTHS[months.length - a.length + i], value: v })) },
      ]}
      chart={{
        label: "People present", value: num(total), delta: delta ? signed(delta) : undefined, down: delta < 0,
        note: before.length === week.length && week.length ? "From the 7 days before" : "Last working days", chip: { href: "/leaves/approvals", text: `Pending: ${num(pending)}` },
        days: week.map((d) => ({ key: d.date, text: format(parseISO(d.date), "EEE, d"), value: num(d.value), amount: d.value })),
        empty: failed ? "The attendance chart could not be loaded. Refresh the page to try again." : data ? "No working days to show yet." : "Loading the attendance chart...",
      }}
      orb={{ title: "Today's attendance", share: pct(present, all), rows: [
        { label: "On leave", value: num(leave), tone: "red" },
        { label: "Working from home", value: num(wfh), tone: "blue" },
        { label: "Not checked in", value: num(Math.max(0, all - present - leave - wfh)) },
      ] }}
      lit={best ? { label: "Best attendance, 30 days", title: best.name, chip: `Present: ${best.rate}%`, href: "/attendance/management" } : { label: "Attendance", title: "All employees", chip: "Open the list", href: "/attendance/management" }}
      rowTitle="Office today"
      cards={[
        { icon: Users, title: "Employees", sub: "Everyone on the rolls", badge: "View all", tone: "blue", facts: [["Total", num(all)], ["Checked in", num(present)]], href: "/employees" },
        { icon: Fingerprint, title: "ESSL entries", sub: "Punched in today", badge: share(present), tone: "green", facts: [["Today", num(present)], ["Average", data ? num(data.daily.average) : "-"]], onClick: () => onOpenList("Essl Entries Today", kpis.present_today_list || []) },
        { icon: CalendarOff, title: "On Leave", sub: "Away today", badge: share(leave), tone: "blue", facts: [["Today", num(leave)], ["Pending", num(pending)]], onClick: () => onOpenList("On Leave Today", kpis.on_leave_today_list || []) },
        { icon: Home, title: "WFH", sub: "Working from home", badge: share(wfh), tone: "green", facts: [["Today", num(wfh)], ["In office", num(present)]], onClick: () => onOpenList("Working From Home Today", kpis.wfh_today_list || []) },
      ]}
    />
  );
}

// ── Everybody else: their own fortnight ──

export function DarkBentoMine({ profile, date, leave, holidays, onAward }: {
  profile: Record<string, any>; date: string; leave: Record<string, any>; holidays: { name: string; date: string }[]; onAward?: () => void;
}) {
  const [days, setDays] = useState<{ date: string; total_working_minutes?: number | null; is_working_day?: boolean }[] | null>(null);
  const [tasks, setTasks] = useState<{ due_date?: string | null }[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let on = true;
    const day = (d: Date) => format(d, "yyyy-MM-dd"), now = new Date();
    api.get("/reports/attendance-summary", { params: { start_date: day(subDays(now, 20)), end_date: day(now), user_id: profile.id } })
      .then((r) => on && setDays(r.data?.data?.[0]?.daily_status ?? [])).catch(() => on && setFailed(true));
    api.get("/project-tasks/my", { params: { status: "active", per_page: 50 } }).then((r) => on && setTasks(Array.isArray(r.data?.data) ? r.data.data : [])).catch(() => {});
    return () => { on = false; };
  }, [profile.id]);

  // working days, and any other day that was worked
  const worked = useMemo(() => (days ?? []).filter((d) => d.is_working_day || Number(d.total_working_minutes) > 0).map((d) => ({ date: d.date, min: Number(d.total_working_minutes ?? 0) })), [days]);
  const week = worked.slice(-7), before = worked.slice(-14, -7), total = sum(week.map((d) => d.min));
  const today = worked.find((d) => d.date === format(new Date(), "yyyy-MM-dd"))?.min ?? 0;
  const delta = before.length === 7 ? change(total, sum(before.map((d) => d.min))) : 0;
  const did = worked.slice(-14).filter((d) => d.min > 0), average = did.length ? sum(did.map((d) => d.min)) / did.length : 0;
  const cl = Number(leave.casual_leave_balance ?? 0), sl = Number(leave.sick_leave_balance ?? 0), clAll = Number(leave.cl_total ?? 0), slAll = Number(leave.sl_total ?? 0), pending = Number(leave.pending_leaves ?? 0);
  const late = tasks?.filter((t) => t.due_date && t.due_date.slice(0, 10) < format(new Date(), "yyyy-MM-dd")).length ?? 0;
  const label = (d: string) => format(parseISO(d), "d MMM"), next = holidays[0];
  const status = profile.attendance_status || "Not punched in", lead = profile.team_lead;

  return (
    <DarkBentoHome
      title={`Good to see you, ${profile.first_name}`}
      note={<>
        <span>{date}</span>
        {lead && <span>Lead: {lead.name} <Link href={`/chat?userId=${lead.id}`}>Contact</Link></span>}
        {onAward && <button type="button" onClick={onAward}><Trophy aria-hidden="true" />{profile.active_recognition?.title}</button>}
      </>}
      headline={{ label: "Worked today", value: hm(today), pill: "Status", mark: status, good: status === "Punched In" }}
      minis={[
        { icon: BarChart3, label: "Average a day", value: hm(average), kind: "line", points: worked.slice(-10).map((d) => ({ label: label(d.date), value: d.min / 60 })) },
        { icon: TrendingUp, label: "Days worked", value: `${week.filter((d) => d.min > 0).length} of ${week.length}`, kind: "bars", points: week.map((d) => ({ label: label(d.date), value: d.min / 60 })) },
        { icon: CalendarDays, label: "Last 14 days", value: hm(sum(worked.slice(-14).map((d) => d.min))), kind: "steps", points: worked.slice(-8).map((d, i, all) => ({ label: label(d.date), value: sum(all.slice(0, i + 1).map((e) => e.min)) / 60 })) },
      ]}
      chart={{
        label: "Hours worked", value: `${Math.floor(total / 60)}h`, faint: ` ${String(Math.round(total % 60)).padStart(2, "0")}m`, delta: delta ? signed(delta) : undefined, down: delta < 0,
        note: before.length === 7 ? "From the 7 days before" : "Last working days", chip: { href: "/leaves/apply", text: "Apply leave" },
        days: week.map((d) => ({ key: d.date, text: format(parseISO(d.date), "EEE, d"), value: `${num(d.min / 60)}h`, amount: d.min })),
        empty: failed ? "Your hours could not be loaded. Refresh the page to try again." : days ? "No working days to show yet." : "Loading your hours...",
      }}
      orb={{ title: "Leave balance", share: pct(cl + sl, clAll + slAll), rows: [
        { label: "Casual leave", value: `${num(cl)} of ${num(clAll)}`, tone: "blue" },
        { label: "Sick leave", value: `${num(sl)} of ${num(slAll)}` },
        { label: "Waiting for approval", value: num(pending), tone: pending ? "red" : undefined },
      ] }}
      lit={next ? { label: "Next holiday", title: next.name, chip: format(parseISO(next.date), "EEEE, d MMM"), href: "/calendar" } : { label: "Calendar", title: "Your month", chip: "Open", href: "/calendar" }}
      rowTitle="Your day"
      cards={[
        { icon: Fingerprint, title: "Attendance", sub: `Today: ${hm(today)}`, badge: status, tone: status === "Punched In" ? "green" : "blue", facts: [["Average", hm(average)], ["7 days", hm(total)]], href: "/attendance" },
        { icon: Palmtree, title: "Casual leave", sub: `${num(cl)} days left`, badge: leave.is_in_probation ? "In probation" : "Apply", tone: "blue", facts: [["Used", num(Number(leave.cl_used ?? 0))], ["Carried over", num(Number(leave.cl_carry_forward ?? 0))]], href: "/leaves/apply" },
        { icon: HeartPulse, title: "Sick leave", sub: `${num(sl)} days left`, badge: "Apply", tone: "green", facts: [["Used", num(Number(leave.sl_used ?? 0))], ["This year", num(slAll)]], href: "/leaves/apply" },
        { icon: ListChecks, title: "Open tasks", sub: tasks ? `${tasks.length}${tasks.length === 50 ? "+" : ""} on your list` : "Your task list", badge: late ? `${late} overdue` : "On time", tone: late ? "blue" : "green", facts: [["Open", tasks ? String(tasks.length) : "-"], ["Overdue", tasks ? String(late) : "-"]], href: "/project-management/tasks/my" },
      ]}
    />
  );
}
