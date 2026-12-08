"use client";

import { PriorityLegend, TaskPrioritySelect, TaskStatusSelect } from "@/components/project-management/priorityPalette";
import React, { useState, useMemo, useRef, useLayoutEffect } from "react";
import Link from "next/link";
import api from "@/services/api";
import { format, parseISO } from "date-fns";
import {
  FolderKanban,
  AlertTriangle,
  ChevronRight,
  ExternalLink,
  Copy,
  Clock,
  CheckCircle2,
  Calendar,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  GripVertical,
  Pencil,
  Trash2,
  Palette,
} from "lucide-react";
import {
  ProjectTask,
  TaskStatus,
  TaskPriority,
  TASK_STATUSES,
  TASK_PRIORITIES,
} from "@/types/pm";
import { TaskStatusBadge } from "@/components/project-management/TaskStatusBadge";
import { TaskPriorityBadge } from "@/components/project-management/TaskPriorityBadge";
import { getTaskOverdueInfo } from "@/utils/taskOverdue";

export type SortField =
  | "project"
  | "priority"
  | "task"
  | "assignees"
  | "pc"
  | "status"
  | "start_date"
  | "due_date"
  | "achieved"
  | "comments"
  | "dev"
  | "sprint";

export type SortDirection = "asc" | "desc";

const PRIORITY_WEIGHTS: Record<string, number> = {
  Critical: 4,
  High: 3,
  Medium: 2,
  Low: 1,
};

const STATUS_WEIGHTS: Record<string, number> = {
  "Yet to Start": 1,
  "Being Developed": 2,
  "Ready for QA": 3,
  "Assigned to QA": 4,
  "In Progress": 5,
  "On Hold": 6,
  "Forecast": 7,
  "Completed": 8,
  "Rejected": 9,
  "Cancelled": 10,
};

export function getTaskStatusClass(status: TaskStatus | string): string {
  switch (status) {
    case "Yet to Start":
      return "task-status-yet-to-start !bg-slate-100 !text-slate-700 !border-slate-300 dark:!bg-slate-800 dark:!text-slate-300 dark:!border-slate-600";
    case "Being Developed":
      return "task-status-being-developed !bg-indigo-100 !text-indigo-800 !border-indigo-300 dark:!bg-indigo-950/70 dark:!text-indigo-300 dark:!border-indigo-700";
    case "Ready for QA":
      return "task-status-ready-for-qa !bg-amber-100 !text-amber-800 !border-amber-300 dark:!bg-amber-950/70 dark:!text-amber-300 dark:!border-amber-700";
    case "Assigned to QA":
      return "task-status-assigned-to-qa !bg-purple-100 !text-purple-800 !border-purple-300 dark:!bg-purple-950/70 dark:!text-purple-300 dark:!border-purple-700";
    case "In Progress":
      return "task-status-in-progress !bg-blue-100 !text-blue-800 !border-blue-300 dark:!bg-blue-950/70 dark:!text-blue-300 dark:!border-blue-700";
    case "On Hold":
      return "task-status-on-hold !bg-rose-100 !text-rose-800 !border-rose-300 dark:!bg-rose-950/70 dark:!text-rose-300 dark:!border-rose-700";
    case "Completed":
      return "task-status-completed !bg-emerald-100 !text-emerald-800 !border-emerald-300 dark:!bg-emerald-950/70 dark:!text-emerald-300 dark:!border-emerald-700";
    case "Forecast":
      return "task-status-forecast !bg-cyan-100 !text-cyan-800 !border-cyan-300 dark:!bg-cyan-950/70 dark:!text-cyan-300 dark:!border-cyan-700";
    case "Rejected":
      return "task-status-rejected !bg-red-100 !text-red-800 !border-red-300 dark:!bg-red-950/70 dark:!text-red-300 dark:!border-red-700";
    case "Cancelled":
      return "task-status-cancelled !bg-zinc-100 !text-zinc-600 !border-zinc-300 dark:!bg-zinc-800 dark:!text-zinc-400 dark:!border-zinc-700";
    default:
      return "task-status-yet-to-start !bg-slate-100 !text-slate-700 !border-slate-300 dark:!bg-slate-800 dark:!text-slate-300 dark:!border-slate-600";
  }
}

export function getTaskPriorityClass(priority: TaskPriority | string): string {
  switch (priority) {
    case "Critical":
      return "task-priority-critical font-semibold";
    case "High":
      return "task-priority-high font-semibold";
    case "Medium":
      return "task-priority-medium font-semibold";
    case "Low":
    default:
      return "task-priority-low font-semibold";
  }
}

const ROW_ORDER_KEY = "pm_task_row_order";

const HEADER_COLORS_KEY = "pm_task_header_colors";

/** Soft default header colours; each table gets a stable one from its key, so neighbouring tables differ. */
const DEFAULT_HEADER_COLORS = ["#bfdbfe", "#bbf7d0", "#fde68a", "#fbcfe8", "#ddd6fe", "#fed7aa", "#a5f3fc", "#fecaca", "#d9f99d", "#e9d5ff"];
function defaultHeaderColor(key: string): string | null {
  if (key === "default") return null; // tables without a key keep the theme colour
  const num = /(\d+)$/.exec(key);
  let h = num ? Number(num[1]) : 0;
  if (!num) for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return DEFAULT_HEADER_COLORS[h % DEFAULT_HEADER_COLORS.length];
}

/** Header colour of one table (by key): the user's pick, else its default. Remembered in this browser. */
function useHeaderColor(tableKey: string): [string | null, (c: string | null) => void] {
  const [color, setColor] = useState<string | null>(null);
  const read = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(HEADER_COLORS_KEY) || "{}") || {}; } catch { return {}; } };
  React.useEffect(() => { setColor(read()[tableKey] ?? null); }, [tableKey]);
  const set = (c: string | null) => {
    const all = read();
    if (c) all[tableKey] = c; else delete all[tableKey];
    try { localStorage.setItem(HEADER_COLORS_KEY, JSON.stringify(all)); } catch { /* storage unavailable */ }
    setColor(c);
  };
  return [color ?? defaultHeaderColor(tableKey), set];
}

