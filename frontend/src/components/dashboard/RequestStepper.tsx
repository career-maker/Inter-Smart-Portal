"use client";

// From Uiverse.io by PriyanshuGupta28 - https://uiverse.io/PriyanshuGupta28/orange-newt-23
// MIT License, Copyright (c) PriyanshuGupta28 (Priyanshu Gupta)

import { useState, type CSSProperties } from "react";
import Link from "next/link";
import { format, parseISO } from "date-fns";
import { ArrowLeft, ArrowRight, Check, X } from "lucide-react";
import s from "./RequestStepper.module.css";

type StepState = "completed" | "active" | "pending" | "rejected";
export interface MyRequest {
  id: string;
  title: string;
  start_date: string;
  end_date: string;
  steps: { title: string; state: StepState; at: string | null; detail: string | null }[];
}

const STATUS: Record<StepState, string> = { completed: "Completed", active: "In Progress", pending: "Pending", rejected: "Rejected" };
const day = (d: string) => format(parseISO(d.slice(0, 10)), "MMM d");

/** Where the person's own leave and WFH requests stand. Previous and Next go through the requests. */
export function RequestStepper({ requests }: { requests: MyRequest[] }) {
  const [index, setIndex] = useState(0);
  const at = Math.min(index, requests.length - 1);
  const request = requests[at];

  return (
    <section aria-label="My requests" className={`wave-card rounded-md border border-slate-200 bg-white dark:border-slate-700/60 dark:bg-slate-800 ${s.box}`}>
      <div className={s.head}>
        <h2 className="text-base font-semibold text-slate-900 dark:text-white">My requests</h2>
        {request && <span className="whitespace-nowrap text-xs text-slate-500 dark:text-slate-400">{at + 1} of {requests.length}</span>}
      </div>
      {!request ? (
        <p className="text-sm text-slate-600 dark:text-slate-300">
          No leave or WFH requests yet. Their approval steps will show here.{" "}
          <Link href="/leaves/apply" className="font-medium text-slate-900 underline dark:text-white">Apply for leave</Link>
        </p>
      ) : (
        <>
          <p aria-live="polite" className="mb-6 text-sm text-slate-600 dark:text-slate-300">
            <strong className="font-semibold text-slate-900 dark:text-white">{request.title}</strong>, {day(request.start_date)}
            {request.end_date.slice(0, 10) !== request.start_date.slice(0, 10) && ` to ${day(request.end_date)}`}
          </p>
          <ol key={request.id} className={s.steps}>
            {request.steps.map((step, i) => (
              <li key={step.title} className={`${s.step} ${s[step.state]}`} style={{ "--i": i } as CSSProperties}>
                <div className={s.circle} aria-hidden="true">
                  {step.state === "completed" ? <Check size={18} strokeWidth={2.5} /> : step.state === "rejected" ? <X size={18} strokeWidth={2.5} /> : i + 1}
                </div>
                {i < request.steps.length - 1 && <div className={s.line} />}
                <div className={s.content}>
                  <div className={s.title}>{step.title}</div>
                  <div className={s.status}>{STATUS[step.state]}</div>
                  {(step.at || step.detail) && <div className={s.time}>{step.at ? format(parseISO(step.at), "MMM d, hh:mm a") : step.detail}</div>}
                </div>
              </li>
            ))}
          </ol>
          {requests.length > 1 && (
            <div className={s.controls}>
              <button type="button" className={s.button} disabled={at === 0} onClick={() => setIndex(at - 1)}>
                <ArrowLeft size={16} aria-hidden="true" /> Previous
              </button>
              <button type="button" className={`${s.button} ${s.primary}`} disabled={at === requests.length - 1} onClick={() => setIndex(at + 1)}>
                Next <ArrowRight size={16} aria-hidden="true" />
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
