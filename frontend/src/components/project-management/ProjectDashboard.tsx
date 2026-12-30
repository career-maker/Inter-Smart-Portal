"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { format, formatDistanceToNowStrict, parseISO } from "date-fns";
import { CheckCircle2, Circle, Loader2, MessageSquare } from "lucide-react";
import { CheckCircle23D, Flag3D } from "@/components/ui/icons3d";
import api from "@/services/api";

type Stage = { name: string; tasks: number; percent: number; state: "Completed" | "In progress" | "Waiting" };
type TaskRow = { id: number; title: string; due_date: string; assignees: string[]; days_late?: number; priority?: string; workload?: number };
type Budget = { budget: number; used: number; left: number; percent: number; overrun: number; departments: { team: string; budget: number; used: number; over: boolean }[] };
type LogItem = { type: "comment" | "finished"; at: string | null; who: string | null; task_id: number; task: string; text: string | null };
type Dashboard = {
  progress: { percent: number; done: number; total: number; excluded: number };
  stages: Stage[];
  launch: { date: string | null; days_left: number | null; is_live: boolean; live_date: string | null };
  summary: { start_date: string | null; end_date: string | null; leader: string | null; status: string; team: string | null };
  budget: Budget | null;
  risks: { overdue_high: number; overdue_medium: number; over_budget_percent: number | null };
  overdue: TaskRow[];
  upcoming: TaskRow[];
  handle_time: { name: string; days: number; tasks: number }[];
  log: LogItem[];
};

const INDIGO = "var(--portal-primary-color, #5D60EF)";
const fmt = (d?: string | null) => (d ? format(parseISO(d), "dd MMM yyyy") : "—");
const days = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1)} d`;

function Card({ title, children, className = "" }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 shadow-sm min-w-0 ${className}`}>
      <h2 className="text-sm font-semibold text-slate-900 dark:text-white text-center mb-3">{title}</h2>
      {children}
    </section>
  );
}

function Ring({ percent, size = 96 }: { percent: number; size?: number }) {
  const r = size / 2 - 8;
  const c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${percent}% complete`}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#E5E7EB" strokeWidth="8" />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={INDIGO} strokeWidth="8" strokeLinecap="round" strokeDasharray={`${(c * Math.min(percent, 100)) / 100} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      <text x="50%" y="50%" textAnchor="middle" dominantBaseline="central" className="fill-slate-900 dark:fill-white" style={{ fontSize: size / 4, fontWeight: 600 }}>{percent}%</text>
    </svg>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="text-xs text-slate-400 text-center py-6">{text}</p>;
}

