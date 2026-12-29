"use client";

import { useState } from "react";
import { Cake, ChevronLeft, ChevronRight, Send, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import api from "@/services/api";
import { useAuthStore } from "@/store/auth";
import { RoyalAvatar, RoyalName } from "@/components/ui/RoyalAvatar";
import { format } from "date-fns";
import { CelebrationRows, PlannerHead } from "@/components/planner/Celebrations";
import { useCustomization } from "@/context/CustomizationContext";
import { BirthdayWishDrawer, WishTargetPerson } from "@/components/community/BirthdayWishDrawer";

interface UpcomingBirthdaysProps {
  items: any[];
}

export function UpcomingBirthdaysWithWishes({ items }: UpcomingBirthdaysProps) {
  const currentUser = useAuthStore((state) => state.user);
  const isPlanner = useCustomization().settings?.ui_theme === "planner";
  const [currentIndex, setCurrentIndex] = useState(0);
  const [selectedBirthdayId, setSelectedBirthdayId] = useState<number | null>(null);
  const [wishTarget, setWishTarget] = useState<WishTargetPerson | null>(null);
  const [message, setMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const itemsWithRecalculatedDays = (items || []).map((item: any) => {
    const itemDate = new Date(item.date);
    itemDate.setHours(0, 0, 0, 0);
    const daysRemaining = Math.round((itemDate.getTime() - today.getTime()) / 86400000);
    return { ...item, days_remaining: daysRemaining };
  });

  const upcomingItems = itemsWithRecalculatedDays.filter((item: any) => item.days_remaining >= 0);

  const wish = (person: any) => setWishTarget({ id: person.id, name: person.name, designation: person.designation, profile_photo_path: person.profile_photo_path, type: "birthday", date: person.date });

  if (isPlanner) {
    return (
      <div>
        <PlannerHead icon={Cake} tone="pink" title="Birthdays" sub="In the next 30 days. Point at a cake to light it" />
        <CelebrationRows
          people={upcomingItems.slice(0, 4).map((p: any) => ({ id: p.id, name: p.name, date: p.date, days: p.days_remaining, sub: p.designation }))}
          onWish={(id) => wish(upcomingItems.find((p: any) => p.id === id))}
          empty="No birthdays in the next 30 days."
        />
        <BirthdayWishDrawer person={wishTarget} onClose={() => setWishTarget(null)} />
      </div>
    );
  }

  return (
    <div
      style={{
        fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
      }}
    >
      <div className="mb-3">
        <h3
          style={{
            fontFamily: 'var(--portal-font-family, Inter, sans-serif)',
            fontSize: "calc(14px * var(--portal-heading-multiplier, 1))",
            lineHeight: "20px",
            fontWeight: 600,
            color: "rgb(15, 24, 36)"
          }}
          className="dark:text-white flex items-center gap-2 box-title"
        >
          <Cake aria-hidden="true" className="w-4 h-4 text-slate-500 dark:text-slate-400" />
          Upcoming Birthdays
        </h3>
        <p
          style={{
            fontSize: "var(--portal-desc-size, 13px)",
            lineHeight: "20px",
            color: "rgb(94, 105, 120)"
          }}
          className="dark:text-slate-400 font-normal box-subtitle card-desc"
        >
          Celebrations and wishes in next 30 days
        </p>
      </div>

      {upcomingItems.length === 0 ? (
        <div className="py-6 text-center">
          <p style={{ fontSize: "var(--portal-body-size, 12px)", lineHeight: "18px" }} className="text-slate-500 dark:text-slate-400 font-normal empty-state-text">
            No upcoming birthdays in the next 30 days.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {upcomingItems.slice(0, 3).map((person: any, idx: number) => {
            const isToday = person.days_remaining === 0;
            return (
              <div
                key={person.id || idx}
                // Wishing opens only on the birthday itself; other rows are plain information.
                {...(isToday
                  ? { role: "button", tabIndex: 0, "aria-label": `Send a birthday wish to ${person.name}` }
                  : {})}
                onClick={() =>
                  isToday &&
                  setWishTarget({
                    id: person.id,
                    name: person.name,
                    designation: person.designation,
                    profile_photo_path: person.profile_photo_path,
                    type: "birthday",
                    date: person.date,
                  })
                }
                onKeyDown={(e) => {
                  if (isToday && (e.key === "Enter" || e.key === " ")) {
                    e.preventDefault();
                    (e.currentTarget as HTMLElement).click();
                  }
                }}
                className={`${isToday ? `cursor-pointer bday-card bday-card-${idx % 3}` : "dash-item"} flex items-center justify-between p-2.5 bg-slate-50 dark:bg-slate-900/50 rounded-md border border-slate-200/60 dark:border-slate-800`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <RoyalAvatar
                    src={person.profile_photo_path}
                    name={person.name}
                    userId={person.id}
                    className="w-7 h-7 rounded-full shrink-0"
                  />
                  <div className="min-w-0">
                    <p
                      style={{
                        fontSize: "13px",
                        lineHeight: "20px",
                        fontWeight: 500
                      }}
                      className="text-slate-900 dark:text-white truncate"
                    >
                      <RoyalName name={person.name} userId={person.id} />
                    </p>
                    <p
                      style={{
                        fontSize: "11px",
                        lineHeight: "16px",
                        color: "rgb(94, 105, 120)"
                      }}
                      className="dark:text-slate-400 truncate"
                    >
                      {person.designation || "Team Member"}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {isToday ? (
                    <span className="text-right leading-tight">
                      <span className="block text-xs font-semibold text-rose-600 dark:text-rose-400">Today</span>
                      <span className="block text-xs text-slate-600 dark:text-slate-300 underline underline-offset-2">Send a wish</span>
                    </span>
                  ) : (
                    <span className="text-xs font-medium tabular-nums text-slate-600 dark:text-slate-300">
                      {format(new Date(person.date), "MMM d")}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <BirthdayWishDrawer person={wishTarget} onClose={() => setWishTarget(null)} />
    </div>
  );
}
