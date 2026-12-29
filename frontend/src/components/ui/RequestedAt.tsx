const IST = { timeZone: "Asia/Kolkata" } as const;

/** Date and time a request was sent, in office time, for the approval tables. */
export function RequestedAt({ value }: { value?: string | null }) {
  const at = value ? new Date(value) : null;
  if (!at || Number.isNaN(at.getTime())) return <span className="text-xs text-slate-400">—</span>;
  return (
    <time dateTime={at.toISOString()} className="block text-xs leading-4 text-slate-800 dark:text-slate-200">
      <span className="block whitespace-nowrap font-medium">{at.toLocaleDateString("en-GB", { ...IST, day: "numeric", month: "short", year: "numeric" })}</span>
      <span className="block whitespace-nowrap text-slate-500 dark:text-slate-400">{at.toLocaleTimeString("en-US", { ...IST, hour: "numeric", minute: "2-digit" })}</span>
    </time>
  );
}
