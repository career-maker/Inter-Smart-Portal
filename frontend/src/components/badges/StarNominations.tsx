"use client";

import { useCallback, useEffect, useState } from "react";
import { format, parseISO } from "date-fns";
import api from "@/services/api";
import { UiverseSelect } from "@/components/ui/UiverseSelect";

type Named = { id: number; first_name: string; last_name: string };
type Nomination = {
  id: number;
  user_id: number;
  badge: string;
  period_start: string;
  period_end: string;
  metrics: { essl_minutes?: number; hubstaff_minutes?: number; average_activity?: number | null } | null;
  user: Named | null;
};
type Data = { data: Nomination[]; people: Named[]; catalogue: Record<string, { name: string; icon: string; period: "week" | "month" }> };

const full = (p: Named | null) => (p ? `${p.first_name} ${p.last_name ?? ""}`.trim() : "Employee");
const hours = (m = 0) => `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;

/** Star awards the system proposes. Nothing is given until the Super Admin approves; another person can be chosen first. */
export default function StarNominations({ canDecide, onDecided }: { canDecide: boolean; onDecided: () => void }) {
  const [d, setD] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    api.get("/badges/nominations").then((r) => { setD(r.data); setFailed(false); }).catch(() => setFailed(true));
  }, []);
  useEffect(load, [load]);

  return (
    <section aria-labelledby="nominations-title" className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
      <header className="border-b border-slate-200 px-5 py-4 dark:border-slate-800">
        <h2 id="nominations-title" className="text-base font-semibold text-slate-900 dark:text-white">Waiting for approval{d ? ` (${d.data.length})` : ""}</h2>
        <p className="text-xs text-slate-600 dark:text-slate-400">
          Employees who qualified are nominated every Monday, and on the 1st for monthly awards. {canDecide ? "Nothing is given until you approve." : "The Super Admin approves them."}
        </p>
      </header>
      {failed ? (
        <p role="alert" className="px-5 py-4 text-sm text-red-600">Could not load the nominations.</p>
      ) : !d ? (
        <p className="px-5 py-4 text-sm text-slate-600 dark:text-slate-400">Loading...</p>
      ) : d.data.length === 0 ? (
        <p className="px-5 py-4 text-sm text-slate-700 dark:text-slate-300">No nominations waiting.</p>
      ) : (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {d.data.map((n) => <Item key={n.id} n={n} d={d} canDecide={canDecide} onDone={() => { load(); onDecided(); }} />)}
        </ul>
      )}
    </section>
  );
}

function Item({ n, d, canDecide, onDone }: { n: Nomination; d: Data; canDecide: boolean; onDone: () => void }) {
  const [person, setPerson] = useState(String(n.user_id));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const c = d.catalogue[n.badge];
  const changed = person !== String(n.user_id);
  const when = c?.period === "month"
    ? format(parseISO(n.period_start), "MMMM yyyy")
    : `${format(parseISO(n.period_start), "d MMM")} to ${format(parseISO(n.period_end), "d MMM yyyy")}`;

  const send = async (action: "approve" | "reject") => {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/badges/nominations/${n.id}/${action}`, action === "approve" ? { user_id: Number(person), note: note.trim() || null } : {}, { timeout: 180000 });
      onDone();
    } catch (e: any) {
      setError(e?.response?.data?.message || "Could not save the decision.");
      setBusy(false);
    }
  };

  return (
    <li className="space-y-3 px-5 py-4 text-sm">
      <div>
        <p className="font-medium text-slate-900 dark:text-white"><span aria-hidden="true">{c?.icon}</span> {c?.name ?? n.badge}: {full(n.user)}</p>
        <p className="text-xs tabular-nums text-slate-600 dark:text-slate-400">
          {when} · ESSL {hours(n.metrics?.essl_minutes)} · Hubstaff {hours(n.metrics?.hubstaff_minutes)}{n.metrics?.average_activity != null ? ` · Activity ${n.metrics.average_activity}%` : ""}
        </p>
      </div>
      {canDecide && (
        <div className="flex flex-wrap items-end gap-3">
          <div role="group" aria-label={`Give ${c?.name} to`} className="w-full sm:w-60">
            <span className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">Give to</span>
            <UiverseSelect searchable className="w-full" triggerClassName="w-full" value={person} disabled={busy} onChange={(v: any) => setPerson(String(v))}
              options={(d.people.some((p) => p.id === n.user_id) || !n.user ? d.people : [n.user, ...d.people]).map((p) => ({ value: String(p.id), label: full(p) }))} />
          </div>
          {(changed || error) && (
            <label className="w-full text-xs font-medium text-slate-600 dark:text-slate-400 sm:w-72">
              Reason (needed if they do not meet the criteria)
              <input value={note} maxLength={500} disabled={busy} onChange={(e) => setNote(e.target.value)}
                className="mt-1 h-9 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white" />
            </label>
          )}
          <button type="button" disabled={busy} onClick={() => send("approve")}
            className="h-9 rounded-md bg-[var(--portal-primary-color)] px-4 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Saving..." : "Approve"}</button>
          <button type="button" disabled={busy} onClick={() => send("reject")}
            className="h-9 rounded-md border border-slate-300 px-4 text-sm font-medium text-slate-700 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300">Reject</button>
        </div>
      )}
      {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
    </li>
  );
}