export function ProjectDashboard({ projectId }: { projectId: number }) {
  const [data, setData] = useState<Dashboard | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    setData(null);
    setFailed(false);
    api.get(`/projects/${projectId}/dashboard`)
      .then((r) => alive && setData(r.data?.data ?? null))
      .catch(() => alive && setFailed(true));
    return () => { alive = false; };
  }, [projectId]);

  if (failed) return null; // the rest of the page still works without it
  if (!data) {
    return <div className="flex items-center justify-center py-10 text-slate-400"><Loader2 className="w-5 h-5 animate-spin" aria-label="Loading dashboard" /></div>;
  }

  const { progress, stages, launch, summary, budget, risks, overdue, upcoming, handle_time, log } = data;
  const maxHandle = Math.max(1, ...handle_time.map((h) => h.days));
  const budgetMax = budget ? Math.max(budget.budget, budget.used, 1) : 1;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
      {/* Row 1 */}
      <Card title="Overall Progress" className="lg:col-span-2 flex flex-col items-center">
        <div className="flex flex-col items-center gap-1">
          <Ring percent={progress.percent} />
          <span className="text-[11px] text-slate-500">{progress.done} of {progress.total} tasks done</span>
        </div>
      </Card>

      <Card title="Stages" className="lg:col-span-7">
        <div className="h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden mb-4" role="progressbar" aria-valuenow={progress.percent} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full rounded-full" style={{ width: `${progress.percent}%`, background: INDIGO }} />
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {stages.map((s) => (
            <div key={s.name} className="flex flex-col items-center text-center gap-1">
              <span className="text-sm font-medium text-slate-900 dark:text-white">{s.name}</span>
              {s.state === "Completed" ? <CheckCircle23D className="w-8 h-8 text-emerald-500" /> : s.state === "In progress" ? <span className="text-sm font-semibold" style={{ color: INDIGO }}>{s.percent}%</span> : <Circle className="w-8 h-8 text-slate-300" />}
              <span className="text-[11px] text-slate-500">{s.state}{s.tasks > 0 ? ` · ${s.tasks} task${s.tasks === 1 ? "" : "s"}` : ""}</span>
            </div>
          ))}
        </div>
        {progress.excluded > 0 && <p className="text-[11px] text-slate-400 text-center mt-3">{progress.excluded} on hold, rejected or cancelled task{progress.excluded === 1 ? "" : "s"} not counted</p>}
      </Card>

      <Card title={launch.is_live ? "Live Since" : "Projected Launch Date"} className="lg:col-span-3 !bg-emerald-50 dark:!bg-emerald-950/30">
        <div className="flex items-center justify-center gap-3">
          <Flag3D className="w-8 h-8 text-emerald-600 shrink-0" />
          <div>
            <div className="text-xs text-slate-600 dark:text-slate-300">{fmt(launch.is_live ? launch.live_date : launch.date)}</div>
            {!launch.is_live && launch.days_left !== null && (
              <div className={`text-xl font-semibold ${launch.days_left < 0 ? "text-red-600" : "text-slate-900 dark:text-white"}`}>
                {launch.days_left < 0 ? `${Math.abs(launch.days_left)} days late` : `${launch.days_left} days`}
              </div>
            )}
            {!launch.is_live && launch.days_left === null && <div className="text-sm text-slate-500">No end date set</div>}
          </div>
        </div>
      </Card>

      {/* Row 2 */}
      <Card title="Risks" className="lg:col-span-3">
        <ul className="space-y-3 text-sm">
          <li className="flex items-center gap-3"><span className={`text-lg font-semibold w-12 ${risks.over_budget_percent ? "text-red-600" : "text-emerald-600"}`}>{risks.over_budget_percent ? `${risks.over_budget_percent}%` : "0"}</span><span className="text-slate-600 dark:text-slate-300">{risks.over_budget_percent ? "Over the budget (person-days)" : budget ? "Within budget" : "No budget set"}</span></li>
          <li className="flex items-center gap-3"><span className={`text-lg font-semibold w-12 ${risks.overdue_high ? "text-red-600" : "text-emerald-600"}`}>{risks.overdue_high}</span><span className="text-slate-600 dark:text-slate-300">Overdue tasks (high risk)</span></li>
          <li className="flex items-center gap-3"><span className={`text-lg font-semibold w-12 ${risks.overdue_medium ? "text-amber-500" : "text-emerald-600"}`}>{risks.overdue_medium}</span><span className="text-slate-600 dark:text-slate-300">Overdue tasks (medium risk)</span></li>
        </ul>
      </Card>

      {budget && (
        <Card title="Project Budget (person-days)" className="lg:col-span-4">
          <div className="flex items-end gap-5">
            <div className="flex items-end gap-2 h-28">
              {[{ l: "Total", v: budget.budget, c: "#1F2937" }, { l: "Used", v: budget.used, c: budget.used > budget.budget ? "#EF4444" : INDIGO }].map((b) => (
                <div key={b.l} className="flex flex-col items-center gap-1 w-12">
                  <div className="w-full rounded-t-md" style={{ height: `${Math.max(4, (b.v / budgetMax) * 96)}px`, background: b.c }} title={`${b.l}: ${days(b.v)}`} />
                  <span className="text-[10px] text-slate-500">{b.l}</span>
                </div>
              ))}
            </div>
            <dl className="text-sm space-y-1.5 flex-1">
              <div className="flex justify-between gap-2"><dt className="text-slate-500">Total</dt><dd className="font-semibold">{days(budget.budget)}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-slate-500">Remaining</dt><dd className={`font-semibold ${budget.left < 0 ? "text-red-600" : ""}`}>{days(budget.left)}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-slate-500">Used</dt><dd className={`font-semibold ${budget.overrun > 0 ? "text-red-600" : ""}`}>{budget.percent}%</dd></div>
            </dl>
          </div>
        </Card>
      )}

      <Card title="Overdue Tasks" className={budget ? "lg:col-span-5" : "lg:col-span-9"}>
        {overdue.length === 0 ? <Empty text="No overdue tasks" /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead><tr className="text-slate-500"><th className="text-left font-medium py-1.5 pr-2">Overdue</th><th className="text-left font-medium pr-2">Task</th><th className="text-left font-medium pr-2">Deadline</th><th className="text-left font-medium">Employee</th></tr></thead>
              <tbody>
                {overdue.map((t) => (
                  <tr key={t.id} className="border-t border-slate-100 dark:border-slate-800">
                    <td className={`py-2 pr-2 font-semibold whitespace-nowrap ${(t.days_late ?? 0) > 7 ? "text-red-600" : "text-amber-500"}`}>{t.days_late} day{t.days_late === 1 ? "" : "s"}</td>
                    <td className="pr-2"><Link href={`/project-management/tasks/${t.id}`} className="hover:underline">{t.title}</Link></td>
                    <td className="pr-2 whitespace-nowrap">{fmt(t.due_date)}</td>
                    <td>{t.assignees.join(", ") || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Row 3 */}
      <Card title="Project Summary" className="lg:col-span-3">
        <dl className="text-sm space-y-2">
          {[["Start Date", fmt(summary.start_date)], ["End Date", fmt(summary.end_date)], ["Project Leader", summary.leader || "—"], ["Department", summary.team || "—"], ["Overall Status", summary.status]].map(([k, v]) => (
            <div key={k} className="flex justify-between gap-3"><dt className="font-medium text-slate-900 dark:text-white">{k}</dt><dd className="text-right text-emerald-700 dark:text-emerald-400 font-medium">{v}</dd></div>
          ))}
        </dl>
      </Card>

      <Card title="Avg Handle Time (days per task)" className="lg:col-span-4">
        {handle_time.length === 0 ? <Empty text="No completed tasks with dates yet" /> : (
          <ul className="space-y-2">
            {handle_time.map((h) => (
              <li key={h.name} className="flex items-center gap-2 text-xs">
                <span className="w-24 truncate text-slate-600 dark:text-slate-300" title={h.name}>{h.name}</span>
                <span className="flex-1 h-3 rounded bg-slate-100 dark:bg-slate-800 overflow-hidden"><span className="block h-full rounded" style={{ width: `${(h.days / maxHandle) * 100}%`, background: INDIGO }} /></span>
                <span className="w-10 text-right font-medium">{h.days}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="Upcoming Deadlines" className="lg:col-span-5">
        {upcoming.length === 0 ? <Empty text="No upcoming deadlines" /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead><tr className="text-slate-500"><th className="text-left font-medium py-1.5 pr-2">Employee</th><th className="text-left font-medium pr-2">Task</th><th className="text-left font-medium pr-2">Deadline</th><th className="text-left font-medium">Workload</th></tr></thead>
              <tbody>
                {upcoming.map((t) => (
                  <tr key={t.id} className="border-t border-slate-100 dark:border-slate-800">
                    <td className="py-2 pr-2">{t.assignees.join(", ") || "—"}</td>
                    <td className="pr-2"><Link href={`/project-management/tasks/${t.id}`} className="hover:underline">{t.title}</Link></td>
                    <td className="pr-2 whitespace-nowrap">{fmt(t.due_date)}</td>
                    <td className="min-w-24"><span className="flex items-center gap-1.5"><span className="flex-1 h-1.5 rounded bg-slate-100 dark:bg-slate-800 overflow-hidden"><span className="block h-full rounded" style={{ width: `${Math.min(100, t.workload ?? 0)}%`, background: INDIGO }} /></span><span>{Math.round(t.workload ?? 0)}%</span></span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Project Log" className="lg:col-span-12">
        {log.length === 0 ? <Empty text="No activity yet" /> : (
          <ul className="grid sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-3">
            {log.map((l, i) => (
              <li key={i} className="flex gap-2.5 text-xs min-w-0">
                {l.type === "finished" ? <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" /> : <MessageSquare className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />}
                <div className="min-w-0">
                  <div className="text-slate-500">{l.type === "finished" ? "Task finished" : "New comment"}{l.at ? ` · ${formatDistanceToNowStrict(parseISO(l.at))} ago` : ""}</div>
                  <div className="text-slate-800 dark:text-slate-200">{l.who ? <strong className="font-medium">{l.who} </strong> : null}{l.type === "finished" ? "finished" : "commented on"} <Link href={`/project-management/tasks/${l.task_id}`} className="underline decoration-emerald-500 truncate">{l.task}</Link></div>
                  {l.text && <div className="text-slate-500 line-clamp-2">“{l.text}”</div>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
