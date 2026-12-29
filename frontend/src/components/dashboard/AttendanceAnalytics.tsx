"use client";

import { useEffect, useMemo, useState } from "react";
import { format, parseISO } from "date-fns";
import api from "@/services/api";
import { AnalyticsBento, type AnalyticsBentoProps } from "@/components/dashboard/AnalyticsBento";

interface Analytics {
  daily: { average: number; previous: number; series: { date: string; value: number }[] };
  weeks: { in: number[]; out: number[] }[];
  departments: { periods: { total: number; previous: number }[]; teams: { name: string; people: number; rate: number; values: number[] }[] };
  leave_years: { year: number; months: number[]; casual: number; sick: number }[];
  month: number;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
const days = (n: number) => `${Number(n.toFixed(1)).toLocaleString("en-US")} days`;
/** "+4%" or "-4%"; empty when there is nothing to compare with or no change. */
const change = (now: number, before: number) => {
  const p = before > 0 ? Math.round(((now - before) / before) * 100) : 0;
  return p ? `${p > 0 ? "+" : ""}${p}%` : "";
};

function toCards(d: Analytics): Pick<AnalyticsBentoProps, "revenue" | "sessions" | "categories" | "seasonality"> {
  const [week, prior] = d.weeks;
  const { periods, teams } = d.departments;
  const compare = ["the last working day", "the week before", "the 30 days before"];
  return {
    revenue: {
      label: "Average present a day",
      unit: "Present",
      value: d.daily.average,
      delta: change(d.daily.average, d.daily.previous),
      note: `vs ${Math.round(d.daily.previous)} the 30 days before`,
      caption: "Working days, last 30 days",
      series: d.daily.series.map((s) => ({ label: format(parseISO(s.date), "EEE, d MMM"), value: s.value })),
    },
    sessions: {
      label: "Check-ins, last 7 days",
      value: sum(week.in),
      delta: change(sum(week.in), sum(prior.in)),
      note: `vs ${sum(prior.in)} the week before`,
      desktop: d.weeks.map((w) => w.in),
      mobile: d.weeks.map((w) => w.out),
      labels: { desktop: "First in", mobile: "Last out", prior: "Prior weeks", current: "last 7 days" },
    },
    categories: {
      title: "Attendance by department",
      groups: [
        { id: "high", name: "80%+ present", color: "#2F7A5B", ink: "light" },
        { id: "mid", name: "60 to 79%", color: "#E0AC4B", ink: "dark" },
        { id: "low", name: "Under 60%", color: "#A8452F", ink: "light" },
      ],
      periods: ["Today", "Last 7 days", "Last 30 days"].map((label, i) => ({
        label,
        total: periods[i].total,
        delta: change(periods[i].total, periods[i].previous),
        compare: `vs ${periods[i].previous.toLocaleString("en-US")} ${compare[i]}`,
      })),
      items: teams.map((t) => ({ name: t.name, group: t.rate >= 80 ? "high" : t.rate >= 60 ? "mid" : "low", values: t.values })),
      table: {
        columns: ["Department", "People", "Today", "30-day rate"],
        rows: teams.filter((t) => t.people > 0).slice(0, 4).map((t) => ({ label: t.name, values: [String(t.people), String(t.values[0]), `${t.rate}%`] })),
      },
    },
    seasonality: {
      title: "Leave days by month",
      unit: "Leave days",
      axis: MONTHS,
      years: d.leave_years.map((y, i) => {
        const older = d.leave_years[i + 1];
        const m = i === 0 ? d.month - 1 : 11;
        const before = m > 0 ? y.months[m - 1] : older?.months[11] ?? 0;
        const total = sum(y.months);
        const peak = y.months.indexOf(Math.max(...y.months));
        return {
          label: String(y.year),
          values: y.months,
          stats: [
            { label: `${MONTHS[m]} ${y.year}`, value: y.months[m], delta: change(y.months[m], before), note: `vs ${days(before)} in ${MONTHS[(m + 11) % 12]}` },
            { label: "Whole year", value: total, delta: older ? change(total, sum(older.months)) : "", note: older ? `vs ${days(sum(older.months))} in ${older.year}` : "approved leave" },
          ],
          rows: [
            { label: "Busiest month", value: total ? `${MONTHS[peak]}, ${days(y.months[peak])}` : "None" },
            { label: "Casual leave", value: days(y.casual) },
            { label: "Sick leave", value: days(y.sick) },
          ],
        };
      }),
    },
  };
}

/** The portal's own attendance and leave figures, ready for the cards. `cards` is null until they are here. */
export function useAnalyticsCards() {
  const [data, setData] = useState<Analytics | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let on = true;
    api.get("/dashboard/analytics").then((r) => on && setData(r.data)).catch(() => on && setFailed(true));
    return () => { on = false; };
  }, []);
  // one stable object, so the charts do not restart when the dashboard clock re-renders the page
  const cards = useMemo(() => (data?.daily && data.weeks?.length > 1 ? toCards(data) : null), [data]);

  return { cards, failed: failed || (!!data && !cards) };
}

/** Analytics Bento theme: the four cards. */
export function AttendanceAnalytics() {
  const { cards, failed } = useAnalyticsCards();
  if (failed) return <p role="status" className="rounded-[28px] border border-border bg-card p-6 text-sm text-muted-foreground">Attendance charts could not be loaded. Refresh the page to try again.</p>;
  if (!cards) return <div role="status" aria-label="Loading attendance charts" className="h-[640px] rounded-[28px] border border-border bg-card" />;
  return <AnalyticsBento {...cards} />;
}
