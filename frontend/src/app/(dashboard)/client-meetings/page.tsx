"use client";

import { useCallback, useEffect, useState } from "react";
import { format, parseISO, subDays } from "date-fns";
import { Loader2, Plus } from "lucide-react";
import api from "@/services/api";
import { useAuthStore } from "@/store/auth";
import { PageHeader } from "@/components/ui/page-header";
import { DateInput } from "@/components/ui/date-input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type Status = "Pending" | "Approved" | "Rejected" | "Cancelled";
interface Meeting {
  id: number;
  user_id: number;
  date: string;
  start_time: string;
  end_time: string | null;
  client_name: string;
  purpose: string;
  status: Status;
  remarks: string | null;
  user?: { first_name: string; last_name: string; employee_code: string | null };
  decider?: { first_name: string; last_name: string } | null;
}
type Action = "Approved" | "Rejected" | "Cancelled";

const LATE_DAYS = 7;
const STATUSES = ["", "Pending", "Approved", "Rejected", "Cancelled"] as const;
const PILL: Record<Status, string> = {
  Pending: "bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300",
  Approved: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300",
  Rejected: "bg-rose-100 text-rose-800 dark:bg-rose-950/40 dark:text-rose-300",
  Cancelled: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
};
const ACTIONS: Record<Action, { title: string; hint: string; button: string }> = {
  Approved: { title: "Approve client meeting", hint: "The time counts as working time. An automatic LOP of that day is removed if the meeting covers it.", button: "Approve" },
  Rejected: { title: "Reject client meeting", hint: "The normal attendance rules keep applying to that day.", button: "Reject" },
  Cancelled: { title: "Cancel client meeting", hint: "The normal attendance rules apply to that day again.", button: "Cancel the meeting" },
};
const FIELD = "mt-1 w-full rounded-lg border border-slate-300 bg-white p-2 text-sm font-normal text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white";
const PRIMARY = "inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--portal-primary-color)] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50 cursor-pointer";
const SMALL = "rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer";

