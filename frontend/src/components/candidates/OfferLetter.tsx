"use client";

import { format, parseISO } from "date-fns";
import { useCustomization } from "@/context/CustomizationContext";

export type Offer = {
  position: string;
  department?: string | null;
  joining_date: string;
  annual_ctc: number | string;
  monthly_gross?: number | string | null;
  probation_months?: number | string | null;
  work_location?: string | null;
  reporting_to?: string | null;
  working_hours?: string | null;
  offer_valid_until?: string | null;
  additional_terms?: string | null;
  signatory_name: string;
  signatory_designation: string;
};

const day = (s?: string | null) => (s ? format(parseISO(s), "d MMMM yyyy") : "");
const inr = (v: number | string | null | undefined) =>
  v === null || v === undefined || v === "" ? "" : `₹${Number(v).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;

/** The offer letter as the candidate reads it. Plain document styling, no colour accents. */
export default function OfferLetter({ name, offer, sentAt }: { name: string; offer: Offer; sentAt?: string | null }) {
  const { settings } = useCustomization();
  const terms: [string, string][] = [
    ["Position", offer.position],
    ["Department", offer.department || ""],
    ["Date of joining", day(offer.joining_date)],
    ["Annual CTC", inr(offer.annual_ctc)],
    ["Monthly gross salary", inr(offer.monthly_gross)],
    ["Probation period", offer.probation_months ? `${offer.probation_months} months` : ""],
    ["Work location", offer.work_location || ""],
    ["Reporting to", offer.reporting_to || ""],
    ["Working hours", offer.working_hours || ""],
  ].filter(([, v]) => v) as [string, string][];

  return (
    <article className="mx-auto max-w-3xl rounded-xl border border-slate-200 bg-white p-6 sm:p-10 text-slate-800 leading-relaxed">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-6">
        {/* Same logo as the portal header and login page (Customization add-on). */}
        <img src={settings?.logo_url || "/logo.png"} alt="Intersmart" className="h-10 w-auto max-w-[220px] object-contain" draggable={false} />
        {sentAt && <p className="text-sm text-slate-600">Date: {day(sentAt.slice(0, 10))}</p>}
      </header>

      <h1 className="mt-6 text-xl font-semibold text-slate-900">Offer of employment</h1>
      <p className="mt-4">Dear {name},</p>
      <p className="mt-3">
        We are pleased to offer you the position of <strong>{offer.position}</strong> at Intersmart. We were impressed by your
        interviews and believe you will be a valuable member of our team. The main terms of this offer are below.
      </p>

      <dl className="mt-6 divide-y divide-slate-200 rounded-lg border border-slate-200">
        {terms.map(([k, v]) => (
          <div key={k} className="grid grid-cols-1 gap-1 px-4 py-3 sm:grid-cols-[200px_1fr]">
            <dt className="text-sm text-slate-500">{k}</dt>
            <dd className="text-sm font-medium text-slate-900">{v}</dd>
          </div>
        ))}
      </dl>

      {offer.additional_terms && (
        <section className="mt-6">
          <h2 className="text-sm font-semibold text-slate-900">Other terms</h2>
          <p className="mt-2 whitespace-pre-line text-sm">{offer.additional_terms}</p>
        </section>
      )}

      <p className="mt-6 text-sm">
        Your employment is subject to the company&apos;s policies and the verification of the documents you submit at joining.
        {offer.offer_valid_until ? ` This offer is valid until ${day(offer.offer_valid_until)}.` : ""} Please accept or decline this
        offer using the buttons below.
      </p>

      <footer className="mt-10">
        <p className="text-sm">Yours sincerely,</p>
        <p className="mt-6 font-semibold text-slate-900">{offer.signatory_name}</p>
        <p className="text-sm text-slate-600">{offer.signatory_designation}, Intersmart</p>
      </footer>
    </article>
  );
}
