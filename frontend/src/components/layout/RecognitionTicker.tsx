"use client";

import { useEffect, useState } from "react";
import api from "@/services/api";
import { Cake, Megaphone } from "lucide-react";

interface RecognitionTickerProps {
  isDark?: boolean;
  isSidebarCollapsed?: boolean;
  isRecent?: boolean;
  isRecentCollapsed?: boolean;
}

export function RecognitionTicker({ isDark = false, isSidebarCollapsed = true, isRecent = false, isRecentCollapsed = false }: RecognitionTickerProps) {
  const [items, setItems] = useState<any[]>([]);
  // Inline `animation` shorthand resets play-state, so a CSS :hover pause never won; drive it from state.
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    const fetchRecognitionsAndBirthdays = async () => {
      try {
        const [recognitionsRes, dashboardRes, announcementsRes] = await Promise.all([
          api.get("/active-recognitions"),
          api.get("/dashboard"),
          api.get("/announcements"),
        ]);

        const recognitions = (recognitionsRes.data?.data || []).map((r: any) => ({
          ...r,
          type: "recognition",
        }));

        const birthdays = (dashboardRes.data?.upcoming_birthdays || [])
          .filter((b: any) => b.days_remaining === 0)
          .map((b: any) => ({
            type: "birthday",
            id: b.id,
            user: { first_name: b.name.split(" ")[0], last_name: b.name.split(" ").slice(1).join(" ") || "" },
          }));

        const rawAnnouncements =
          announcementsRes.data?.data?.data ||
          announcementsRes.data?.data ||
          (Array.isArray(announcementsRes.data) ? announcementsRes.data : []);

        const pinnedAnnouncements = (Array.isArray(rawAnnouncements) ? rawAnnouncements : [])
          .filter((a: any) => Boolean(a.is_pinned) || a.is_pinned === 1 || a.is_pinned === "1" || a.is_pinned === true)
          .map((a: any) => ({
            ...a,
            type: "announcement",
          }));

        const allItems = [...pinnedAnnouncements, ...birthdays, ...recognitions];
        setItems(allItems);
      } catch (error) {
        console.error("Failed to fetch recognitions/birthdays/announcements for ticker", error);
      }
    };

    fetchRecognitionsAndBirthdays();
    // Refresh ticker every 5 minutes
    const interval = setInterval(fetchRecognitionsAndBirthdays, 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, []);

  // Only show if we have items
  if (!items || items.length === 0) return null;

  const displayItems = items;

  // Calculate animation duration across viewport
  const totalChars = displayItems.reduce((acc, item) => {
    let text = "";
    if (item.type === "birthday") {
      text = `Happy Birthday ${item.user?.first_name || ""} ${item.user?.last_name || ""}! Wishing you a wonderful day filled with joy!`;
    } else if (item.type === "announcement") {
      text = `${item.title}: ${item.content || ""}`;
    } else {
      text = `Congratulations ${item.user?.first_name || ""} ${item.user?.last_name || ""} for being awarded as ${item.icon} ${item.title}! ${item.description || ""}`;
    }
    return acc + text.length;
  }, 0);

  const durationSeconds = Math.max(16, Math.min(38, 14 + totalChars * 0.06));

  const leftOffsetClass = isRecent
    ? isRecentCollapsed ? "left-0 md:left-[64px]" : "left-0 md:left-[240px]"
    : !isDark
    ? "left-0 md:left-[84px]"
    : isSidebarCollapsed
    ? "left-0 md:left-20"
    : "left-0 md:left-64";

  return (
    <div
      style={{
        backgroundColor: "var(--portal-primary-color, #00806E)",
        fontFamily: '"Google Sans", Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      }}
      className={`fixed bottom-0 right-0 z-30 ${leftOffsetClass} transition duration-300 ease-in-out text-white overflow-hidden h-9 sm:h-9.5 flex items-center border-t border-purple-700/60 shadow-2xl select-none`}
    >
      {/* High-Contrast Visible Updates Badge */}
      <div
        style={{ backgroundColor: "#3a1c68", color: "#ffffff" }}
        className="shrink-0 z-30 flex items-center px-4 h-full text-white font-semibold text-xs border-r border-purple-600/60 shadow-sm"
      >
        <span style={{ color: "#ffffff", fontWeight: 700 }} className="text-white font-semibold">
          UPDATES
        </span>
      </div>

      {/* Marquee Container with side fade */}
      <div className="flex-1 overflow-hidden relative h-full flex items-center" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
        <div className="absolute left-0 top-0 bottom-0 w-6 bg-gradient-to-r from-[var(--portal-primary-color)] to-transparent z-10 pointer-events-none" />
        <div className="absolute right-0 top-0 bottom-0 w-8 bg-gradient-to-l from-[var(--portal-primary-color)] to-transparent z-10 pointer-events-none" />

        {/* Marquee Track (Starts from far right edge using 100vw) */}
        <div
          className="whitespace-nowrap flex gap-12 items-center cursor-default"
          style={{ animation: `marquee ${durationSeconds}s linear infinite`, animationPlayState: paused ? "paused" : "running" }}
        >
          {displayItems.map((item, i) => (
            <div
              key={i}
              style={{ color: "#ffffff" }}
              className="flex items-center gap-2 text-xs sm:text-[13px] font-medium !text-white"
            >
              {item.type === "birthday" ? (
                <>
                  <Cake className="w-4 h-4 !text-white shrink-0" />
                  <span style={{ color: "#ffffff" }} className="!text-white">
                    Happy Birthday <strong style={{ color: "#ffffff" }} className="!text-white font-semibold uppercase">{item.user?.first_name} {item.user?.last_name}</strong>! Wishing you a wonderful day filled with joy! 🎂
                  </span>
                </>
              ) : item.type === "announcement" ? (
                <>
                  <Megaphone className="w-4 h-4 !text-white shrink-0" />
                  <span style={{ color: "#ffffff" }} className="!text-white">
                    <strong style={{ color: "#ffffff" }} className="!text-white font-bold">{item.title}</strong>: <span style={{ color: "#ffffff" }} className="!text-white">{item.content?.substring(0, 140)}{item.content?.length > 140 ? "..." : ""}</span>
                  </span>
                </>
              ) : (
                <>
                  <span style={{ color: "#ffffff" }} className="!text-white">
                    Congratulations <strong style={{ color: "#ffffff" }} className="!text-white font-semibold uppercase">{item.user?.first_name} {item.user?.last_name}</strong> for being awarded as <strong style={{ color: "#ffffff" }} className="!text-white font-bold">{item.icon} {item.title}</strong>! {item.description?.length > 60 ? '' : item.description}
                  </span>
                </>
              )}
            </div>
          ))}

          {/* Duplicate Track for Seamless Loop */}
          {displayItems.map((item, i) => (
            <div
              key={`dup-${i}`}
              style={{ color: "#ffffff" }}
              className="flex items-center gap-2 text-xs sm:text-[13px] font-medium !text-white"
              aria-hidden="true"
            >
              {item.type === "birthday" ? (
                <>
                  <Cake className="w-4 h-4 !text-white shrink-0" />
                  <span style={{ color: "#ffffff" }} className="!text-white">
                    Happy Birthday <strong style={{ color: "#ffffff" }} className="!text-white font-semibold uppercase">{item.user?.first_name} {item.user?.last_name}</strong>! Wishing you a wonderful day filled with joy! 🎂
                  </span>
                </>
              ) : item.type === "announcement" ? (
                <>
                  <Megaphone className="w-4 h-4 !text-white shrink-0" />
                  <span style={{ color: "#ffffff" }} className="!text-white">
                    <strong style={{ color: "#ffffff" }} className="!text-white font-bold">{item.title}</strong>: <span style={{ color: "#ffffff" }} className="!text-white">{item.content?.substring(0, 140)}{item.content?.length > 140 ? "..." : ""}</span>
                  </span>
                </>
              ) : (
                <>
                  <span style={{ color: "#ffffff" }} className="!text-white">
                    Congratulations <strong style={{ color: "#ffffff" }} className="!text-white font-semibold uppercase">{item.user?.first_name} {item.user?.last_name}</strong> for being awarded as <strong style={{ color: "#ffffff" }} className="!text-white font-bold">{item.icon} {item.title}</strong>! {item.description?.length > 60 ? '' : item.description}
                  </span>
                </>
              )}
            </div>
          ))}
        </div>
      </div>

      <style dangerouslySetInnerHTML={{
        __html: `
          @keyframes marquee {
            0% { transform: translateX(100vw); }
            100% { transform: translateX(-100%); }
          }
        `
      }} />
    </div>
  );
}
