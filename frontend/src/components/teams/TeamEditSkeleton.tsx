const Bar = ({ className }: { className: string }) => <div className={`rounded bg-slate-200 dark:bg-slate-700 ${className}`} />;

/** Placeholder with the shape of the department edit page. */
export function TeamEditSkeleton() {
  return (
    <div role="status" aria-label="Loading department" className="space-y-6 motion-safe:animate-pulse">
      <div className="flex items-center gap-4">
        <Bar className="h-9 w-9" />
        <div className="space-y-2">
          <Bar className="h-7 w-64 max-w-[60vw]" />
          <Bar className="h-4 w-36" />
        </div>
      </div>
      <Bar className="h-10 w-72 max-w-full" />
      <div className="mx-auto max-w-2xl space-y-6 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-700 dark:bg-slate-800">
        <Bar className="h-5 w-44" />
        {["h-10", "h-24", "h-10", "h-32"].map((h, i) => (
          <div key={i} className="space-y-2">
            <Bar className="h-4 w-28" />
            <Bar className={`w-full ${h}`} />
          </div>
        ))}
        <div className="flex justify-end gap-4">
          <Bar className="h-9 w-20" />
          <Bar className="h-9 w-28" />
        </div>
      </div>
    </div>
  );
}