const COL_WIDTHS_KEY = "pm_task_col_widths";
const MIN_COL_W = 48;
/** Starting width (px) of each column; the last column of a table stays flexible and takes the leftover space. */
const DEFAULT_COL_W: Record<string, number> = {
  chev: 32, project: 170, priority: 108, task: 210, assignees: 150, pc: 100, status: 160,
  start_date: 124, due_date: 124, achieved: 124, comments: 170, dev: 64, sprint: 100, actions: 150,
};

/** Column widths of one table (by key), set by dragging header borders. Remembered in this browser; each table is independent. */
function useColWidths(tableKey: string) {
  const [widths, setWidths] = useState<Record<string, number>>({});
  const read = (): Record<string, Record<string, number>> => { try { return JSON.parse(localStorage.getItem(COL_WIDTHS_KEY) || "{}") || {}; } catch { return {}; } };
  React.useEffect(() => { setWidths(read()[tableKey] ?? {}); }, [tableKey]);
  const save = (next: Record<string, number>) => {
    const all = read();
    if (Object.keys(next).length) all[tableKey] = next; else delete all[tableKey];
    try { localStorage.setItem(COL_WIDTHS_KEY, JSON.stringify(all)); } catch { /* storage unavailable */ }
  };
  const setWidth = (key: string, w: number) => setWidths((cur) => { const next = { ...cur, [key]: w }; save(next); return next; });
  const resetWidth = (key: string) => setWidths((cur) => { const next = { ...cur }; delete next[key]; save(next); return next; });
  return { widths, setWidth, resetWidth };
}

/** Black or white, whichever has the higher contrast ratio on the chosen background. */
function readableOn(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const lin = (v: number) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  const L = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return (L + 0.05) / 0.05 > 1.05 / (L + 0.05) ? "#000000" : "#ffffff";
}

/** Highlighted one-line update. Short text sits still; long text scrolls as a marquee inside its box (pauses on hover), so the column never grows. */
function UpdatesMarquee({ text }: { text: string }) {
  const box = useRef<HTMLDivElement>(null);
  const run = useRef<HTMLSpanElement>(null);
  const [overflow, setOverflow] = useState(false);
  useLayoutEffect(() => {
    const measure = () => { if (box.current && run.current) setOverflow(run.current.scrollWidth > box.current.clientWidth - 12); };
    measure();
    const ro = new ResizeObserver(measure);
    if (box.current) ro.observe(box.current);
    return () => ro.disconnect();
  }, [text]);
  return (
    <div ref={box} title={text} className="pm-marquee mt-1 overflow-hidden whitespace-nowrap rounded bg-amber-100 px-1.5 py-px text-[10px] font-medium leading-[14px] text-amber-900 dark:bg-amber-900/40 dark:text-amber-100">
      <span ref={run} className="invisible absolute h-0 overflow-hidden whitespace-nowrap" aria-hidden="true">{text}</span>
      {overflow ? (
        <span className="pm-marquee-track inline-block" style={{ animationDuration: `${Math.max(8, text.length * 0.25)}s` }}>
          <span className="pr-8">{text}</span><span className="pr-8" aria-hidden="true">{text}</span>
        </span>
      ) : (
        <span className="inline-block">{text}</span>
      )}
    </div>
  );
}

