"use client";

import { useState } from "react";
import { PencilLine } from "lucide-react";
import api from "@/services/api";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

// [label, what happens, paid casual, paid sick, LOP] for one day
const CHOICES = [
  ["No LOP", "Removes the entry. The day is not deducted.", 0, 0, 0],
  ["Paid casual leave", "Uses 1 day of casual leave balance.", 1, 0, 0],
  ["Paid sick leave", "Uses 1 day of sick leave balance.", 0, 1, 0],
  ["Half day LOP", "Deducts half a day.", 0, 0, 0.5],
  ["Full day LOP", "Deducts the full day.", 0, 0, 1],
] as const;

/** Super Admin button and side panel to change an automatically added LOP entry. */
export function OverrideLopButton({ leave, onDone }: { leave: any; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState(0);
  const [remarks, setRemarks] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const [, , cl, sl, lop] = CHOICES[choice];
    setSaving(true);
    setError("");
    try {
      await api.put(`/leave-requests/${leave.id}/override`, {
        start_date: leave.start_date,
        end_date: leave.end_date,
        paid_casual_leave: cl,
        paid_sick_leave: sl,
        lop_days: lop,
        remarks: remarks.trim(),
      });
      setOpen(false);
      onDone();
    } catch (err: any) {
      setError(err?.response?.data?.message || "Could not save the change.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => { setChoice(0); setRemarks(""); setError(""); setOpen(true); }}
        className="mx-auto inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
      >
        <PencilLine className="h-3.5 w-3.5" aria-hidden />
        Override
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Override automatic LOP</DialogTitle>
            <DialogDescription>
              {leave.user?.first_name} {leave.user?.last_name}, {new Date(leave.start_date).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={save} className="space-y-4 text-left">
            <fieldset className="space-y-2">
              <legend className="mb-2 text-sm font-semibold">Change this day to</legend>
              {CHOICES.map(([label, hint], i) => (
                <label key={label} className="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 p-3 has-checked:border-[var(--portal-primary-color)] dark:border-slate-700">
                  <input type="radio" name="lop-choice" checked={choice === i} onChange={() => setChoice(i)} className="mt-1" />
                  <span>
                    <span className="block text-sm font-semibold">{label}</span>
                    <span className="block text-xs text-slate-600 dark:text-slate-400">{hint}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            <label className="block text-sm font-semibold">
              Reason
              <textarea
                required
                maxLength={500}
                rows={3}
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2 text-sm font-normal dark:border-slate-700 dark:bg-slate-800"
              />
            </label>
            {error && <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">{error}</p>}
            <button
              type="submit"
              disabled={saving || !remarks.trim()}
              className="w-full rounded-lg bg-[var(--portal-primary-color)] px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50 cursor-pointer"
            >
              {saving ? "Saving…" : "Save"}
            </button>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
