import type { DayGroup } from "@/lib/dayStatus";

export type DayChoice = "all" | Exclude<DayGroup, "other">;
const CHOICES: [DayChoice, string][] = [["all", "All"], ["present", "Present"], ["wfh", "WFH"], ["absent", "Absent"], ["leave", "On leave"]];

/** Buttons that narrow a list of people to one kind of day, each with its number of people. */
export function DayFilter({ groups, value, onChange, label }: { groups: DayGroup[]; value: DayChoice; onChange: (v: DayChoice) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="flex w-fit max-w-full flex-wrap gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1 text-sm font-medium dark:border-slate-700 dark:bg-slate-900">
      {CHOICES.map(([id, text]) => (
        <button
          key={id}
          type="button"
          aria-pressed={value === id}
          onClick={() => onChange(id)}
          className={`cursor-pointer rounded-lg px-3.5 py-1.5 transition-colors ${value === id ? "bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white" : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"}`}
        >
          {text} <span className="tabular-nums opacity-70">{id === "all" ? groups.length : groups.filter((g) => g === id).length}</span>
        </button>
      ))}
    </div>
  );
}