/** Pencil in the task cell; opens a small form for the task name and sub phase. */
function TaskCellEditor({ task, onSave }: { task: ProjectTask; onSave: (patch: { title: string; sub_phase_id: number | null }) => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(task.title);
  const [phase, setPhase] = useState<string>(task.sub_phase_id ? String(task.sub_phase_id) : "");
  const [phases, setPhases] = useState<{ id: number; name: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const start = () => {
    setTitle(task.title);
    setPhase(task.sub_phase_id ? String(task.sub_phase_id) : "");
    setErr(null);
    setEditing(true);
    api.get(`/project-tasks/${task.id}/phases`).then((r) => setPhases(r.data.data || [])).catch(() => setPhases([]));
  };
  const save = async () => {
    if (!title.trim()) { setErr("Name is required."); return; }
    setBusy(true);
    try {
      await onSave({ title: title.trim(), sub_phase_id: phase === "" ? null : Number(phase) });
      setEditing(false);
    } catch (e: any) {
      setErr(e?.response?.data?.message || "Could not save.");
    } finally {
      setBusy(false);
    }
  };

  if (!editing) {
    return (
      <button type="button" onClick={start} className="ml-1 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 cursor-pointer" title="Edit task name and sub phase" aria-label={`Edit ${task.title}`}>
        <Pencil className="h-3 w-3" />
      </button>
    );
  }
  return (
    <div className="mt-1 w-[230px] max-w-full space-y-1.5 rounded-lg border border-slate-200 bg-white p-2 shadow-sm dark:border-slate-700 dark:bg-slate-900" onKeyDown={(e) => { if (e.key === "Escape") setEditing(false); if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") { e.preventDefault(); void save(); } }}>
      <input autoFocus value={title} maxLength={255} onChange={(e) => setTitle(e.target.value)} aria-label="Task name" className="w-full rounded-md border border-slate-200 px-2 py-1 text-xs text-slate-800 focus:border-[#00806E] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100" />
      <select value={phase} onChange={(e) => setPhase(e.target.value)} aria-label="Sub phase" className="w-full rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-800 focus:border-[#00806E] focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100">
        <option value="">No sub phase</option>
        {phases.map((ph) => <option key={ph.id} value={ph.id}>{ph.name}</option>)}
      </select>
      {err && <p className="text-[11px] text-red-600">{err}</p>}
      <div className="flex justify-end gap-1.5">
        <button type="button" onClick={() => setEditing(false)} className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] text-slate-700 hover:bg-slate-50 cursor-pointer">Cancel</button>
        <button type="button" disabled={busy} onClick={() => void save()} className="rounded-md bg-[#00806E] px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-[#006B5C] disabled:opacity-60 cursor-pointer">{busy ? "Saving" : "Save"}</button>
      </div>
    </div>
  );
}

interface TaskTrackerTableProps {
  tasks: ProjectTask[];
  canEdit: boolean;
  onStatusChange?: (taskId: number, newStatus: TaskStatus) => Promise<void>;
  onPriorityChange?: (taskId: number, newPriority: TaskPriority) => Promise<void>;
  onDateChange?: (taskId: number, field: "start_date" | "due_date" | "actual_completion_date", newDate: string | null) => Promise<void>;
  onDuplicateTask?: (task: ProjectTask) => void;
  onDeleteTask?: (task: ProjectTask) => void;
  /** Save the Updates text edited in the expanded row. */
  onUpdatesChange?: (taskId: number, text: string) => Promise<void> | void;
  /** Save the task name and sub phase edited in the table cell (planning fields: the server decides who may). */
  onTaskEdit?: (taskId: number, patch: { title: string; sub_phase_id: number | null }) => Promise<void>;
  updatingTaskId?: number | null;
  showAssigneesCol?: boolean;
  emptyMessage?: string;
  pageSize?: number;
  /** Start/End dates stay read-only (assignees may only edit execution fields). */
  planningLocked?: boolean;
  /** Essential columns only (no PC, Start, Achieved, Comments, Dev, Sprint): fits the width without side scrolling. */
  slim?: boolean;
  /** Skip the priority colour key (the page shows it once). */
  hideLegend?: boolean;
  /** Identifies this table so its header colour is remembered on its own. */
  colorKey?: string;
  /** Tint each row by its project (same project, same light colour). */
  projectRowColors?: boolean;
  /** Open the task in the side panel instead of the full page. */
  onOpenTask?: (task: ProjectTask) => void;
}

function formatDateDisplay(dateStr?: string | null): string {
  if (!dateStr || typeof dateStr !== "string") return "—";
  try {
    const clean = dateStr.split("T")[0];
    const parsed = parseISO(clean);
    if (isNaN(parsed.getTime())) return dateStr;
    return format(parsed, "dd MMM yyyy");
  } catch {
    return String(dateStr);
  }
}

function toDateInputValue(dateStr?: string | null): string {
  if (!dateStr || typeof dateStr !== "string") return "";
  try {
    return dateStr.split("T")[0];
  } catch {
    return "";
  }
}

function TableDateCell({
  value,
  field,
  taskId,
  disabled,
  onDateChange,
  isOverdue = false,
  isCompleted = false,
  emptyPlaceholder = "—",
}: {
  value: string | null | undefined;
  field: "start_date" | "due_date" | "actual_completion_date";
  taskId: number;
  disabled?: boolean;
  onDateChange?: (taskId: number, field: "start_date" | "due_date" | "actual_completion_date", newDate: string | null) => Promise<void>;
  isOverdue?: boolean;
  isCompleted?: boolean;
  emptyPlaceholder?: string;
}) {
  const inputRef = React.useRef<HTMLInputElement>(null);

  const openPicker = () => {
    if (disabled || !onDateChange) return;
    if (inputRef.current) {
      try {
        if ("showPicker" in HTMLInputElement.prototype) {
          inputRef.current.showPicker();
        } else {
          inputRef.current.focus();
        }
      } catch {
        inputRef.current.focus();
      }
    }
  };

  if (!onDateChange) {
    if (isCompleted) {
      return (
        <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium">
          <CheckCircle2 className="w-2.5 h-2.5" />
          <span>{formatDateDisplay(value)}</span>
        </span>
      );
    }
    return (
      <div className="flex items-center gap-1">
        <span className={isOverdue ? "text-rose-600 dark:text-rose-400 font-semibold" : ""}>
          {value ? formatDateDisplay(value) : emptyPlaceholder}
        </span>
        {isOverdue && <Clock className="w-2.5 h-2.5 text-rose-500 shrink-0" />}
      </div>
    );
  }

  return (
    <div
      onClick={openPicker}
      className="relative group/date inline-flex items-center gap-1 cursor-pointer hover:text-purple-600 dark:hover:text-purple-400 py-0.5 px-1 rounded hover:bg-purple-50 dark:hover:bg-purple-950/40 transition select-none"
      title="Click to open calendar date picker"
    >
      <input
        ref={inputRef}
        type="date"
        aria-label={`${String(field).replace(/_/g, " ")} for task ${taskId}`}
        value={toDateInputValue(value)}
        disabled={disabled}
        onChange={(e) => {
          onDateChange(taskId, field, e.target.value || null);
        }}
        onClick={(e) => {
          e.stopPropagation();
          try {
            if ("showPicker" in HTMLInputElement.prototype) {
              e.currentTarget.showPicker();
            }
          } catch {}
        }}
        className="absolute inset-0 opacity-0 cursor-pointer w-full h-full z-10"
      />
      {isCompleted ? (
        <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium group-hover/date:underline">
          <CheckCircle2 className="w-2.5 h-2.5" />
          <span>{formatDateDisplay(value)}</span>
        </span>
      ) : (
        <span className={isOverdue ? "text-rose-600 dark:text-rose-400 font-semibold group-hover/date:underline" : "group-hover/date:underline"}>
          {value ? formatDateDisplay(value) : <span className="text-slate-400 font-normal">{emptyPlaceholder}</span>}
        </span>
      )}
      {isOverdue ? (
        <Clock className="w-2.5 h-2.5 text-rose-500 shrink-0" />
      ) : (
        <Calendar className="w-2.5 h-2.5 text-slate-400 opacity-60 group-hover/date:opacity-100 group-hover/date:text-purple-600 transition-opacity shrink-0" />
      )}
    </div>
  );
}

export function TaskTrackerTable({
  tasks,
  canEdit,
  onStatusChange,
  onPriorityChange,
  onDateChange,
  onDuplicateTask,
  onDeleteTask,
  onUpdatesChange,
  onTaskEdit,
  updatingTaskId,
  showAssigneesCol = false,
  emptyMessage = "No tasks found in this section.",
  pageSize = 20,
  planningLocked = false,
  slim = false,
  hideLegend = false,
  colorKey = "default",
  projectRowColors = false,
  onOpenTask,
}: TaskTrackerTableProps) {
  const [activeCommentPopover, setActiveCommentPopover] = useState<number | null>(null);
  const [tablePage, setTablePage] = useState<number>(1);
  const [open, setOpen] = useState<Set<number>>(new Set());
  const toggleOpen = (id: number) => setOpen((o) => { const n = new Set(o); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const [sortField, setSortField] = useState<SortField | null>(null);
  const [headerColor, setHeaderColor] = useHeaderColor(colorKey);
  const { widths, setWidth, resetWidth } = useColWidths(colorKey);
  const cols = [
    slim && "chev", "project", "priority", "task", showAssigneesCol && "assignees", !slim && "pc", "status",
    "start_date", "due_date", "achieved", !slim && "comments", !slim && "dev", !slim && "sprint", canEdit && "actions",
  ].filter(Boolean) as string[];
  const lastCol = cols[cols.length - 1];
  const colW = (k: string) => widths[k] ?? DEFAULT_COL_W[k];
  const tableMinWidth = cols.reduce((sum, k) => sum + colW(k), 0);
  const startResize = (e: React.PointerEvent<HTMLSpanElement>, key: string) => {
    e.preventDefault();
    e.stopPropagation();
    const handle = e.currentTarget;
    const startX = e.clientX;
    const startW = (handle.parentElement as HTMLElement).getBoundingClientRect().width;
    handle.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => setWidth(key, Math.max(MIN_COL_W, Math.round(startW + ev.clientX - startX)));
    const up = () => { handle.removeEventListener("pointermove", move); handle.removeEventListener("pointerup", up); handle.removeEventListener("pointercancel", up); };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", up);
  };
  // Row order is remembered in this browser (task ids); ids not in the list keep server order after the known ones.
  const [rowOrder, setRowOrder] = useState<number[]>([]);
  const [dragId, setDragId] = useState<number | null>(null);
  React.useEffect(() => {
    try { setRowOrder(JSON.parse(localStorage.getItem(ROW_ORDER_KEY) || "[]")); } catch { /* storage unavailable */ }
  }, []);
  const [sortDirection, setSortDirection] = useState<SortDirection>("asc");

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      if (sortDirection === "asc") {
        setSortDirection("desc");
      } else {
        setSortField(null);
        setSortDirection("asc");
      }
    } else {
      setSortField(field);
      setSortDirection("asc");
    }
    setTablePage(1);
  };

  const sortedTasks = useMemo(() => {
    if (!sortField) {
      if (rowOrder.length === 0) return tasks;
      const rank = new Map(rowOrder.map((id, i) => [id, i]));
      return [...tasks].sort((a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity) || 0);
    }

    const getFieldValue = (t: ProjectTask, field: SortField): string | number => {
      switch (field) {
        case "project":
          return (t.project?.name || "").toLowerCase();
        case "priority":
          return PRIORITY_WEIGHTS[t.priority] || 0;
        case "task":
          return (t.title || "").toLowerCase();
        case "assignees":
          if (t.assignees && t.assignees.length > 0) {
            const first = t.assignees[0];
            return `${first.first_name || ""} ${first.last_name || ""}`.trim().toLowerCase();
          }
          return (t.old_assignee_name || "").toLowerCase();
        case "pc": {
          const coord = t.coordinator || t.project?.coordinator;
          if (coord) {
            return `${coord.first_name || ""} ${coord.last_name || ""}`.trim().toLowerCase();
          }
          return "";
        }
        case "status":
          return STATUS_WEIGHTS[t.status] || (t.status || "").toLowerCase();
        case "start_date":
          return t.start_date ? new Date(t.start_date).getTime() : 0;
        case "due_date":
          return t.due_date ? new Date(t.due_date).getTime() : 0;
        case "achieved": {
          const d = t.actual_completion_date || (t.status === "Completed" ? t.updated_at : null);
          return d ? new Date(d).getTime() : 0;
        }
        case "comments":
          return (t.current_updates || t.description || "").toLowerCase();
        case "dev":
          return Number(t.deviation || 0);
        case "sprint":
          return (t.sprint || "").toLowerCase();
        default:
          return "";
      }
    };

    const copy = [...tasks];
    copy.sort((a, b) => {
      const valA = getFieldValue(a, sortField);
      const valB = getFieldValue(b, sortField);

      if (typeof valA === "number" && typeof valB === "number") {
        if (valA === 0 && valB !== 0) return 1;
        if (valB === 0 && valA !== 0) return -1;
        return sortDirection === "asc" ? valA - valB : valB - valA;
      }

      const strA = String(valA);
      const strB = String(valB);
      if (!strA && strB) return 1;
      if (!strB && strA) return -1;

      const cmp = strA.localeCompare(strB, undefined, { numeric: true, sensitivity: "base" });
      return sortDirection === "asc" ? cmp : -cmp;
    });

    return copy;
  }, [tasks, sortField, sortDirection, rowOrder]);

  const canReorder = canEdit && !sortField;
  const moveRow = (fromId: number, toId: number) => {
    if (fromId === toId) return;
    const ids = sortedTasks.map((t) => t.id);
    const from = ids.indexOf(fromId);
    const to = ids.indexOf(toId);
    if (from < 0 || to < 0) return;
    ids.splice(to, 0, ids.splice(from, 1)[0]);
    const inTable = new Set(ids);
    const next = [...ids, ...rowOrder.filter((id) => !inTable.has(id))];
    setRowOrder(next);
    try { localStorage.setItem(ROW_ORDER_KEY, JSON.stringify(next)); } catch { /* storage unavailable */ }
  };

  // Light tint per project, in order of first appearance; alpha keeps it readable in light and dark mode.
  const projectTint = useMemo(() => {
    const m = new Map<string, string>();
    if (!projectRowColors) return m;
    sortedTasks.forEach((t) => {
      const k = String(t.project?.id ?? t.project?.name ?? `t${t.id}`);
      if (!m.has(k)) m.set(k, `hsl(${(m.size * 47) % 360} 75% 55% / 0.13)`);
    });
    return m;
  }, [sortedTasks, projectRowColors]);

  const perPage = pageSize;
  const totalPages = Math.ceil(sortedTasks.length / perPage);
  const visibleTasks = sortedTasks.slice((tablePage - 1) * perPage, tablePage * perPage);

  React.useEffect(() => {
    if (tablePage > totalPages && totalPages > 0) {
      setTablePage(1);
    }
  }, [sortedTasks.length, totalPages, tablePage]);

  if (!tasks || tasks.length === 0) {
    return (
      <div className="py-6 px-4 text-center text-xs text-slate-400 dark:text-slate-500 italic">
        {emptyMessage}
      </div>
    );
  }

  const renderSortHeader = (
    field: SortField,
    label: string,
    align: "left" | "center" | "right" = "left",
    extraClass = ""
  ) => {
    const isActive = sortField === field;
    return (
      <th
        onClick={() => handleSort(field)}
        style={{
          fontFamily: 'Inter, sans-serif',
          fontStyle: "normal",
          fontWeight: 600,
          fontSize: "12px",
          lineHeight: "18px",
        }}
        className={`relative py-2.5 px-2.5 border-r border-slate-200/80 dark:border-slate-800 cursor-pointer select-none transition-colors hover:bg-slate-100/90 dark:hover:bg-slate-800/80 group/th task-col-title ${
          isActive
            ? "text-purple-700 dark:text-purple-300 bg-purple-50/70 dark:bg-purple-950/30 font-bold"
            : "text-slate-800 dark:!text-slate-200"
        } ${extraClass}`}
        title={`Sort by ${label} (${
          isActive
            ? sortDirection === "asc"
              ? "Ascending - click for Descending"
              : "Descending - click to clear"
            : "click to sort"
        })`}
      >
        <div
          className={`flex items-center gap-1.5 ${align === "center" ? "relative" : ""} ${
            align === "center"
              ? "justify-center"
              : align === "right"
              ? "justify-end"
              : "justify-start"
          }`}
        >
          <span>{label}</span>
          <span className={`inline-flex shrink-0 ${align === "center" ? "absolute right-1" : ""}`}>
            {isActive ? (
              sortDirection === "asc" ? (
                <ArrowUp className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400 stroke-[2.5]" />
              ) : (
                <ArrowDown className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400 stroke-[2.5]" />
              )
            ) : (
              <ArrowUpDown className="w-3 h-3 text-slate-400/50 group-hover/th:text-slate-600 dark:group-hover/th:text-slate-300 transition-colors" />
            )}
          </span>
        </div>
        {field !== lastCol && (
          <span
            aria-label={`Resize ${label} column (double-click to reset)`}
            onPointerDown={(e) => startResize(e, field)}
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => { e.stopPropagation(); resetWidth(field); }}
            className="absolute right-0 top-0 z-10 h-full w-2 cursor-col-resize touch-none bg-transparent"
          />
        )}
      </th>
    );
  };

  return (
    <div className="w-full flex flex-col gap-2">
      {!hideLegend && <PriorityLegend />}
      <div className="w-full overflow-x-auto table-scrollbar [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <table data-no-cards className="w-full text-left border-collapse task-tracker-table" style={{ tableLayout: "fixed", minWidth: tableMinWidth }}>
          <colgroup>
            {cols.map((k) => <col key={k} style={k === lastCol ? undefined : { width: colW(k) }} />)}
          </colgroup>
          <thead>
            <tr
              className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-800/50 whitespace-nowrap task-table-header"
              data-custom={headerColor ? "" : undefined}
              style={headerColor ? ({ backgroundColor: headerColor, "--pm-th-fg": readableOn(headerColor), "--t-thead-bg": headerColor } as React.CSSProperties) : undefined}
            >
              {slim && <th className="w-8" aria-label="Details" />}
              {renderSortHeader("project", "PROJECT", "left", "px-3")}
              {renderSortHeader("priority", "PTY", "center")}
              {renderSortHeader("task", "SUB PHASE / TASK", "left", "px-3")}
              {showAssigneesCol && renderSortHeader("assignees", "ASSIGNEES", "left", "px-3")}
              {!slim && renderSortHeader("pc", "PC", "left")}
              {renderSortHeader("status", "STATUS", "left")}
              {renderSortHeader("start_date", "START", "left")}
              {renderSortHeader("due_date", "END", "left")}
              {renderSortHeader("achieved", "ACTUAL END", "left")}
              {!slim && renderSortHeader("comments", "COMMENTS", "left")}
              {!slim && renderSortHeader("dev", "DEV", "center")}
              {!slim && renderSortHeader("sprint", "SPRINT", "left")}
              {canEdit && (
                <th
                  style={{
                    fontFamily: 'Inter, sans-serif',
                    fontStyle: "normal",
                    fontWeight: 600,
                    fontSize: "12px",
                    lineHeight: "18px",
                  }}
                  className="py-2.5 px-3 text-right text-slate-800 dark:!text-slate-200 task-col-title"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <label className="inline-flex cursor-pointer items-center gap-1 normal-case" title="Choose this table's header colour">
                      <Palette className="h-3.5 w-3.5" aria-hidden="true" />
                      <input
                        type="color"
                        value={headerColor || "#f8fafc"}
                        onChange={(e) => setHeaderColor(e.target.value)}
                        aria-label="Task table header colour"
                        className="h-4 w-4 cursor-pointer rounded border border-slate-300 bg-transparent p-0"
                      />
                    </label>
                    {headerColor && headerColor !== defaultHeaderColor(colorKey) && (
                      <button type="button" onClick={() => setHeaderColor(null)} className="text-[10px] font-normal normal-case underline cursor-pointer" title="Back to the default header colour" aria-label="Reset header colour">Reset</button>
                    )}
                    ACTIONS
                  </span>
                </th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
            {visibleTasks.map((task) => {
              const overdueInfo = getTaskOverdueInfo(task.due_date, task.status, task.actual_completion_date);
              const coord = task.coordinator || task.project?.coordinator;
              const pcName = coord
                ? `${coord.first_name || ""} ${coord.last_name || ""}`.trim() || "PC"
                : "—";

              const achievedDateStr = task.actual_completion_date || (task.status === "Completed" ? task.updated_at : null);

              return (
                <React.Fragment key={task.id}>
                <tr
                  style={projectRowColors ? { backgroundColor: projectTint.get(String(task.project?.id ?? task.project?.name ?? `t${task.id}`)) } : undefined}
                  className={`${projectRowColors ? "hover:brightness-95" : "hover:bg-slate-50/70 dark:hover:bg-slate-800/40"} transition-colors group ${dragId === task.id ? "opacity-40" : ""}`}
                  onDragOver={canReorder && dragId !== null ? (e) => e.preventDefault() : undefined}
                  onDrop={canReorder && dragId !== null ? (e) => { e.preventDefault(); moveRow(dragId, task.id); setDragId(null); } : undefined}
                >
                  {slim && (
                    <td className="pl-2 w-8">
                      <button type="button" onClick={() => toggleOpen(task.id)} aria-expanded={open.has(task.id)} aria-label={`${open.has(task.id) ? "Hide" : "Show"} more fields for ${task.title}`} className="grid h-7 w-7 place-items-center rounded-md text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-700 cursor-pointer">
                        <ChevronRight className={`h-4 w-4 transition-transform ${open.has(task.id) ? "rotate-90" : ""}`} />
                      </button>
                    </td>
                  )}
                  {/* 1. PROJECT NAME */}
                  <td className="py-2 px-3 border-r border-slate-200/70 dark:border-slate-800/70 overflow-hidden">
                    {task.project ? (
                      canEdit ? (
                        <div className="flex items-center justify-between gap-1">
                          <Link
                            href={`/project-management/projects/${task.project.id}`}
                            style={{
                              fontFamily: 'Inter, sans-serif',
                              fontSize: "12px",
                              lineHeight: "16px",
                              fontWeight: 400,
                              color: "rgb(15, 24, 36)",
                            }}
                            className="hover:text-purple-600 dark:!text-slate-200 dark:hover:!text-purple-400 transition-colors flex items-center gap-1 truncate"
                            title={task.project.name}
                          >
                            <FolderKanban className="w-3 h-3 text-purple-500 shrink-0" />
                            <span className="truncate">{task.project.name}</span>
                          </Link>
                        </div>
                      ) : (
                        <div
                          style={{
                            fontFamily: 'Inter, sans-serif',
                            fontSize: "12px",
                            lineHeight: "16px",
                            fontWeight: 400,
                            color: "rgb(15, 24, 36)",
                          }}
                          className="dark:!text-slate-200 flex items-center gap-1 cursor-default select-none truncate"
                          title={task.project.name}
                        >
                          <FolderKanban className="w-3 h-3 text-purple-500 shrink-0" />
                          <span className="truncate">{task.project.name}</span>
                        </div>
                      )
                    ) : (
                      <span className="text-slate-400 italic text-xs">Unassigned</span>
                    )}
                    {task.current_updates && (
                      <UpdatesMarquee text={task.current_updates} />
                    )}
                  </td>

                  {/* 2. PRIORITY (Pty) */}
                  <td className="py-2 px-1 border-r border-slate-200/70 dark:border-slate-800/70 whitespace-nowrap text-center w-[108px] min-w-[108px]">
                    {canEdit && onPriorityChange ? (
                      <div className="inline-flex items-center justify-center">
                        <TaskPrioritySelect value={task.priority} disabled={updatingTaskId === task.id} onChange={(v) => onPriorityChange(task.id, v as TaskPriority)} priorities={TASK_PRIORITIES} />
                      </div>
                    ) : (
                      <TaskPriorityBadge priority={task.priority} />
                    )}
                  </td>

                {/* 3. SUB PHASE / TASK */}
                <td className="py-2 px-3 border-r border-slate-200/70 dark:border-slate-800/70 max-w-[170px]">
                  <div className="flex items-start">
                  <div className="min-w-0 flex-1">
                  {onOpenTask ? (
                    <button
                      type="button"
                      onClick={() => onOpenTask(task)}
                      style={{ fontFamily: 'Inter, sans-serif', fontSize: "12px", lineHeight: "16px", fontWeight: 500, color: "rgb(15, 24, 36)" }}
                      className="hover:text-purple-600 dark:!text-slate-100 dark:hover:!text-purple-400 transition-colors block max-w-full truncate text-left cursor-pointer"
                      title={`${task.title} — open details`}
                    >
                      {task.title}
                    </button>
                  ) : canEdit ? (
                    <Link
                      href={`/project-management/tasks/${task.id}`}
                      style={{
                        fontFamily: 'Inter, sans-serif',
                        fontSize: "12px",
                        lineHeight: "16px",
                        fontWeight: 400,
                        color: "rgb(15, 24, 36)",
                      }}
                      className="hover:text-purple-600 dark:!text-slate-100 dark:hover:!text-purple-400 transition-colors block truncate"
                      title={task.title}
                    >
                      {task.title}
                    </Link>
                  ) : (
                    <span
                      style={{
                        fontFamily: 'Inter, sans-serif',
                        fontSize: "12px",
                        lineHeight: "16px",
                        fontWeight: 400,
                        color: "rgb(15, 24, 36)",
                      }}
                      className="dark:!text-slate-100 block truncate cursor-default select-none"
                      title={task.title}
                    >
                      {task.title}
                    </span>
                  )}
                  {task.sub_phase && (
                    <div className="text-xs text-purple-600 dark:text-purple-400 truncate">
                      {task.sub_phase.name}
                    </div>
                  )}
                  </div>
                  {canEdit && onTaskEdit && <TaskCellEditor task={task} onSave={(patch) => onTaskEdit(task.id, patch)} />}
                  </div>
                </td>

                {/* Optional Assignees Column (for Flat views) */}
                {showAssigneesCol && (
                  <td className="py-2 px-3 border-r border-slate-200/70 dark:border-slate-800/70 max-w-[130px]">
                    {task.assignees && Array.isArray(task.assignees) && task.assignees.length > 0 ? (
                      <div className="flex items-center gap-1 flex-wrap">
                        {task.assignees.map((a: any) => {
                          const name = a?.first_name ? `${a.first_name} ${a.last_name || ""}`.trim() : a?.name || "Assignee";
                          const initial = a?.first_name?.[0] || a?.name?.[0] || "?";
                          return (
                            <span
                              key={a?.id || Math.random()}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-xs text-slate-700 dark:text-slate-300"
                            >
                              <span className="w-3 h-3 rounded-full bg-purple-500/20 text-purple-600 dark:text-purple-400 text-xs font-semibold flex items-center justify-center">
                                {initial}
                              </span>
                              <span className="truncate max-w-[70px]">{name}</span>
                            </span>
                          );
                        })}
                      </div>
                    ) : task.old_assignee_name ? (
                      <span className="text-xs text-slate-700 dark:text-slate-300 truncate" title="Not in this portal (old tracker)">{task.old_assignee_name}</span>
                    ) : (
                      <span className="text-xs text-slate-400 italic">Unassigned</span>
                    )}
                  </td>
                )}

                {!slim && (<>
                {/* 4. PC (Project Coordinator) */}
                <td className="py-2 px-2.5 border-r border-slate-200/70 dark:border-slate-800/70 whitespace-nowrap text-slate-600 dark:text-slate-400 text-xs max-w-[80px] truncate" title={pcName}>
                  {pcName}
                </td>

                </>)}
                {/* 5. STATUS (with delay days badge ! 2d if overdue) */}
                <td className="py-2 px-2.5 border-r border-slate-200/70 dark:border-slate-800/70 whitespace-nowrap w-[1%]">
                  <div className="flex items-center gap-1">
                    {canEdit && onStatusChange ? (
                      <div className="inline-flex items-center">
                        <TaskStatusSelect value={task.status} disabled={updatingTaskId === task.id} onChange={(v) => onStatusChange(task.id, v as TaskStatus)} statuses={TASK_STATUSES} className={slim ? "!w-[142px] !min-w-0" : ""} />
                      </div>
                    ) : (
                      <TaskStatusBadge status={task.status} />
                    )}

                    {/* Delay Days Badge if Overdue */}
                    {overdueInfo.isOverdue && (
                      <span className="inline-flex items-center gap-0.5 text-xs font-semibold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/70 border border-rose-200 dark:border-rose-800/60 px-1 py-0.5 rounded">
                        <AlertTriangle className="w-2.5 h-2.5" />
                        <span>{overdueInfo.delayDays}d</span>
                      </span>
                    )}

                    {/* Completed Overdue Badge */}
                    {overdueInfo.isCompletedOverdue && (
                      <span className="inline-flex items-center gap-0.5 text-xs font-medium text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800/60 px-1 py-0.5 rounded" title="Completed past due date">
                        Late
                      </span>
                    )}
                  </div>
                </td>

                {/* 6. START DATE */}
                <td className="py-2 px-2.5 border-r border-slate-200/70 dark:border-slate-800/70 whitespace-nowrap text-slate-600 dark:text-slate-300 text-xs">
                  <TableDateCell
                    value={task.start_date}
                    field="start_date"
                    taskId={task.id}
                    disabled={updatingTaskId === task.id}
                    onDateChange={canEdit && !planningLocked ? onDateChange : undefined}
                  />
                </td>

                {/* 7. END DATE (Highlighted red if overdue past 6:30 PM) */}
                <td
                  className={`py-2 px-2.5 border-r border-slate-200/70 dark:border-slate-800/70 whitespace-nowrap text-xs ${
                    overdueInfo.isOverdue
                      ? "bg-rose-50/80 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 font-semibold"
                      : "text-slate-600 dark:text-slate-300"
                  }`}
                >
                  <TableDateCell
                    value={task.due_date}
                    field="due_date"
                    taskId={task.id}
                    disabled={updatingTaskId === task.id}
                    onDateChange={canEdit && !planningLocked ? onDateChange : undefined}
                    isOverdue={overdueInfo.isOverdue}
                  />
                </td>

                {/* 8. ACTUAL END DATE */}
                <td className="py-2 px-2.5 border-r border-slate-200/70 dark:border-slate-800/70 whitespace-nowrap text-slate-600 dark:text-slate-300 text-xs">
                  <TableDateCell
                    value={achievedDateStr}
                    field="actual_completion_date"
                    taskId={task.id}
                    disabled={updatingTaskId === task.id}
                    onDateChange={canEdit ? onDateChange : undefined}
                    isCompleted={task.status === "Completed"}
                  />
                </td>

                {!slim && (<>
                {/* 9. COMMENTS / UPDATES */}
                <td className="py-2 px-2.5 border-r border-slate-200/70 dark:border-slate-800/70 text-xs max-w-[110px]">
                  {task.current_updates || task.description ? (
                    <span
                      onClick={() => setActiveCommentPopover(activeCommentPopover === task.id ? null : task.id)}
                      className="truncate block text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                      title={task.current_updates || task.description || ""}
                    >
                      {task.current_updates || task.description}
                    </span>
                  ) : (
                    <span className="text-slate-400 italic">—</span>
                  )}
                </td>

                {/* 10. DEVIATION */}
                <td className="py-2 px-2 border-r border-slate-200/70 dark:border-slate-800/70 text-center whitespace-nowrap text-xs">
                  {task.deviation ? (
                    <span className={`font-semibold ${Number(task.deviation) > 0 ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400"}`}>
                      {Number(task.deviation) > 0 ? `+${task.deviation}d` : `${task.deviation}d`}
                    </span>
                  ) : (
                    <span className="text-slate-400">—</span>
                  )}
                </td>

                {/* 11. SPRINT */}
                <td className="py-2 px-2.5 border-r border-slate-200/70 dark:border-slate-800/70 whitespace-nowrap text-xs max-w-[90px]">
                  {task.sprint ? (
                    task.sprint_link ? (
                      <a
                        href={task.sprint_link}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-purple-600 dark:text-purple-400 hover:underline truncate"
                        title={task.sprint}
                      >
                        <span className="truncate">{task.sprint}</span>
                        <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                      </a>
                    ) : (
                      <span className="text-slate-600 dark:text-slate-400 truncate block" title={task.sprint}>{task.sprint}</span>
                    )
                  ) : (
                    <span className="text-slate-400">—</span>
                  )}
                </td>

                </>)}
                {/* 12. ACTIONS */}
                {canEdit && (
                  <td className="py-2 px-3 text-right whitespace-nowrap">
                    {canReorder && (
                      <span
                        draggable
                        onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", String(task.id)); const tr = e.currentTarget.closest("tr"); if (tr) e.dataTransfer.setDragImage(tr, 0, 0); setDragId(task.id); }}
                        onDragEnd={() => setDragId(null)}
                        className="mr-1 inline-flex h-6 w-5 cursor-grab items-center justify-center align-middle text-slate-400 hover:text-slate-700 active:cursor-grabbing"
                        title="Drag to rearrange"
                        aria-label={`Drag to rearrange ${task.title}`}
                      >
                        <GripVertical className="h-3.5 w-3.5" />
                      </span>
                    )}
                    {onDuplicateTask && (
                      <button
                        type="button"
                        onClick={() => onDuplicateTask(task)}
                        className="mr-1 inline-flex h-6 w-6 items-center justify-center rounded-md bg-slate-100 dark:bg-slate-800 hover:bg-purple-50 dark:hover:bg-purple-950/40 text-slate-700 dark:text-slate-300 text-[11px] border border-slate-200 dark:border-slate-700/60 transition-colors cursor-pointer"
                        title="Duplicate task"
                        aria-label={`Duplicate ${task.title}`}
                      >
                        <Copy className="w-3 h-3" />
                      </button>
                    )}
                    {onDeleteTask && (
                      <button
                        type="button"
                        onClick={() => onDeleteTask(task)}
                        className="mr-1 inline-flex h-6 w-6 items-center justify-center rounded-md bg-slate-100 dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-slate-700 hover:text-rose-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700/60 transition-colors cursor-pointer"
                        title="Delete task"
                        aria-label={`Delete ${task.title}`}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                    <Link
                      href={`/project-management/tasks/${task.id}`}
                      style={{
                        fontFamily: 'Inter, sans-serif',
                        fontSize: "11px",
                        lineHeight: "16px",
                        fontWeight: 400,
                      }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 hover:bg-purple-50 dark:hover:bg-purple-950/40 text-slate-700 dark:text-slate-300 hover:text-purple-600 dark:hover:text-purple-400 text-xs border border-slate-200 dark:border-slate-700/60 transition-colors"
                    >
                      <span>Edit</span>
                      <ChevronRight className="w-2.5 h-2.5" />
                    </Link>
                  </td>
                )}
              </tr>
              {slim && open.has(task.id) && (
                <tr className="bg-slate-50/70 dark:bg-slate-800/30">
                  <td />
                  <td colSpan={cols.length - 1} className="px-3 py-3">
                    <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-xs sm:grid-cols-3 xl:grid-cols-6">
                      {([
                        ["Coordinator", pcName],
                        ["Start", formatDateDisplay(task.start_date)],
                        ["Deviation", task.deviation ? `${Number(task.deviation) > 0 ? "+" : ""}${task.deviation}d` : "—"],
                        ["Sprint", task.sprint || "—"],
                      ] as const).map(([k, v]) => (
                        <div key={k} className="min-w-0">
                          <dt className="text-slate-500">{k}</dt>
                          <dd className="mt-0.5 font-medium text-slate-800 dark:text-slate-100 break-words line-clamp-3">{v}</dd>
                        </div>
                      ))}
                    </dl>
                    <label className="mt-3 block text-xs text-slate-500">
                      Updates
                      {canEdit && onUpdatesChange ? (
                        <textarea
                          key={`${task.id}:${task.current_updates ?? ""}`}
                          defaultValue={task.current_updates ?? ""}
                          placeholder={task.description || "Add an update"}
                          rows={3}
                          maxLength={5000}
                          onBlur={(e) => { if (e.target.value !== (task.current_updates ?? "")) void onUpdatesChange(task.id, e.target.value); }}
                          className="mt-0.5 block w-full resize-y rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs font-medium text-slate-800 focus:border-[#00806E] focus:outline-none focus:ring-1 focus:ring-[#00806E] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                      ) : (
                        <span className="mt-0.5 block whitespace-pre-wrap break-words font-medium text-slate-800 dark:text-slate-100">{task.current_updates || task.description || "—"}</span>
                      )}
                    </label>
                  </td>
                </tr>
              )}
              </React.Fragment>
            );
          })}
        </tbody>
      </table>
      </div>

      {/* ── Per-Table Pagination Footer (20 tasks per page) ── */}
      {totalPages > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-slate-50/75 dark:bg-slate-800/40 border-t border-slate-200/80 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
          <div>
            Showing <strong className="text-slate-800 dark:text-slate-200">{(tablePage - 1) * perPage + 1}</strong>–<strong className="text-slate-800 dark:text-slate-200">{Math.min(tablePage * perPage, tasks.length)}</strong> of <strong className="text-slate-800 dark:text-slate-200">{tasks.length}</strong> tasks
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setTablePage((p) => Math.max(1, p - 1))}
              disabled={tablePage <= 1}
              className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 disabled:opacity-40 disabled:cursor-not-allowed transition-colors text-xs font-medium cursor-pointer"
            >
              Previous
            </button>

            <div className="flex items-center gap-1">
              {Array.from({ length: totalPages }, (_, i) => i + 1)
                .filter((p) => p === 1 || p === totalPages || Math.abs(p - tablePage) <= 2)
                .map((p, idx, arr) => {
                  const prev = arr[idx - 1];
                  const showEllipsis = prev && p - prev > 1;
                  return (
                    <React.Fragment key={p}>
                      {showEllipsis && <span className="px-1 text-slate-400">…</span>}
                      <button
                        type="button"
                        onClick={() => setTablePage(p)}
                        className={`min-w-[28px] h-7 px-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
                          tablePage === p
                            ? "bg-[var(--portal-primary-color)] text-white shadow-xs"
                            : "border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700"
                        }`}
                      >
                        {p}
                      </button>
                    </React.Fragment>
                  );
                })}
            </div>

            <button
              type="button"
              onClick={() => setTablePage((p) => Math.min(totalPages, p + 1))}
              disabled={tablePage >= totalPages}
              className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 disabled:opacity-40 disabled:cursor-not-allowed transition-colors text-xs font-medium cursor-pointer"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
