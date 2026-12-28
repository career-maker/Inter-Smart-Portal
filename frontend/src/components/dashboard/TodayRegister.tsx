"use client";

import Link from "next/link";
import { RoyalAvatar } from "@/components/ui/RoyalAvatar";

interface Person { id: number; name: string; designation?: string; profile_photo_path?: string | null; team?: { name: string } | string | null }
interface Props {
  kpis: any;
  onOpenList: (title: string, list: any[]) => void;
}

const STATES = [
  { key: "in", label: "In the office", title: "Essl Entries Today", list: "present_today_list", count: "present_today" },
  { key: "home", label: "At home", title: "Working From Home Today", list: "wfh_today_list", count: "wfh_today" },
  { key: "leave", label: "On leave", title: "On Leave Today", list: "on_leave_today_list", count: "on_leave_today" },
] as const;

/** Register theme: today's four figures, and everyone accounted for today as a page of the register, one line per department. */
export function TodayRegister({ kpis, onOpenList }: Props) {
  const total = Number(kpis.total_employees) || 0;
  const inOffice = Number(kpis.present_today) || 0;
  const departments = new Map<string, { person: Person; state: (typeof STATES)[number] }[]>();
  const seen = new Set<number>();
  for (const state of STATES) {
    for (const person of (kpis[state.list] || []) as Person[]) {
      // someone with a door entry and a half-day request is listed once, as in the office
      if (!person?.id || seen.has(person.id)) continue;
      seen.add(person.id);
      const team = (typeof person.team === "string" ? person.team : person.team?.name) || "No department";
      departments.set(team, [...(departments.get(team) || []), { person, state }]);
    }
  }
  const lines = [...departments].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));

  return (
    <section className="today-register" aria-label="Attendance today">
      <div className="tr-figures">
        <button type="button" className="tr-main" onClick={() => onOpenList(STATES[0].title, kpis.present_today_list || [])}>
          <span>In the office</span>
          <strong>{inOffice}<small> / {total}</small></strong>
        </button>
        {STATES.slice(1).map((s) => (
          <button key={s.key} type="button" onClick={() => onOpenList(s.title, kpis[s.list] || [])}>
            <span><i data-state={s.key} />{s.label}</span>
            <strong>{Number(kpis[s.count]) || 0}</strong>
          </button>
        ))}
        <Link href="/employees"><span>Employees</span><strong>{total}</strong></Link>
      </div>
      {total > 0 && (
        <div className="tr-share" aria-hidden="true">
          {STATES.map((s) => <i key={s.key} data-state={s.key} style={{ width: `${Math.min(100, ((Number(kpis[s.count]) || 0) / total) * 100)}%` }} />)}
        </div>
      )}
      {lines.length > 0 && (
        <div className="tr-lines">
          {lines.map(([team, people]) => (
            <div key={team} className="tr-line">
              <p>{team}<b>{people.length}</b></p>
              <ul>
                {people.map(({ person, state }) => (
                  <li key={person.id} data-state={state.key} title={`${person.name}, ${state.label.toLowerCase()}`}>
                    <RoyalAvatar src={person.profile_photo_path} name={person.name} userId={person.id} showCrownBadge={false} className="h-9 w-9" textClass="text-xs" />
                    <span className="sr-only">{person.name}, {state.label.toLowerCase()}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
