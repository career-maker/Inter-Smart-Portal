"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, Check, Loader2 } from "lucide-react";
import { PartyPopper3D, ShieldCheck3D } from "@/components/ui/icons3d";
import { useAuthStore } from "@/store/auth";
import { useCustomization } from "@/context/CustomizationContext";

type Season = "none" | "christmas";

const CELEBRATIONS: { id: Season; name: string; desc: string }[] = [
  { id: "none", name: "No celebration", desc: "Normal portal, no festive elements." },
  { id: "christmas", name: "Christmas", desc: "Santa cap on profile pictures, light garland across the top and gentle falling snow." },
];

export default function SeasonCelebrationPage() {
  const { user } = useAuthStore();
  const { settings, updateSettings } = useCustomization();
  const isSuperAdmin = (user?.role || "").toLowerCase() === "super admin";
  const active: Season = settings.season_celebration || "none";
  const [saving, setSaving] = useState<Season | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  if (!isSuperAdmin) {
    return (
      <div className="p-8 rounded-2xl bg-amber-50 border border-amber-200 text-amber-800 text-center space-y-3">
        <ShieldCheck3D className="w-12 h-12 mx-auto" />
        <h2 className="text-lg font-semibold">Super Admin Access Only</h2>
      </div>
    );
  }

  const choose = async (id: Season) => {
    if (id === active || saving) return;
    setSaving(id);
    setMsg(null);
    try {
      await updateSettings({ season_celebration: id });
      setMsg({ ok: true, text: id === "none" ? "Celebration turned off." : "Christmas celebration is on." });
    } catch (e: any) {
      setMsg({ ok: false, text: e?.response?.data?.message || "Could not save. Try again." });
    } finally {
      setSaving(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200/80 pb-5 space-y-1">
        <Link href="/addons" className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-800">
          <ArrowLeft className="w-3.5 h-3.5" /> Add-ons
        </Link>
        <h1 className="text-lg sm:text-xl font-semibold tracking-tight flex items-center gap-2.5">
          <PartyPopper3D className="w-5 h-5 text-[var(--portal-primary-color)]" />
          Season Celebration
        </h1>
        <p className="text-xs text-slate-500">Select a celebration to theme the whole portal, or select none to switch it off.</p>
      </div>

      {msg && (
        <div role="status" className={`p-3 rounded-xl text-xs font-semibold border ${msg.ok ? "bg-emerald-50 text-emerald-800 border-emerald-200" : "bg-rose-50 text-rose-700 border-rose-200"}`}>
          {msg.text}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {CELEBRATIONS.map((c) => {
          const selected = active === c.id;
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => choose(c.id)}
              aria-pressed={selected}
              disabled={!!saving}
              className={`text-left p-5 rounded-2xl border bg-white transition cursor-pointer disabled:opacity-60 ${selected ? "border-[var(--portal-primary-color)] ring-2 ring-[var(--portal-primary-color)]/20" : "border-slate-200 hover:bg-slate-50"}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[14px] font-semibold text-slate-900">{c.name}</span>
                {saving === c.id ? <Loader2 className="w-4 h-4 animate-spin" /> : selected ? <Check className="w-4 h-4 text-[var(--portal-primary-color)]" /> : null}
              </div>
              <p className="mt-1 text-xs text-slate-500 leading-relaxed">{c.desc}</p>
              {selected && c.id !== "none" && <span className="mt-3 inline-block text-xs font-semibold text-emerald-700">Active</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
