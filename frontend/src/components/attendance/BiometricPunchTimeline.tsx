"use client";

import { CheckCircle, LogIn, LogOut, Coffee, AlertCircle } from "lucide-react";

interface RawPunch {
  type: string;
  time: string;
  event_id: number | string;
  is_manual?: boolean;
}

/** Heading for a day's punches: WFH staff clock in by hand in the portal, so their day is not biometric. */
export function punchTimelineText(punches: { is_manual?: boolean }[] = []) {
  const manual = punches.filter((p) => p.is_manual).length;
  if (!manual) return { title: "Biometric Punch Timeline", note: "All biometric punch events in chronological order" };
  if (manual === punches.length) return { title: "Manual Entry Timeline", note: "Clock-ins and clock-outs entered manually in the portal (WFH)" };
  return { title: "Punch Timeline", note: "Biometric punches and manual WFH entries in chronological order" };
}

interface BiometricPunchTimelineProps {
  punches: RawPunch[];
  isCurrentlyWorking: boolean;
}

export function BiometricPunchTimeline({
  punches,
  isCurrentlyWorking,
}: BiometricPunchTimelineProps) {
  const formatTime = (timeStr: string) => {
    try {
      const date = new Date(timeStr);
      return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    } catch {
      return timeStr;
    }
  };

  const getPunchIcon = (type: string) => {
    const typeUpper = type.toUpperCase();
    if (typeUpper === "IN") return <LogIn className="w-4 h-4" />;
    if (typeUpper === "OUT") return <LogOut className="w-4 h-4" />;
    if (typeUpper === "BREAK_START") return <Coffee className="w-4 h-4" />;
    if (typeUpper === "BREAK_END") return <CheckCircle className="w-4 h-4" />;
    return <AlertCircle className="w-4 h-4" />;
  };

  const getPunchColor = (type: string) => {
    const typeUpper = type.toUpperCase();
    if (typeUpper === "IN") return "bg-emerald-50 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800";
    if (typeUpper === "OUT") return "bg-rose-50 text-rose-800 border border-rose-200 dark:bg-rose-950/60 dark:text-rose-200 dark:border-rose-800";
    if (typeUpper === "BREAK_START" || typeUpper === "BREAK_END") return "bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800";
    return "bg-slate-100 text-slate-800 border border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700";
  };

  const getStatusDot = (type: string) => {
    const typeUpper = type.toUpperCase();
    if (typeUpper === "IN") return "bg-emerald-500";
    if (typeUpper === "OUT") return "bg-amber-500";
    if (typeUpper === "BREAK_START") return "bg-sky-500";
    if (typeUpper === "BREAK_END") return "bg-indigo-500";
    return "bg-slate-400";
  };

  const getTypeLabel = (type: string) => {
    const typeUpper = type.toUpperCase();
    if (typeUpper === "IN") return "IN";
    if (typeUpper === "OUT") return "OUT";
    if (typeUpper === "BREAK_START") return "BREAK";
    if (typeUpper === "BREAK_END") return "BACK";
    return type;
  };

  if (punches.length === 0) {
    return (
      <div className="text-center py-4 text-slate-500 dark:text-slate-400">
        No punch records
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Chips wrap instead of shrinking: shrinking made the time overlap the dot. */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-3 pb-2">
        {punches.map((punch, idx) => (
          <div key={punch.event_id} className="flex shrink-0 items-center gap-2 whitespace-nowrap">
            <div className={`flex shrink-0 items-center gap-1.5 px-3 py-2 rounded-lg ${getPunchColor(punch.type)}`}>
              {getPunchIcon(punch.type)}
              <span className="text-xs font-semibold">{getTypeLabel(punch.type)}</span>
              <span className="text-xs font-semibold">{formatTime(punch.time)}</span>
              {punch.is_manual && <span className="text-xs font-medium">Manual</span>}
              <span className={`inline-block h-2.5 w-2.5 rounded-full ${getStatusDot(punch.type)}`} aria-hidden="true" />
            </div>
            {idx < punches.length - 1 && (
              <div className="text-slate-400 dark:text-slate-600">→</div>
            )}
            {idx === punches.length - 1 && isCurrentlyWorking && (
              <div className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-100 text-emerald-800 border border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-700">
                <div className="w-2 h-2 bg-emerald-600 dark:bg-emerald-400 rounded-full animate-pulse"></div>
                <span className="text-xs font-semibold">Working</span>
                
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Summary row for better readability on small screens */}
      <div className="text-xs text-slate-500 dark:text-slate-400 space-y-1 pt-2">
        {punches.length > 0 && (
          <>
            <div>
              First punch: <span className="font-semibold text-slate-900 dark:text-white">{getTypeLabel(punches[0].type)} at {formatTime(punches[0].time)}</span>
            </div>
            {punches.length > 1 && (
              <div>
                Last punch: <span className="font-semibold text-slate-900 dark:text-white">{getTypeLabel(punches[punches.length - 1].type)} at {formatTime(punches[punches.length - 1].time)}</span>
              </div>
            )}
            <div>
              Total punches: <span className="font-semibold text-slate-900 dark:text-white">{punches.length}</span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
