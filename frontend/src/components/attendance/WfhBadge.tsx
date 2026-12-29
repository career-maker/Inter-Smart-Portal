import { Laptop } from "lucide-react";

const HALF: Record<string, string> = { "Half-Morning": "WFH (morning)", "Half-Afternoon": "WFH (afternoon)" };

/** Marks a person or day with an approved work from home request; shows nothing without one. */
export function WfhBadge({ type }: { type?: string | null }) {
  if (!type) return null;
  return (
    <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-semibold text-blue-700 dark:bg-blue-950/40 dark:text-blue-300">
      <Laptop className="h-3 w-3" aria-hidden="true" />
      {HALF[type] ?? "WFH"}
    </span>
  );
}
