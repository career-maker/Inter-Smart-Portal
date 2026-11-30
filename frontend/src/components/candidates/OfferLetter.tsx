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

/** The offer letter as the candidate reads it: a letterhead sheet, brand colour only on the top rule. */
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
    <article className="mx-auto w-full max-w-3xl overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-800 shadow-sm">
      <div className="h-1.5 bg-[var(--portal-primary-color,#1F5C4E)]" aria-hidden="true" />
      <div className="px-6 py-8 sm:px-12 sm:py-12">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-6">
          {/* Same logo as the portal header (Customization add-on), drawn solid dark like the header does. */}
          <img src={settings?.logo_url || "/logo.png"} alt="Intersmart" className="h-9 w-auto max-w-[200px] object-contain brightness-0" draggable={false} />
          <div className="text-right text-sm text-slate-500">
            <p className="font-medium text-slate-700">Offer letter</p>
            {sentAt && <p>{day(sentAt.slice(0, 10))}</p>}
          </div>
        </header>

        <div className="mt-8 space-y-4 text-[15px] leading-7">
          <p className="text-slate-500">Private and confidential</p>
          <p>Dear {name},</p>
          <p>
            We are pleased to offer you the position of <strong className="font-semibold text-slate-900">{offer.position}</strong> at
            Intersmart. We enjoyed getting to know you during the interviews and believe you will be a valuable member of our
            team. The main terms of this offer are set out below.
          </p>
        </div>

        <dl className="mt-8 overflow-hidden rounded-xl border border-slate-200">
          {terms.map(([k, v], i) => (
            <div key={k} className={`grid grid-cols-1 gap-1 px-5 py-3.5 sm:grid-cols-[200px_1fr] ${i % 2 ? "bg-white" : "bg-slate-50"}`}>
              <dt className="text-sm text-slate-500">{k}</dt>
              <dd className="text-sm font-semibold text-slate-900">{v}</dd>
            </div>
          ))}
        </dl>

        {offer.additional_terms && (
          <section className="mt-8">
            <h2 className="text-sm font-semibold text-slate-900">Other terms</h2>
            <p className="mt-2 whitespace-pre-line text-[15px] leading-7">{offer.additional_terms}</p>
          </section>
        )}

        <p className="mt-8 text-[15px] leading-7">
          Your employment is subject to the company&apos;s policies and to verification of the documents you submit when you join.
          {offer.offer_valid_until ? ` This offer is valid until ${day(offer.offer_valid_until)}.` : ""} We look forward to
          welcoming you to Intersmart.
        </p>

        <footer className="mt-12">
          <p className="text-[15px]">Yours sincerely,</p>
          <div className="mt-8 w-56 border-t border-slate-300 pt-3">
            <p className="font-semibold text-slate-900">{offer.signatory_name}</p>
            <p className="text-sm text-slate-500">{offer.signatory_designation}, Intersmart</p>
          </div>
        </footer>
      </div>
    </article>
  );
}
