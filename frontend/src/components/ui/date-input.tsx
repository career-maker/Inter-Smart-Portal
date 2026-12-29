"use client";

import { useRef, useState } from "react";
import { CalendarDays } from "lucide-react";
import { Input } from "@/components/ui/input";
import { formatTyped, isoToTyped, typedToIso } from "@/lib/typedDate";
import { cn } from "@/lib/utils";

type Props = Omit<React.ComponentProps<"input">, "type" | "value" | "onChange"> & { value?: string; onChange: (iso: string) => void };

/**
 * A date box typed as DD-MM-YYYY that moves on to the month and the year by itself (the browser's own box stops at the month).
 * Value and onChange use YYYY-MM-DD, "" while the date is not complete. The button opens the browser's calendar.
 */
export function DateInput({ value = "", onChange, onBlur, className, ref, ...props }: Props) {
  const picker = useRef<HTMLInputElement>(null);
  const iso = value.slice(0, 10);
  const [draft, setDraft] = useState<string | null>(null);
  // a date set from outside wins over what was being typed
  const text = draft !== null && typedToIso(draft) === iso ? draft : isoToTyped(iso);

  const check = (el: HTMLInputElement, typed: string) => el.setCustomValidity(typed && !typedToIso(typed) ? "Enter the date as DD-MM-YYYY" : "");

  return (
    <div className="relative">
      <Input
        {...props}
        ref={ref}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder="DD-MM-YYYY"
        maxLength={10}
        value={text}
        className={cn("pr-11 tabular-nums", className)}
        onChange={(e) => {
          const el = e.target, atEnd = el.selectionStart === el.value.length;
          const next = atEnd ? formatTyped(el.value, text) : el.value.replace(/[^\d-]/g, "");
          setDraft(next);
          check(el, next);
          const date = typedToIso(next);
          if (date !== iso) onChange(date);
        }}
        onBlur={(e) => {
          if (typedToIso(text)) setDraft(null);
          onBlur?.(e);
        }}
      />
      <input
        ref={picker} type="date" tabIndex={-1} aria-hidden="true" value={iso}
        className="pointer-events-none absolute right-0 bottom-0 h-px w-11 opacity-0"
        onChange={(e) => {
          setDraft(null);
          (e.target.previousElementSibling as HTMLInputElement | null)?.setCustomValidity?.("");
          onChange(e.target.value);
        }}
      />
      <button
        type="button" aria-label="Open the calendar" onClick={() => picker.current?.showPicker?.()}
        className="absolute inset-y-0 right-0 flex w-11 cursor-pointer items-center justify-center rounded-r-xl text-slate-500 hover:text-slate-900 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-current dark:text-slate-400 dark:hover:text-white"
      >
        <CalendarDays className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}
