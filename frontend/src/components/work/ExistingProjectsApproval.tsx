"use client";

import { useCallback, useEffect, useState } from "react";
import api from "@/services/api";
import { Page, Panel, Row, Dot, Primary, Quiet, Alert, Spinner, errMsg } from "@/components/clean";

type Item = { id: number; name: string; status: string; team?: string | null; total_tasks: number; open_tasks: number; sales_by?: string | null; sales_at?: string | null };
type Sent = { id: number; name: string; stage: string };

/** Projects added to the tracker before the Sales -> Accounts -> Project Office flow. Sales approves first, then Accounts; then they reach the Project Office. */
export function ExistingProjectsApproval({ role }: { role: "sales" | "accounts" }) {
  const [waiting, setWaiting] = useState<Item[] | null>(null);
  const [sent, setSent] = useState<Sent[]>([]);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState("");

  const load = useCallback(() => {
    api.get(`/${role}/existing-projects`)
      .then((r) => { setWaiting(r.data.waiting); setSent(r.data.sent ?? []); setPicked(new Set()); })
      .catch((e) => { setWaiting([]); setErr(errMsg(e)); });
  }, [role]);
  useEffect(() => { load(); }, [load]);
  if (!waiting) return <Spinner />;

  const shown = waiting.filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase()));
  const allShown = shown.length > 0 && shown.every((p) => picked.has(p.id));
  const toggle = (id: number) => setPicked((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const toggleAll = () => setPicked((s) => { const n = new Set(s); shown.forEach((p) => (allShown ? n.delete(p.id) : n.add(p.id))); return n; });

  const approve = async () => {
    setBusy(true); setErr(null); setMsg(null);
    try {
      const r = await api.post(`/${role}/existing-projects/approve`, { project_ids: [...picked] });
      setMsg(`${r.data.approved} project(s) approved${r.data.skipped ? `, ${r.data.skipped} skipped (already handled)` : ""}.`);
      load();
    } catch (e: any) { setErr(errMsg(e)); } finally { setBusy(false); }
  };

  const isSales = role === "sales";
  return (
    <Page
      title="Existing projects"
      hint={isSales
        ? "Projects already running in the tracker. Approve the ones that are still running; Accounts approves next, then they reach the Project Office. No Sales sheet needed. Tasks keep working meanwhile."
        : "Projects Sales has approved. Approve them so they reach the Project Office. Tasks keep working meanwhile."}
    >
      {msg && <Panel><span className="text-sm text-emerald-700">{msg}</span></Panel>}
      {err && <Alert>{err}</Alert>}

      <Panel className="p-0">
        <Row className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={allShown} onChange={toggleAll} aria-label="Select all shown projects" />
            Select all{q ? " shown" : ""}
          </label>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search project" aria-label="Search project" className="h-9 rounded-lg border border-slate-300 dark:border-white/15 bg-transparent px-3 text-sm" />
          <span className="text-sm text-slate-500">{waiting.length} waiting · {picked.size} selected</span>
          <span className="ml-auto flex gap-2">
            <Quiet onClick={() => setPicked(new Set())} disabled={picked.size === 0 || busy}>Clear</Quiet>
            <Primary onClick={approve} disabled={picked.size === 0 || busy}>{busy ? "Approving…" : `Approve ${picked.size || ""}`.trim()}</Primary>
          </span>
        </Row>
        {shown.length === 0 && <Row className="text-slate-500">{waiting.length === 0 ? "Nothing waiting for you." : "No project matches the search."}</Row>}
        {shown.map((p) => (
          <Row key={p.id} className="flex items-center gap-3">
            <input type="checkbox" checked={picked.has(p.id)} onChange={() => toggle(p.id)} aria-label={`Select ${p.name}`} />
            <div className="min-w-0 flex-1">
              <div className="font-medium text-slate-900 dark:text-white truncate">{p.name}</div>
              <div className="text-xs text-slate-500">{p.team ? `${p.team} · ` : ""}{p.open_tasks} open of {p.total_tasks} tasks{p.sales_by ? ` · approved by ${p.sales_by}` : ""}</div>
            </div>
            <Dot tone="neutral">{p.status}</Dot>
          </Row>
        ))}
      </Panel>

      {isSales && sent.length > 0 && (
        <Panel className="p-0">
          <Row className="font-medium">Already sent on</Row>
          {sent.map((s) => (
            <Row key={s.id} className="flex items-center gap-3">
              <span className="flex-1 truncate">{s.name}</span>
              <Dot tone={s.stage === "Approved" ? "ok" : "warn"}>{s.stage}</Dot>
            </Row>
          ))}
        </Panel>
      )}
    </Page>
  );
}
