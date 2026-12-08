"use client";

import React, { useEffect, useState } from "react";
import api from "@/services/api";

interface Team { id: number; name: string }

// One colour per team, by position, so a team keeps its colour in every tab strip.
const PALETTE = ["#2563eb", "#16a34a", "#d97706", "#9333ea", "#dc2626", "#0891b2", "#db2777", "#65a30d", "#4f46e5", "#ea580c"];
export const teamColor = (index: number) => PALETTE[index % PALETTE.length];

let cache: Team[] | null = null;

/** Google-Sheets-style team tabs: one coloured tab per team, the active one is raised with a colour bar. */
export function TeamTabs({
  selectedTeamId,
  onSelectTeam,
  onLoaded,
}: {
  selectedTeamId: number | "all";
  onSelectTeam: (id: number | "all") => void;
  onLoaded?: (teams: Team[]) => void;
}) {
  const [teams, setTeams] = useState<Team[]>(cache || []);

  useEffect(() => {
    if (cache) { onLoaded?.(cache); return; }
    api.get("/teams?all=true")
      .then((res) => {
        const list: Team[] = Array.isArray(res.data) ? res.data : res.data?.data || [];
        cache = list;
        setTeams(list);
        onLoaded?.(list);
      })
      .catch((e) => console.warn("Failed to load teams", e));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const tab = (key: string, label: string, color: string, active: boolean, onClick: () => void) => (
    <button
      key={key}
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      style={{ borderTopColor: color, ...(active ? { backgroundColor: color + "1A" } : {}) }}
      className={`shrink-0 px-4 py-2 max-sm:min-h-11 text-[13px] border-t-4 rounded-t-lg border-x border-b-0 cursor-pointer transition ${
        active
          ? "font-semibold text-slate-900 dark:text-white border-x-slate-300 dark:border-x-slate-600"
          : "text-slate-600 dark:text-slate-400 bg-slate-100/70 dark:bg-slate-800/50 border-x-transparent hover:bg-slate-200/70 dark:hover:bg-slate-700/60"
      }`}
    >
      {label}
    </button>
  );

  return (
    <div role="tablist" aria-label="Teams" className="flex items-end gap-1 overflow-x-auto border-b border-slate-300 dark:border-slate-700 scrollbar-none">
      {teams.map((t, i) => tab(String(t.id), t.name, teamColor(i), selectedTeamId === t.id, () => onSelectTeam(t.id)))}
      {tab("all", "All teams", "#64748b", selectedTeamId === "all", () => onSelectTeam("all"))}
    </div>
  );
}
