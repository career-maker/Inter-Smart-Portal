import api from "@/services/api";

export type TickerSettings = { enabled: boolean; hidden: string[]; messages: string[] };

export const DEFAULT_TICKER_SETTINGS: TickerSettings = { enabled: true, hidden: [], messages: [] };

/** Everything that would run in the ticker today, each with the key the Super Admin hides it by. */
export async function fetchTickerItems(): Promise<any[]> {
  const [recognitionsRes, dashboardRes, announcementsRes] = await Promise.all([
    api.get("/active-recognitions"),
    api.get("/dashboard"),
    api.get("/announcements"),
  ]);

  const recognitions = (recognitionsRes.data?.data || []).map((r: any) => ({
    ...r,
    type: "recognition",
    key: `recognition:${r.id}`,
  }));

  const birthdays = (dashboardRes.data?.upcoming_birthdays || [])
    .filter((b: any) => b.days_remaining === 0)
    .map((b: any) => ({
      type: "birthday",
      id: b.id,
      // The year keeps a hidden birthday from staying hidden next year.
      key: `birthday:${b.id}:${new Date().getFullYear()}`,
      user: { first_name: b.name.split(" ")[0], last_name: b.name.split(" ").slice(1).join(" ") || "" },
    }));

  const rawAnnouncements =
    announcementsRes.data?.data?.data ||
    announcementsRes.data?.data ||
    (Array.isArray(announcementsRes.data) ? announcementsRes.data : []);

  const pinnedAnnouncements = (Array.isArray(rawAnnouncements) ? rawAnnouncements : [])
    .filter((a: any) => Boolean(a.is_pinned) && a.is_pinned !== "0")
    .map((a: any) => ({
      ...a,
      type: "announcement",
      key: `announcement:${a.id}`,
    }));

  return [...pinnedAnnouncements, ...birthdays, ...recognitions];
}

export async function fetchTickerSettings(): Promise<TickerSettings> {
  try {
    return { ...DEFAULT_TICKER_SETTINGS, ...(await api.get("/ticker")).data };
  } catch {
    return DEFAULT_TICKER_SETTINGS; // the ticker keeps working if the setting cannot be read
  }
}
