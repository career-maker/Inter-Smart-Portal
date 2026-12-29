"use client";

import { useRef, useState } from "react";
import { Loader2, Upload } from "lucide-react";
import { customizationApi } from "@/services/customization";
import DayScene from "./DayScene";
import { HeroMedia, PAPER_SCENE } from "./HeroMedia";

const MAX_MB = 25;

/** Customization page: what stands behind the greeting on the Planner dashboard. */
export function PlannerHeroSetting({ value, onChange }: { value?: string; onChange: (url: string) => void }) {
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const url = value && value !== PAPER_SCENE ? value : "";

  const upload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    if (f.size > MAX_MB * 1024 * 1024) return setNote({ ok: false, text: `This file is too large. Choose one under ${MAX_MB} MB.` });
    setBusy(true);
    setNote(null);
    try {
      const res = await customizationApi.uploadAsset(f, "planner_hero");
      onChange(res.url);
      setNote({ ok: true, text: "Uploaded. Press Save Customizations to show it to everyone." });
    } catch {
      setNote({ ok: false, text: "The file could not be uploaded. Use an MP4 or WebM video, or a PNG, JPG or WebP picture." });
    } finally {
      setBusy(false);
    }
  };

  const words = (
    <div className="dl-over flex h-full flex-col justify-end p-5">
      <p className="text-2xl font-semibold">Good morning</p>
      <p className="text-sm">This is how the dashboard greeting will look.</p>
    </div>
  );
  return (
    <section className="space-y-4 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900" aria-label="Planner hero banner">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="box-title text-[14px] font-semibold text-slate-900 dark:text-white">Planner Hero Banner</h2>
          <p className="text-[13px] text-slate-600 dark:text-slate-300">The background behind the greeting on the Planner dashboard. Use the paper scene, or your own video or picture.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" aria-pressed={!url} onClick={() => { onChange(PAPER_SCENE); setNote(null); }} disabled={!url} className="cursor-pointer rounded-full border border-slate-200 px-4 py-2 text-sm font-medium text-slate-800 disabled:cursor-default disabled:opacity-60 dark:border-slate-700 dark:text-slate-100">{url ? "Use paper scene" : "Paper scene in use"}</button>
          <button type="button" onClick={() => file.current?.click()} disabled={busy} className="inline-flex cursor-pointer items-center gap-2 rounded-full bg-[var(--portal-primary-color)] px-4 py-2 text-sm font-medium text-white disabled:opacity-60">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Upload className="h-4 w-4" aria-hidden="true" />}{busy ? "Uploading" : "Upload video or picture"}
          </button>
          <input ref={file} type="file" aria-label="Hero video or picture" accept="video/mp4,video/webm,image/png,image/jpeg,image/webp" className="hidden" onChange={upload} />
        </div>
      </div>
      {url ? <HeroMedia url={url} className="h-[220px]">{words}</HeroMedia> : <DayScene still phase="day" minutes={600} className="h-[220px]">{words}</DayScene>}
      <label className="block text-[13px] font-medium text-slate-700 dark:text-slate-200">
        Or paste a link to a video or picture
        <input type="url" value={url} placeholder="https://example.com/banner.mp4" onChange={(e) => onChange(e.target.value.trim() || PAPER_SCENE)} className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white" />
      </label>
      <p role="status" className={`text-[13px] ${note && !note.ok ? "text-rose-700 dark:text-rose-300" : "text-slate-600 dark:text-slate-300"}`}>{note?.text ?? `MP4 or WebM video, or PNG, JPG or WebP picture, up to ${MAX_MB} MB. A wide video without sound works best.`}</p>
    </section>
  );
}
