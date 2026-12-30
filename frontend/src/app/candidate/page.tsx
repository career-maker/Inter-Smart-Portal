"use client";

import { useEffect, useState, type ElementType } from "react";
import { useRouter } from "next/navigation";
import { Check, LogOut, XCircle } from "lucide-react";
import { BadgeCheck3D, Clock3D, FileText3D } from "@/components/ui/icons3d";
import api, { revokeLogin } from "@/services/api";
import { useAuthStore } from "@/store/auth";
import { useCustomization } from "@/context/CustomizationContext";
import { CommonSpinner } from "@/components/ui/PageLoader";
import OfferLetter from "@/components/candidates/OfferLetter";

const STEPS = ["Application received", "Selected", "Offer letter", "Offer accepted"];
/** Which step is current for each stage the portal API returns. */
const STEP_OF: Record<string, number> = { "Under Process": 0, Selected: 1, "Offer Sent": 2, "Offer Declined": 2, "Offer Accepted": 3 };

const STATUS: Record<string, { icon: ElementType; tone: string; title: string; body: string }> = {
  "Under Process": {
    icon: Clock3D, tone: "bg-amber-50 text-amber-700",
    title: "Your application is under process",
    body: "Thank you for your interest in Intersmart. Our team is reviewing your application and will update you on this page.",
  },
  Selected: {
    icon: BadgeCheck3D, tone: "bg-emerald-50 text-emerald-700",
    title: "Congratulations, you are selected for the job",
    body: "Your offer letter is being prepared. It will appear on this page as soon as it is sent.",
  },
  "Offer Sent": {
    icon: FileText3D, tone: "bg-sky-50 text-sky-700",
    title: "Your offer letter is ready",
    body: "Please read the offer letter below, then accept or decline it at the end of the page.",
  },
  "Offer Accepted": {
    icon: BadgeCheck3D, tone: "bg-emerald-50 text-emerald-700",
    title: "You have accepted the offer",
    body: "Welcome to Intersmart. Our HR team will contact you about your first day. Your employee account opens on your joining day with the same email and password.",
  },
  "Offer Declined": {
    icon: XCircle, tone: "bg-slate-100 text-slate-600",
    title: "You have declined the offer",
    body: "Thank you for letting us know. We wish you all the best.",
  },
};

