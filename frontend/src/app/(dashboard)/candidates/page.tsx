"use client";

import { Suspense, useCallback, useEffect, useState, type ChangeEvent } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { format, parseISO } from "date-fns";
import api from "@/services/api";
import { SelectCompat } from "@/components/ui/SelectCompat";
import { Alert, Dot, Label, Page, Panel, Primary, Quiet, Spinner, area, errMsg, field } from "@/components/clean";
import OfferLetter, { type Offer } from "@/components/candidates/OfferLetter";

type Candidate = {
  id: number;
  name: string;
  email: string;
  applied_role: string;
  stage: string;
  profile: Record<string, any>;
  offer: Offer | null;
  offer_sent_at: string | null;
  responded_at: string | null;
  decline_reason: string | null;
  created_at: string;
};

const FILTERS = ["All", "Shortlisted", "Selected", "Offer Sent", "Offer Accepted", "Offer Declined", "Rejected"];
const tone = (s: string) =>
  s === "Offer Accepted" ? "ok" : s === "Rejected" || s === "Offer Declined" ? "bad" : s === "Shortlisted" ? "neutral" : "warn";
const when = (s: string | null) => (s ? format(parseISO(s), "d MMM yyyy, h:mm a") : "");

export default function CandidatesPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <CandidatesList />
    </Suspense>
  );
}

function CandidatesList() {
  const params = useSearchParams();
  const [rows, setRows] = useState<Candidate[] | null>(null);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [filter, setFilter] = useState("All");
  const [openId, setOpenId] = useState<number | null>(Number(params.get("id")) || null);

  const load = useCallback(() => {
    api.get("/candidates").then((r) => setRows(r.data.data)).catch((e) => setError(errMsg(e)));
  }, []);
  useEffect(load, [load]);

  const act = async (fn: () => Promise<any>) => {
    setError("");
    setMsg("");
    try {
      const r = await fn();
      setMsg(r?.data?.message || "Saved.");
      load();
    } catch (e) {
      setError(errMsg(e));
    }
  };

  if (!rows) return error ? <Page title="Candidates"><Alert>{error}</Alert></Page> : <Spinner />;
  const shown = filter === "All" ? rows : rows.filter((r) => r.stage === filter);

  return (
    <Page title="Candidates" hint="Shortlisted and selected interviewees. They sign in with the email and password you set and see only their application status and offer letter.">
      <div className="flex flex-wrap items-center gap-4">
        <Link href="/candidates/create" className="inline-flex h-11 items-center rounded-xl bg-[var(--portal-primary-color)] px-4 text-sm font-medium text-white">Add candidate</Link>
        <div className="w-56">
          <SelectCompat className={field} value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Filter by status">
            {FILTERS.map((f) => <option key={f} value={f}>{f === "All" ? "All statuses" : f}</option>)}
          </SelectCompat>
        </div>
      </div>
      {error && <Alert>{error}</Alert>}
      {msg && <p role="status" className="text-sm text-slate-700 dark:text-slate-200">{msg}</p>}

      <Panel className="p-0">
        {shown.length === 0 && <p className="p-4 text-sm text-slate-500">No candidates.</p>}
        {shown.map((c) => (
          <div key={c.id} className="border-b border-slate-200 dark:border-white/10 last:border-0">
            <button
              type="button"
              onClick={() => setOpenId(openId === c.id ? null : c.id)}
              aria-expanded={openId === c.id}
              className="flex w-full flex-wrap items-center gap-x-6 gap-y-1 px-4 py-3 text-left text-sm hover:bg-slate-50 dark:hover:bg-white/5"
            >
              <span className="min-w-40 flex-1 font-medium text-slate-900 dark:text-white">{c.name}</span>
              <span className="min-w-40 flex-1 text-slate-600 dark:text-slate-300">{c.applied_role}</span>
              <span className="min-w-48 flex-1 truncate text-slate-600 dark:text-slate-300">{c.email}</span>
              <Dot tone={tone(c.stage) as any}>{c.stage}</Dot>
            </button>
            {openId === c.id && <CandidateDetail c={c} act={act} />}
          </div>
        ))}
      </Panel>
    </Page>
  );
}

