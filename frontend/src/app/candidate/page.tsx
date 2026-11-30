"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import api from "@/services/api";
import { useAuthStore } from "@/store/auth";
import { CommonSpinner } from "@/components/ui/PageLoader";
import OfferLetter from "@/components/candidates/OfferLetter";

/** The only page a candidate sees: application status, then the offer letter to accept or decline. */
export default function CandidatePortalPage() {
  const router = useRouter();
  const logout = useAuthStore((s) => s.logout);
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
    api.post("/logout").catch(() => {});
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
    } catch (e: any) {
      setError(e.response?.data?.message || "Could not send your answer. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <style>{`@media print { body { display: none !important; } }`}</style>
      <header className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 sm:px-8">
        <p className="font-semibold">Intersmart</p>
        <button type="button" onClick={signOut} className="inline-flex min-h-11 items-center gap-2 px-2 text-sm text-slate-600 hover:text-slate-900">
          <LogOut className="h-4 w-4" aria-hidden="true" /> Sign out
        </button>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-8 sm:px-8">
        {!d && !error && <div className="flex min-h-[50vh] items-center justify-center"><CommonSpinner /></div>}
        {error && <p role="alert" className="mb-6 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>}

        {d && (
          <>
            <h1 className="text-2xl font-semibold">Hello {d.first_name}</h1>
            <p className="mt-1 text-sm text-slate-600">Application for {d.applied_role}</p>

            {d.stage === "Under Process" && (
              <StatusCard title="Your application is under process" body="Thank you for your interest in Intersmart. Our team is reviewing your application and will update you here." />
            )}
            {d.stage === "Selected" && (
              <StatusCard title="Congratulations, you are selected for the job" body="Your offer letter is being prepared. It will appear on this page as soon as it is sent." />
            )}
            {d.stage === "Offer Accepted" && (
              <StatusCard title="You have accepted the offer" body="Welcome to Intersmart. Our HR team will contact you about your first day. Your employee account opens on your joining day with the same email and password." />
            )}
            {d.stage === "Offer Declined" && (
              <StatusCard title="You have declined the offer" body="Thank you for letting us know. We wish you all the best." />
            )}

            {d.offer && (
              <div
                className="mt-8 select-none"
                onContextMenu={(e) => e.preventDefault()}
                onCopy={(e) => e.preventDefault()}
                onDragStart={(e) => e.preventDefault()}
              >
                <OfferLetter name={d.name} offer={d.offer} sentAt={d.offer_sent_at} />
              </div>
            )}

            {d.stage === "Offer Sent" && (
              <section className="mx-auto mt-6 max-w-3xl space-y-4">
                {!declining ? (
                  <div className="flex flex-wrap gap-4">
                    <button type="button" disabled={busy} onClick={() => respond("accept")} className="min-h-11 rounded-xl bg-[var(--portal-primary-color,#1F5C4E)] px-6 text-sm font-medium text-white disabled:opacity-50">
                      Accept offer
                    </button>
                    <button type="button" disabled={busy} onClick={() => setDeclining(true)} className="min-h-11 rounded-xl border border-slate-300 bg-white px-6 text-sm font-medium text-slate-700 disabled:opacity-50">
                      Decline offer
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
                    <label htmlFor="decline-reason" className="block text-sm font-medium">Please tell us why you are declining</label>
                    <textarea id="decline-reason" value={reason} onChange={(e) => setReason(e.target.value)} className="min-h-24 w-full rounded-xl border border-slate-300 px-3 py-2 text-sm" />
                    <div className="flex flex-wrap gap-4">
                      <button type="button" disabled={busy || !reason.trim()} onClick={() => respond("decline")} className="min-h-11 rounded-xl bg-red-700 px-6 text-sm font-medium text-white disabled:opacity-50">
                        Decline offer
                      </button>
                      <button type="button" onClick={() => setDeclining(false)} className="min-h-11 px-2 text-sm text-slate-600">Back</button>
                    </div>
                  </div>
                )}
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}

function StatusCard({ title, body }: { title: string; body: string }) {
  return (
    <div className="mt-8 rounded-xl border border-slate-200 bg-white p-6">
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="mt-2 text-sm text-slate-600">{body}</p>
    </div>
  );
}
