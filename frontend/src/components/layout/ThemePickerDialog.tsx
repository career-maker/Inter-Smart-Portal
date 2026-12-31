"use client";

import { useState, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import { Check } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAuthStore } from "@/store/auth";
import { THEME_OPTIONS } from "@/lib/uiThemes";
import type { UiTheme } from "@/services/customization";
import api from "@/services/api";

/** Everybody's own theme choice. It is saved on the person's account, so it follows them to every device and changes nobody else's portal. */
export function ThemePickerDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { user, updateUser } = useAuthStore();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const mine = user?.ui_theme || null;

  const pick = async (theme: UiTheme | null) => {
    if (theme === mine || busy) return;
    setError("");
    setBusy(true);
    updateUser({ ui_theme: theme });
    try {
      await api.put("/me/preferences", { ui_theme: theme });
    } catch {
      updateUser({ ui_theme: mine });
      setError("Your theme could not be saved. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const card = (id: UiTheme | null, label: string, desc: string, preview?: ReactNode) => (
    <button key={id ?? "company"} type="button" role="radio" aria-checked={mine === id} onClick={() => pick(id)}
      className={`relative cursor-pointer rounded-xl border p-3 text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--portal-primary-color)] ${mine === id ? "border-[var(--portal-primary-color)] ring-2 ring-[var(--portal-primary-color)]/30" : "border-slate-200 hover:border-slate-400"}`}>
      {preview}
      <span className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">{label}{mine === id && <Check aria-hidden="true" className="h-4 w-4 text-[var(--portal-primary-color)]" />}</span>
      <span className="mt-0.5 block text-xs text-slate-600">{desc}</span>
    </button>
  );

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-none gap-0 sm:max-w-[min(760px,94vw)]">
        <DialogHeader>
          <DialogTitle>Theme</DialogTitle>
          <DialogDescription>{user?.role === "Super Admin" ? "The theme you choose is shown to the whole company" : "Only your own portal changes, on every device you sign in to"}</DialogDescription>
        </DialogHeader>
        {user?.role === "Super Admin" ? (
          <p className="text-sm">Employees can pick a theme of their own; the others see the company theme. <Link href="/addons/customization" onClick={onClose} className="font-semibold underline">Change the company theme</Link></p>
        ) : (
          <>
            {error && <p role="alert" className="mb-3 text-sm font-medium text-red-700">{error}</p>}
            <div role="radiogroup" aria-label="Theme" className="grid min-h-0 grid-cols-2 gap-3 overflow-y-auto p-1 sm:grid-cols-3">
              {card(null, "Company theme", "Whatever the company uses, also when it changes")}
              {THEME_OPTIONS.map((o) => card(o.id, o.label, o.desc, <span aria-hidden="true" style={{ "--chip": o.bg } as CSSProperties} className="theme-chip mb-2 flex h-14 items-end rounded-lg p-2"><span style={{ ...o.card, background: undefined, "--chip": o.card.background } as CSSProperties} className="theme-chip block h-7 w-full" /></span>))}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