const clock = (t: string) => format(new Date(`2000-01-01T${t}`), "h:mm a");
const when = (m: Meeting) => `${clock(m.start_time)} to ${m.end_time ? clock(m.end_time) : "end of day (not returning)"}`;
const day = (d: string) => format(parseISO(d.slice(0, 10)), "dd MMM yyyy");
const failure = (e: unknown, fallback: string) =>
  (e as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback;
const empty = () => ({ date: format(new Date(), "yyyy-MM-dd"), start_time: "", end_time: "", client_name: "", purpose: "" });

export default function ClientMeetingsPage() {
  const { user } = useAuthStore();
  const isAdmin = user?.role === "Super Admin";
  const [rows, setRows] = useState<Meeting[]>([]);
  const [pending, setPending] = useState(0);
  const [leadsTeams, setLeadsTeams] = useState(false);
  const [scope, setScope] = useState<"mine" | "team">("mine");
  const [status, setStatus] = useState<string>("");
  const [page, setPage] = useState(1);
  const [lastPage, setLastPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState(empty);
  const [returning, setReturning] = useState(true);
  const [acting, setActing] = useState<{ meeting: Meeting; action: Action } | null>(null);
  const [remarks, setRemarks] = useState("");
  const [saving, setSaving] = useState(false);
  const [dialogError, setDialogError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const { data } = await api.get("/client-meetings", { params: { page, scope, status: status || undefined } });
      setRows(data.data.data);
      setLastPage(data.data.last_page);
      setPending(data.pending);
      setLeadsTeams(data.leads_teams);
    } catch (e) {
      setError(failure(e, "Could not load the client meetings."));
    } finally {
      setLoading(false);
    }
  }, [page, scope, status]);

  useEffect(() => { load(); }, [load]);

  const save = async (request: () => Promise<{ data: { message: string } }>, close: () => void) => {
    setSaving(true);
    setDialogError("");
    try {
      setNotice((await request()).data.message);
      close();
      load();
    } catch (e) {
      setDialogError(failure(e, "Could not save. Try again."));
    } finally {
      setSaving(false);
    }
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    save(() => api.post("/client-meetings", { ...form, end_time: returning ? form.end_time : null }), () => setFormOpen(false));
  };
  const act = (e: React.FormEvent) => {
    e.preventDefault();
    if (!acting) return;
    const { meeting, action } = acting;
    const body = { remarks: remarks.trim() || null };
    save(
      () => action === "Cancelled" ? api.post(`/client-meetings/${meeting.id}/cancel`, body) : api.post(`/client-meetings/${meeting.id}/status`, { ...body, status: action }),
      () => setActing(null)
    );
  };
  const open = (meeting: Meeting, action: Action) => { setRemarks(""); setDialogError(""); setActing({ meeting, action }); };

  const tab = (on: boolean) => `rounded-lg px-3 py-1.5 text-sm font-semibold cursor-pointer ${on ? "bg-[var(--portal-primary-color)] text-white" : "text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"}`;
  const showNames = isAdmin || scope === "team";

  return (
    <div>
      <PageHeader
        title="Client Meetings"
        description={isAdmin ? "Approve time spent at clients so it counts as working time." : "Ask for time at a client to count as working time. A Super Admin approves it."}
        actions={!isAdmin && (
          <button type="button" className={PRIMARY} onClick={() => { setForm(empty()); setReturning(true); setDialogError(""); setFormOpen(true); }}>
            <Plus className="h-4 w-4" aria-hidden /> New request
          </button>
        )}
      />

      {notice && <p role="status" className="mb-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">{notice}</p>}
      {error && <p role="alert" className="mb-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-800 dark:bg-rose-950/40 dark:text-rose-300">{error}</p>}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        {leadsTeams && (["mine", "team"] as const).map((s) => (
          <button key={s} type="button" aria-pressed={scope === s} className={tab(scope === s)} onClick={() => { setScope(s); setPage(1); }}>
            {s === "mine" ? "My requests" : "My team"}
          </button>
        ))}
        {leadsTeams && <span className="mx-1 h-5 w-px bg-slate-300 dark:bg-slate-700" aria-hidden />}
        {STATUSES.map((s) => (
          <button key={s} type="button" aria-pressed={status === s} className={tab(status === s)} onClick={() => { setStatus(s); setPage(1); }}>
            {s || "All"}{s === "Pending" && pending > 0 ? ` (${pending})` : ""}
          </button>
        ))}
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        {loading ? (
          <p className="flex items-center justify-center gap-2 p-10 text-sm text-slate-600 dark:text-slate-400"><Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Loading</p>
        ) : rows.length === 0 ? (
          <p className="p-10 text-center text-sm text-slate-600 dark:text-slate-400">No client meetings here.</p>
        ) : (
          <ul className="divide-y divide-slate-200 dark:divide-slate-800">
            {rows.map((m) => (
              <li key={m.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 space-y-1 text-sm text-slate-700 dark:text-slate-300">
                  <p className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-slate-900 dark:text-white">{showNames ? `${m.user?.first_name ?? ""} ${m.user?.last_name ?? ""}`.trim() : m.client_name}</span>
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${PILL[m.status]}`}>{m.status}</span>
                  </p>
                  <p>{day(m.date)}, {when(m)}</p>
                  {showNames && <p>Client: {m.client_name}</p>}
                  <p className="whitespace-pre-wrap break-words text-slate-600 dark:text-slate-400">{m.purpose}</p>
                  {m.status !== "Pending" && m.decider && (
                    <p className="break-words text-xs text-slate-600 dark:text-slate-400">
                      {m.status} by {m.decider.first_name} {m.decider.last_name}{m.remarks ? `: ${m.remarks}` : ""}
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  {isAdmin && m.status === "Pending" && <>
                    <button type="button" className={SMALL} onClick={() => open(m, "Approved")}>Approve</button>
                    <button type="button" className={SMALL} onClick={() => open(m, "Rejected")}>Reject</button>
                  </>}
                  {((isAdmin && m.status === "Approved") || (m.user_id === user?.id && m.status === "Pending")) && (
                    <button type="button" className={SMALL} onClick={() => open(m, "Cancelled")}>Cancel</button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {lastPage > 1 && (
        <div className="mt-4 flex items-center justify-end gap-3 text-sm text-slate-700 dark:text-slate-300">
          <button type="button" className={`${SMALL} disabled:opacity-50`} disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
          Page {page} of {lastPage}
          <button type="button" className={`${SMALL} disabled:opacity-50`} disabled={page >= lastPage} onClick={() => setPage(page + 1)}>Next</button>
        </div>
      )}

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="overflow-y-auto">
          <DialogHeader>
            <DialogTitle>New client meeting</DialogTitle>
            <DialogDescription>In advance, on the day, or up to {LATE_DAYS} days later.</DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-4">
            <label className="block text-sm font-semibold">
              Date
              <DateInput required value={form.date} min={format(subDays(new Date(), LATE_DAYS), "yyyy-MM-dd")} onChange={(date) => setForm({ ...form, date })} className="mt-1" />
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block text-sm font-semibold">
                Out time
                <input type="time" required value={form.start_time} onChange={(e) => setForm({ ...form, start_time: e.target.value })} className={FIELD} />
              </label>
              {returning && (
                <label className="block text-sm font-semibold">
                  Expected return time
                  <input type="time" required value={form.end_time} onChange={(e) => setForm({ ...form, end_time: e.target.value })} className={FIELD} />
                </label>
              )}
            </div>
            <label className="flex cursor-pointer items-start gap-2 text-sm">
              <input type="checkbox" checked={!returning} onChange={(e) => setReturning(!e.target.checked)} className="mt-0.5" />
              Not returning to the office (counted until 6:30 PM)
            </label>
            <label className="block text-sm font-semibold">
              Client name
              <input required maxLength={255} value={form.client_name} onChange={(e) => setForm({ ...form, client_name: e.target.value })} className={FIELD} />
            </label>
            <label className="block text-sm font-semibold">
              Purpose
              <textarea required maxLength={1000} rows={3} value={form.purpose} onChange={(e) => setForm({ ...form, purpose: e.target.value })} className={FIELD} />
            </label>
            {dialogError && <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">{dialogError}</p>}
            <button type="submit" disabled={saving} className={`${PRIMARY} w-full`}>{saving ? "Sending…" : "Send request"}</button>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!acting} onOpenChange={(o) => { if (!o) setActing(null); }}>
        <DialogContent className="overflow-y-auto">
          {acting && <>
            <DialogHeader>
              <DialogTitle>{ACTIONS[acting.action].title}</DialogTitle>
              <DialogDescription>{acting.meeting.client_name}, {day(acting.meeting.date)}, {when(acting.meeting)}</DialogDescription>
            </DialogHeader>
            <form onSubmit={act} className="space-y-4">
              {isAdmin && <p className="text-sm text-slate-600 dark:text-slate-400">{ACTIONS[acting.action].hint}</p>}
              <label className="block text-sm font-semibold">
                Remark{acting.action === "Rejected" ? "" : " (optional)"}
                <textarea required={acting.action === "Rejected"} maxLength={500} rows={3} value={remarks} onChange={(e) => setRemarks(e.target.value)} className={FIELD} />
              </label>
              {dialogError && <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">{dialogError}</p>}
              <button type="submit" disabled={saving} className={`${PRIMARY} w-full`}>{saving ? "Saving…" : ACTIONS[acting.action].button}</button>
            </form>
          </>}
        </DialogContent>
      </Dialog>
    </div>
  );
}
