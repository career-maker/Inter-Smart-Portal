"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { format, parseISO } from "date-fns";
import { BadgeCheck3D, ShieldAlert3D } from "@/components/ui/icons3d";

const API = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8002/api";

type Task = {
  id: number; title: string; project_name?: string; priority?: string; status?: string; start_date?: string | null; due_date?: string | null;
  actual_completion_date?: string | null; current_updates?: string | null; deviation?: string | null;
  is_overdue?: boolean; is_completed_overdue?: boolean; delay_days?: number;
};
type Member = { user_id: number; name: string; designation: string; total_tasks: number; completed_count: number; in_progress_count: number; overdue_count: number; tasks: Task[] };
type Report = {
  title: string; report_date: string; generated_by: string; generated_at: string; verified: boolean; reference: string; public_id: string;
  snapshot: { team_name?: string | null; summary: Record<string, number>; member_reports: Member[]; time_tracking?: Record<string, any> | null };
};

const fmt = (d?: string | null) => {
  if (!d) return "—";
  try { return format(parseISO(d.split("T")[0]), "dd MMM yyyy"); } catch { return d; }
};
const PTY: Record<string, string> = { Critical: "#dc2626", High: "#ea580c", Medium: "#d97706", Low: "#16a34a" };
const statusStyle = (t: Task) =>
  t.status === "Completed" ? { bg: "#e7f6ef", fg: "#047857" }
  : t.is_overdue ? { bg: "#fdecec", fg: "#b91c1c" }
  : t.status === "In Progress" ? { bg: "#e8f0fe", fg: "#1d4ed8" }
  : { bg: "#f1f3f7", fg: "#475569" };

