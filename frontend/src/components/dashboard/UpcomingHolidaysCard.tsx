"use client";

import { useMemo } from "react";
import MagicCalendar, { type CalendarMoment } from "@/components/ui/magic-calendar";

interface Holiday {
  id?: number | string;
  name: string;
  date: string;
  type?: string;
  description?: string;
  image_url?: string | null;
}

interface UpcomingHolidaysCardProps {
  holidays: Holiday[];
  className?: string;
}

// Calendar showing company holidays as dots; the panel under the grid counts down to the next one.
export function UpcomingHolidaysCard({ holidays = [], className = "" }: UpcomingHolidaysCardProps) {
  const moments = useMemo<CalendarMoment[]>(
    () =>
      holidays.flatMap((h) => {
        const [y, m, d] = (h.date || "").slice(0, 10).split("-").map(Number);
        return y && m && d
          ? [{ year: y, month: m, day: d, title: h.name, effect: "confetti" as const, color: "#3b82f6" }]
          : [];
      }),
    [holidays],
  );

  return (
    <div className={className}>
      <MagicCalendar birthday={null} festivals={false} moments={moments} sound={false}
        className="dash-card !max-w-none !rounded-md !shadow-sm border border-slate-200/90 dark:border-slate-700/60"
      />
    </div>
  );
}
