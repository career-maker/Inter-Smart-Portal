"use client";

import { useEffect, useState } from "react";
import api from "@/services/api";
import { PageLoader } from "@/components/ui/PageLoader";
import { useAuthStore } from "@/store/auth";
import { fetchTickerItems, fetchTickerSettings, DEFAULT_TICKER_SETTINGS, TickerSettings } from "@/components/layout/tickerItems";

const KIND: Record<string, string> = { announcement: "Pinned announcement", birthday: "Birthday today", recognition: "Award" };

const describe = (item: any) => {
  const name = `${item.user?.first_name || ""} ${item.user?.last_name || ""}`.trim();
  if (item.type === "announcement") return item.title;
  if (item.type === "birthday") return name;
  return `${name}: ${item.title}`;
};

/** Super Admin control of the flash ticker shown at the bottom of every page. */
export default function TickerPage() {
  const isSuperAdmin = useAuthStore((s) => s.user?.role === "Super Admin");
  const [settings, setSettings] = useState<TickerSettings>(DEFAULT_TICKER_SETTINGS);
  const [items, setItems] = useState<any[]>([]);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    Promise.all([fetchTickerSettings(), fetchTickerItems()])
      .then(([s, i]) => { setSettings(s); setItems(i); })
      .catch(() => setStatus({ ok: false, text: "Could not load the ticker items. Reload the page." }))
      .finally(() => setLoading(false));
  }, []);

  const save = async (next: TickerSettings) => {
    setSaving(true);
    setStatus(null);
    try {
      const res = await api.put("/ticker", next);
      setSettings(res.data);
      setStatus({ ok: true, text: "Saved. Other people see the change within five minutes or on reload." });
      window.dispatchEvent(new Event("ticker-updated"));
    } catch (e: any) {
      setStatus({ ok: false, text: e?.response?.data?.message || "Could not save." });
    } finally {
      setSaving(false);
    }
  };

  const toggleItem = (key: string, show: boolean) =>
    save({ ...settings, hidden: show ? settings.hidden.filter((k) => k !== key) : [...settings.hidden, key] });

  const addMessage = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    save({ ...settings, messages: [...settings.messages, draft.trim()] });
    setDraft("");
  };

  if (!isSuperAdmin) return <p role="alert" className="text-sm text-red-600">Only the Super Admin can manage the ticker.</p>;
  if (loading) return <PageLoader />;

  const card = "rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900";
  const heading = "text-base font-semibold text-slate-900 dark:text-white";
  const muted = "text-sm text-slate-600 dark:text-slate-400";

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-slate-900 dark:text-white">Flash Ticker</h1>
        <p className={muted}>The running updates bar at the bottom of every page.</p>
      </div>

      <p role="status" className={`text-sm ${status?.ok ? "text-emerald-700 dark:text-emerald-400" : "text-red-600"}`}>
        {status?.text}
      </p>

      <section className={card}>
        <label className="flex items-start gap-3">
          <input type="checkbox" className="mt-1 h-4 w-4" checked={settings.enabled} disabled={saving}
            onChange={(e) => save({ ...settings, enabled: e.target.checked })} />
          <span>
            <span className={`block ${heading}`}>Show the ticker to all employees</span>
            <span className={muted}>Untick to hide it from every dashboard and page, for everyone.</span>
          </span>
        </label>
      </section>

      <section className={card}>
        <h2 className={heading}>Running now</h2>
        <p className={muted}>Untick an item to stop it running. The announcement or award itself is not changed.</p>
        {items.length === 0 ? (
          <p className={`mt-3 ${muted}`}>No pinned announcements, birthdays or active awards today.</p>
        ) : (
          <ul className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
            {items.map((item) => (
              <li key={item.key}>
                <label className="flex items-center gap-3 py-2.5 text-sm">
                  <input type="checkbox" className="h-4 w-4 shrink-0" checked={!settings.hidden.includes(item.key)} disabled={saving}
                    onChange={(e) => toggleItem(item.key, e.target.checked)} />
                  <span className="min-w-0 flex-1 break-words text-slate-900 dark:text-white">{describe(item)}</span>
                  <span className="shrink-0 text-xs text-slate-500">{KIND[item.type]}</span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={card}>
        <h2 className={heading}>Your own messages</h2>
        <p className={muted}>These run first. Up to 10, 200 characters each.</p>
        <ul className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
          {settings.messages.map((m, i) => (
            <li key={`${i}-${m}`} className="flex items-center justify-between gap-3 py-2 text-sm">
              <span className="min-w-0 break-words text-slate-900 dark:text-white">{m}</span>
              <button type="button" disabled={saving} onClick={() => save({ ...settings, messages: settings.messages.filter((_, j) => j !== i) })}
                className="shrink-0 rounded-md px-3 py-1.5 font-medium text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40" aria-label={`Remove message: ${m}`}>
                Remove
              </button>
            </li>
          ))}
        </ul>
        {settings.messages.length < 10 && (
          <form onSubmit={addMessage} className="mt-3 flex flex-wrap gap-2">
            <label className="min-w-0 flex-1">
              <span className="sr-only">New ticker message</span>
              <input value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={200} placeholder="New ticker message"
                className="h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white" />
            </label>
            <button type="submit" disabled={saving || !draft.trim()}
              className="h-10 rounded-md bg-[var(--portal-primary-color)] px-4 text-sm font-semibold text-white disabled:opacity-50">
              Add message
            </button>
          </form>
        )}
      </section>
    </div>
  );
}