export default function TrackerReportPage() {
  const { id } = useParams<{ id: string }>();
  const [rep, setRep] = useState<Report | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    fetch(`${API}/public/daily-reports/${encodeURIComponent(String(id))}`, { headers: { Accept: "application/json" } })
      .then(async (r) => { if (!r.ok) throw new Error(r.status === 404 ? "notfound" : "error"); return r.json(); })
      .then(setRep)
      .catch((e) => setErr(e.message === "notfound" ? "This report could not be found. Check that the QR code or link is complete." : "The report could not be loaded. Please try again."));
  }, [id]);

  const shell = "min-h-screen bg-[#f4f6f9] px-4 py-8 text-slate-800 [font-family:Inter,'Segoe_UI',system-ui,sans-serif]";

  if (err) return (
    <main className={shell}><div className="mx-auto max-w-xl rounded-xl border border-slate-200 bg-white p-8 text-center shadow-sm">
      <ShieldAlert3D className="mx-auto h-9 w-9 text-rose-600" aria-hidden="true" />
      <h1 className="mt-3 text-lg font-semibold">Report not found</h1><p className="mt-1 text-sm text-slate-600">{err}</p>
    </div></main>
  );
  if (!rep) return <main className={shell}><p className="text-center text-sm text-slate-500">Loading report…</p></main>;

  const s = rep.snapshot;
  const sum = s.summary || {};
  const generated = (() => { try { return format(parseISO(rep.generated_at), "dd MMM yyyy, hh:mm a"); } catch { return rep.generated_at; } })();
  const kpis = [["Total tasks", sum.total_tasks || 0, "#0b1220"], ["Completed", sum.completed || 0, "#047857"], ["In progress", sum.in_progress || 0, "#1d4ed8"], ["Pending", sum.pending || 0, "#6d28d9"], ["Overdue", sum.overdue || 0, "#b91c1c"]] as const;

  return (
    <main className={shell}>
      <article className="mx-auto max-w-5xl overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="h-1.5 bg-[#00806E]" />
        <div className="p-6 sm:p-10">
          <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#00806E]">Inter Smart Workplace</p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900 sm:text-3xl">{rep.title}</h1>
          <p className="mt-1 text-sm text-slate-600">{fmt(rep.report_date)}{s.team_name ? `  ·  ${s.team_name}` : ""}</p>

          <section aria-label="Authenticity" className={`mt-6 flex gap-3 rounded-lg border p-4 ${rep.verified ? "border-emerald-200 bg-emerald-50" : "border-rose-200 bg-rose-50"}`}>
            {rep.verified ? <BadgeCheck3D className="mt-0.5 h-6 w-6 shrink-0 text-emerald-700" aria-hidden="true" /> : <ShieldAlert3D className="mt-0.5 h-6 w-6 shrink-0 text-rose-700" aria-hidden="true" />}
            <div className="text-sm leading-relaxed text-slate-700">
              <p className="font-semibold text-slate-900">{rep.verified ? "Genuine report. Verified by Inter Smart Workplace." : "Verification failed. Do not rely on this report."}</p>
              <p className="mt-1">
                This tracker table was generated from the Inter Smart Workplace portal on <strong>{generated}</strong> by <strong>{rep.generated_by || "an authorised user"}</strong>, and the
                figures below are the exact record saved at that moment. Any image carrying this report&apos;s QR code that differs from this page has been altered.
              </p>
              <p className="mt-2 text-xs text-slate-500">Report ID <span className="font-mono">{rep.public_id}</span>  ·  Reference <span className="font-mono">{rep.reference}</span></p>
            </div>
          </section>

          <dl className="mt-6 grid grid-cols-2 overflow-hidden rounded-lg border border-slate-200 bg-slate-50 sm:grid-cols-5">
            {kpis.map(([l, v, c]) => (
              <div key={l} className="border-slate-200 px-4 py-3 sm:border-r last:border-r-0">
                <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">{l}</dt>
                <dd className="mt-1 text-2xl font-bold" style={{ color: c }}>{v}</dd>
              </div>
            ))}
          </dl>

          {s.member_reports.map((m) => {
            const tt = s.time_tracking?.[m.user_id];
            return (
              <section key={m.user_id} className="mt-9">
                <div className="flex flex-wrap items-end justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">{m.name}</h2>
                    <p className="text-xs text-slate-500">{m.designation}</p>
                  </div>
                  <p className="text-xs text-slate-600">{m.total_tasks} {m.total_tasks === 1 ? "task" : "tasks"}  ·  {m.completed_count} completed  ·  {m.in_progress_count} in progress  ·  {m.overdue_count} overdue</p>
                </div>
                {tt && <p className="mt-1 text-xs text-slate-600">Working time {tt.working_hours} (in {tt.check_in}, out {tt.check_out})</p>}
                <div className="mt-3 overflow-x-auto rounded-lg border border-slate-200">
                  <table data-no-cards className="w-full min-w-[760px] border-collapse text-left text-[13px]">
                    <thead>
                      <tr className="bg-slate-50 text-[10px] uppercase tracking-[0.1em] text-slate-500">
                        {["#", "Task / deliverable", "Priority", "Timeline", "Status"].map((h) => <th key={h} className="border-b border-slate-200 px-3 py-2.5 font-semibold">{h}</th>)}
                      </tr>
                    </thead>
                    <tbody>
                      {m.tasks.length === 0 && <tr><td colSpan={5} className="px-3 py-5 text-center text-slate-400">No tasks for this date</td></tr>}
                      {m.tasks.map((t, i) => {
                        const st = statusStyle(t);
                        const remark = t.is_completed_overdue ? `Completed late (+${t.delay_days}d)` : t.is_overdue ? `${t.delay_days}d past due` : t.deviation ? t.deviation : t.status === "Completed" ? "Delivered on time" : "";
                        return (
                          <tr key={t.id} className="border-b border-slate-100 align-top last:border-0">
                            <td className="px-3 py-3 text-slate-400">{i + 1}</td>
                            <td className="px-3 py-3">
                              <div className="text-[10px] font-semibold uppercase tracking-wide text-[#00806E]">{t.project_name}</div>
                              <div className="mt-0.5 font-semibold text-slate-900">{t.title}</div>
                              {t.current_updates && <p className="mt-1 max-w-md whitespace-pre-line text-xs leading-relaxed text-slate-600">{t.current_updates}</p>}
                            </td>
                            <td className="whitespace-nowrap px-3 py-3 font-medium">
                              <span className="mr-1.5 inline-block h-2 w-2 rounded-full" style={{ background: PTY[t.priority || ""] || "#94a3b8" }} />{t.priority || "—"}
                            </td>
                            <td className="whitespace-nowrap px-3 py-3 text-xs leading-5 text-slate-600">
                              <div>Start: <span className="text-slate-800">{fmt(t.start_date)}</span></div>
                              <div>Due: <span className="font-semibold text-slate-900">{fmt(t.due_date)}</span></div>
                              {t.actual_completion_date && <div>Done: <span className="font-semibold text-emerald-700">{fmt(t.actual_completion_date)}</span></div>}
                            </td>
                            <td className="px-3 py-3">
                              <span className="inline-block rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide" style={{ background: st.bg, color: st.fg }}>{t.is_overdue && t.status !== "Completed" ? "Overdue" : t.status}</span>
                              {remark && <div className="mt-1 text-xs" style={{ color: t.is_overdue || t.is_completed_overdue ? "#b91c1c" : t.status === "Completed" ? "#047857" : "#b45309" }}>{remark}</div>}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            );
          })}

          <footer className="mt-10 border-t border-slate-200 pt-4 text-xs leading-relaxed text-slate-500">
            <p>This page is a read-only copy produced by the Inter Smart Workplace portal (workplace.intersmart.in). It cannot be edited, and each exported report has its own unique ID.</p>
          </footer>
        </div>
      </article>
    </main>
  );
}