/** The only page a candidate sees: application status, then the offer letter to accept or decline. */
export default function CandidatePortalPage() {
  const router = useRouter();
  const logout = useAuthStore((s) => s.logout);
  const { settings } = useCustomization();
  const [d, setD] = useState<any>(null);
  const [error, setError] = useState("");
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const load = () =>
    api.get("/candidate-portal")
      .then((r) => setD(r.data))
      .catch((e) => {
        // An employee token (or a candidate who has joined) belongs on the dashboard.
        if (e.response?.status === 403) router.replace("/dashboard");
        else setError(e.response?.data?.message || "Could not load your application. Please refresh.");
      });

  useEffect(() => {
    if (!localStorage.getItem("token")) {
      router.replace("/login");
      return;
    }
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The offer letter is for reading on screen only: block printing, copying and saving shortcuts.
  useEffect(() => {
    const block = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && ["p", "s", "c"].includes(e.key.toLowerCase())) e.preventDefault();
    };
    window.addEventListener("keydown", block);
    return () => window.removeEventListener("keydown", block);
  }, []);

  const signOut = () => {
    revokeLogin();
    logout();
    router.replace("/login");
  };

  const respond = async (decision: "accept" | "decline") => {
    setBusy(true);
    setError("");
    try {
      await api.post("/candidate-portal/respond", { decision, reason: decision === "decline" ? reason : undefined });
      setDeclining(false);
      await load();
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (e: any) {
      setError(e.response?.data?.message || "Could not send your answer. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const status = d ? STATUS[d.stage] : null;
  const step = d ? STEP_OF[d.stage] ?? 0 : 0;

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900">
      <style>{`@media print { body { display: none !important; } }`}</style>

      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-4 sm:px-8">
          <img src={settings?.logo_url || "/logo.png"} alt="Intersmart" className="h-8 w-auto max-w-[170px] object-contain brightness-0" />
          <div className="flex items-center gap-4">
            {d && <span className="hidden text-sm text-slate-600 sm:inline">{d.name}</span>}
            <button type="button" onClick={signOut} className="inline-flex min-h-11 items-center gap-2 rounded-lg px-3 text-sm text-slate-600 hover:bg-slate-100 hover:text-slate-900">
              <LogOut className="h-4 w-4" aria-hidden="true" /> Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-8 sm:py-12">
        {!d && !error && <div className="flex min-h-[50vh] items-center justify-center"><CommonSpinner /></div>}
        {error && <p role="alert" className="mb-6 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>}

        {d && status && (
          <div className="space-y-8">
            <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-10">
              <p className="text-sm font-medium text-[var(--portal-primary-color,#1F5C4E)]">Candidate portal</p>
              <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">Hello {d.first_name}</h1>
              <p className="mt-1 text-slate-600">Application for <span className="font-medium text-slate-900">{d.applied_role}</span></p>

              {/* Progress */}
              <ol className="mt-8 grid grid-cols-2 gap-4 sm:grid-cols-4" aria-label="Application progress">
                {STEPS.map((label, i) => {
                  const done = i < step || (i === step && d.stage === "Offer Accepted");
                  const current = i === step && !done;
                  return (
                    <li key={label} className="flex items-center gap-3" aria-current={current ? "step" : undefined}>
                      <span
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${
                          done ? "bg-[var(--portal-primary-color,#1F5C4E)] text-white"
                            : current ? "border-2 border-[var(--portal-primary-color,#1F5C4E)] text-[var(--portal-primary-color,#1F5C4E)]"
                            : "border border-slate-300 text-slate-400"
                        }`}
                      >
                        {done ? <Check className="h-4 w-4" aria-hidden="true" /> : i + 1}
                      </span>
                      <span className={`text-sm ${done || current ? "font-medium text-slate-900" : "text-slate-500"}`}>{label}</span>
                    </li>
                  );
                })}
              </ol>

              {/* Status */}
              <div className="mt-8 flex gap-4 rounded-xl border border-slate-200 bg-slate-50 p-5 sm:p-6">
                <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${status.tone}`}>
                  <status.icon data-tile="" className="h-5 w-5" aria-hidden="true" />
                </span>
                <div>
                  <h2 className="text-lg font-semibold">{status.title}</h2>
                  <p className="mt-1 text-sm leading-6 text-slate-600">{status.body}</p>
                  {d.stage === "Offer Declined" && d.decline_reason && (
                    <p className="mt-2 text-sm text-slate-600">Your reason: {d.decline_reason}</p>
                  )}
                </div>
              </div>
            </section>

            {d.offer && (
              <section
                className="select-none"
                onContextMenu={(e) => e.preventDefault()}
                onCopy={(e) => e.preventDefault()}
                onDragStart={(e) => e.preventDefault()}
                aria-label="Offer letter"
              >
                <OfferLetter name={d.name} offer={d.offer} sentAt={d.offer_sent_at} />
              </section>
            )}

            {d.stage === "Offer Sent" && (
              <section className="mx-auto max-w-3xl rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
                {!declining ? (
                  <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <h2 className="text-lg font-semibold">Your response</h2>
                      <p className="mt-1 text-sm text-slate-600">Accept to confirm you will join on the date above.</p>
                    </div>
                    <div className="flex flex-wrap gap-3">
                      <button type="button" disabled={busy} onClick={() => setDeclining(true)} className="min-h-11 rounded-xl border border-slate-300 bg-white px-6 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50">
                        Decline
                      </button>
                      <button type="button" disabled={busy} onClick={() => respond("accept")} className="min-h-11 rounded-xl bg-[var(--portal-primary-color,#1F5C4E)] px-6 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50">
                        {busy ? "Sending…" : "Accept offer"}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div>
                      <h2 className="text-lg font-semibold">Decline the offer</h2>
                      <p className="mt-1 text-sm text-slate-600">Please tell us why. It helps us improve.</p>
                    </div>
                    <label htmlFor="decline-reason" className="sr-only">Reason for declining</label>
                    <textarea id="decline-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Your reason" className="min-h-28 w-full rounded-xl border border-slate-300 px-4 py-3 text-sm outline-none focus:border-[var(--portal-primary-color,#1F5C4E)]" />
                    <div className="flex flex-wrap justify-end gap-3">
                      <button type="button" onClick={() => setDeclining(false)} className="min-h-11 rounded-xl px-4 text-sm text-slate-600 hover:bg-slate-100">Back</button>
                      <button type="button" disabled={busy || !reason.trim()} onClick={() => respond("decline")} className="min-h-11 rounded-xl bg-red-700 px-6 text-sm font-medium text-white hover:bg-red-800 disabled:opacity-50">
                        {busy ? "Sending…" : "Decline offer"}
                      </button>
                    </div>
                  </div>
                )}
              </section>
            )}

            <p className="text-center text-xs text-slate-500">Questions about your application? Contact the Intersmart HR team.</p>
          </div>
        )}
      </main>
    </div>
  );
}
