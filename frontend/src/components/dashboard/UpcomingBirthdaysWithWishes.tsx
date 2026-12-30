"use client";

import { useState } from "react";
import { Cake3D } from "@/components/ui/icons3d";
import { CelebrationRows, PlannerHead } from "@/components/planner/Celebrations";
import { BirthdayWishDrawer, WishTargetPerson } from "@/components/community/BirthdayWishDrawer";

interface UpcomingBirthdaysProps {
  items: any[];
}

export function UpcomingBirthdaysWithWishes({ items }: UpcomingBirthdaysProps) {
  const [wishTarget, setWishTarget] = useState<WishTargetPerson | null>(null);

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

  return (
    <div>
      <PlannerHead icon={Cake3D} tone="pink" title="Birthdays" sub="In the next 30 days. Point at a cake to light it" />
      <CelebrationRows
        people={upcomingItems.slice(0, 4).map((p: any) => ({ id: p.id, name: p.name, date: p.date, days: p.days_remaining, sub: p.designation }))}
        onWish={(id) => wish(upcomingItems.find((p: any) => p.id === id))}
        empty="No birthdays in the next 30 days."
      />
      <BirthdayWishDrawer person={wishTarget} onClose={() => setWishTarget(null)} />
    </div>
  );
}