function CandidateDetail({ c, act }: { c: Candidate; act: (fn: () => Promise<any>) => Promise<void> }) {
  const canOffer = ["Selected", "Offer Sent", "Offer Declined"].includes(c.stage);
  const locked = c.stage === "Offer Accepted";

  return (
    <div className="space-y-6 bg-slate-50 px-4 py-6 dark:bg-white/5">
      <div className="flex flex-wrap items-end gap-4">
        <div className="w-56">
          <Label>Status</Label>
          <SelectCompat
            className={field}
            value={["Shortlisted", "Rejected", "Selected"].includes(c.stage) ? c.stage : ""}
            disabled={locked}
            onChange={(e) => e.target.value && act(() => api.post(`/candidates/${c.id}/stage`, { stage: e.target.value }))}
            aria-label="Change status"
          >
            <option value="">{c.stage}</option>
            <option value="Shortlisted">Shortlisted</option>
            <option value="Selected">Selected</option>
            <option value="Rejected">Rejected</option>
          </SelectCompat>
        </div>
        <Link href={`/candidates/${c.id}`} className="h-11 inline-flex items-center px-2 text-sm text-slate-600 underline-offset-4 hover:underline dark:text-slate-300">Edit details</Link>
        {!locked && (
          <Quiet onClick={() => (window.confirm(`Delete candidate ${c.name}?`) ? act(() => api.delete(`/candidates/${c.id}`)) : Promise.resolve())}>Delete</Quiet>
        )}
      </div>

      {c.stage === "Offer Sent" && <p className="text-sm">Offer letter sent on {when(c.offer_sent_at)}. Waiting for the candidate&apos;s answer.</p>}
      {c.stage === "Offer Declined" && (
        <Alert>Declined on {when(c.responded_at)}. Reason: {c.decline_reason}</Alert>
      )}
      {c.stage === "Offer Accepted" && (
        <Panel className="flex flex-wrap items-center justify-between gap-4">
          <p className="text-sm">Accepted on {when(c.responded_at)}. Joining date {c.offer?.joining_date}. Mark Start working on the day they join: they move to the employee list and get the normal dashboard.</p>
          <Primary onClick={() => (window.confirm(`Make ${c.name} an employee now?`) ? act(() => api.post(`/candidates/${c.id}/start-working`)) : Promise.resolve())}>Start working</Primary>
        </Panel>
      )}

      {canOffer && <OfferForm c={c} act={act} />}
      {c.offer && !canOffer && (
        <details>
          <summary className="cursor-pointer text-sm text-slate-600 dark:text-slate-300">View offer letter</summary>
          <div className="mt-4"><OfferLetter name={c.name} offer={c.offer} sentAt={c.offer_sent_at} /></div>
        </details>
      )}
    </div>
  );
}

const EMPTY: Offer = {
  position: "", department: "", joining_date: "", annual_ctc: "", monthly_gross: "", probation_months: 6,
  work_location: "", reporting_to: "", working_hours: "", offer_valid_until: "", additional_terms: "",
  signatory_name: "", signatory_designation: "",
};

function OfferForm({ c, act }: { c: Candidate; act: (fn: () => Promise<any>) => Promise<void> }) {
  const [o, setO] = useState<Offer>(c.offer || { ...EMPTY, position: c.applied_role, joining_date: c.profile?.joining_date || "" });
  const [preview, setPreview] = useState(false);
  const set = (k: keyof Offer) => (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setO({ ...o, [k]: e.target.value });
  const input = (k: keyof Offer, label: string, type = "text", required = false) => (
    <div>
      <Label>{label}{required ? " *" : ""}</Label>
      <input type={type} className={field} value={(o[k] as any) ?? ""} onChange={set(k)} required={required} aria-label={label} />
    </div>
  );

  return (
    <Panel className="space-y-4">
      <div>
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Offer letter</h3>
        <p className="text-xs text-slate-500">Save the details, check the preview, then send. The candidate sees it on screen when they sign in.</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {input("position", "Position", "text", true)}
        {input("department", "Department")}
        {input("joining_date", "Date of joining", "date", true)}
        {input("annual_ctc", "Annual CTC, ₹", "number", true)}
        {input("monthly_gross", "Monthly gross, ₹", "number")}
        {input("probation_months", "Probation, months", "number")}
        {input("work_location", "Work location")}
        {input("reporting_to", "Reporting to")}
        {input("working_hours", "Working hours")}
        {input("offer_valid_until", "Offer valid until", "date")}
        {input("signatory_name", "Signed by, name", "text", true)}
        {input("signatory_designation", "Signed by, designation", "text", true)}
      </div>
      <div>
        <Label>Other terms</Label>
        <textarea className={area} value={o.additional_terms ?? ""} onChange={set("additional_terms")} aria-label="Other terms" />
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <Primary onClick={() => act(() => api.post(`/candidates/${c.id}/offer`, o))}>Save offer letter</Primary>
        <button
          type="button"
          // Saves what is on screen, then sends it, so the candidate always gets the latest version.
          onClick={() =>
            window.confirm(`Send the offer letter to ${c.name}?`)
              ? act(async () => {
                  await api.post(`/candidates/${c.id}/offer`, o);
                  return api.post(`/candidates/${c.id}/send-offer`);
                })
              : undefined
          }
          className="h-11 rounded-xl border border-[var(--portal-primary-color)] px-4 text-sm font-medium text-[var(--portal-primary-color)] disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {c.stage === "Offer Sent" ? "Send offer letter again" : "Send offer letter"}
        </button>
        <Quiet onClick={() => setPreview((v) => !v)}>{preview ? "Hide preview" : "Preview"}</Quiet>
      </div>
      {preview && <OfferLetter name={c.name} offer={o} />}
    </Panel>
  );
}
