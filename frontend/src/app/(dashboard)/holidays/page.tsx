"use client";

import { SelectCompat } from "@/components/ui/SelectCompat";
import { PageLoader } from "@/components/ui/PageLoader";
import { useState, useEffect, useMemo, useRef } from "react";
import {
  CalendarOff, Calendar as CalendarIcon, CalendarCheck2, Laptop, Plus, Trash2,
  Edit, Loader2, CheckCircle, Settings2, X,
} from "lucide-react";
import { CheckCircle3D, Gift3D } from "@/components/ui/icons3d";
import { PlannerHolidayCalendar } from "@/components/planner/HolidayCalendar";
import { resolveCustomizationAssetUrl } from "@/services/customization";
import api from "@/services/api";
import { useAuthStore } from "@/store/auth";
import { RoyalAvatar } from "@/components/ui/RoyalAvatar";
import { Portal } from "@/components/ui/portal";
import {
  format,
  startOfMonth,
  endOfMonth,
  eachDayOfInterval,
  parseISO,
} from "date-fns";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";

const HOLIDAY_TYPES = [
  {
    value: "National Holiday",
    label: "National Holiday",
    cls: "bg-blue-100 text-blue-800 border border-blue-200 dark:bg-blue-500/20 dark:text-blue-300 dark:border-blue-500/30",
  },
  {
    value: "Festival Holiday",
    label: "Festival Holiday",
    cls: "bg-amber-100 text-amber-900 border border-amber-300 dark:bg-amber-500/20 dark:text-amber-300 dark:border-amber-500/30",
  },
  {
    value: "Company Holiday",
    label: "Company Holiday",
    cls: "bg-emerald-100 text-emerald-800 border border-emerald-200 dark:bg-emerald-500/20 dark:text-emerald-300 dark:border-emerald-500/30",
  },
  {
    value: "Optional Holiday",
    label: "Optional Holiday",
    cls: "bg-purple-100 text-purple-800 border border-purple-200 dark:bg-purple-500/20 dark:text-purple-300 dark:border-purple-500/30",
  },
];

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"
];

// Approved leave / WFH entries for the month (Super Admin and leads), from GET /calendar/overview
interface PeopleEvent {
  id: string;
  type: "Leave" | "WFH";
  title: string;
  start_date: string;
  end_date: string;
  days?: number | string | null;
  duration?: string | null;
  reason?: string | null;
  user: {
    id: number;
    name: string;
    employee_code?: string | null;
    designation?: string | null;
    profile_photo_path?: string | null;
    team?: string | null;
  };
}

interface DayPeople {
  leave: PeopleEvent[];
  wfh: PeopleEvent[];
}

const EMPTY_DAY_PEOPLE: DayPeople = { leave: [], wfh: [] };

// One row per employee; a person with several entries that day (e.g. two half-days) is grouped
function groupByEmployee(entries: PeopleEvent[]) {
  const byUser = new Map<number, { user: PeopleEvent["user"]; entries: PeopleEvent[] }>();
  entries.forEach((e) => {
    const group = byUser.get(e.user.id);
    if (group) group.entries.push(e);
    else byUser.set(e.user.id, { user: e.user, entries: [e] });
  });
  return Array.from(byUser.values()).sort((a, b) => a.user.name.localeCompare(b.user.name));
}

function formatEntryDates(e: PeopleEvent) {
  try {
    const start = parseISO(e.start_date);
    const end = parseISO(e.end_date);
    if (e.start_date === e.end_date) return format(start, "dd MMM yyyy");
    return `${format(start, "dd MMM")} – ${format(end, "dd MMM yyyy")}`;
  } catch {
    return e.start_date;
  }
}

function formatDays(days?: number | string | null) {
  const n = Number(days);
  if (!days || Number.isNaN(n)) return null;
  return `${n} ${n === 1 ? "day" : "days"}`;
}

// Normalize any date representation (ISO timestamp, YYYY-MM-DD, Date object) to "YYYY-MM-DD"
const toDateKey = (val: any): string => {
  if (!val) return "";
  if (typeof val === "string") {
    return val.substring(0, 10);
  }
  try {
    return format(new Date(val), "yyyy-MM-dd");
  } catch {
    return String(val).substring(0, 10);
  }
};

export default function HolidaysPage() {
  const user = useAuthStore((s) => s.user);
  const isSuperAdmin =
    user?.role === "Super Admin" ||
    (user as any)?.roles?.some((r: any) => (r.name || r) === "Super Admin") ||
    user?.role === "HR";

  // Per-day leave/WFH counts + side popup: the whole company for a Super Admin, their own teams for primary and secondary leads
  const canViewPeople = isSuperAdmin || user?.role === "Team Lead" || !!user?.is_secondary_lead;

  // Date Navigation State
  const [currentDate, setCurrentDate] = useState<Date>(new Date());

  // Data State
  const [holidays, setHolidays] = useState<any[]>([]);
  const [overrides, setOverrides] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [, setSeedingLoading] = useState(false);

  // Leave / WFH overview (Super Admin) + day side popup
  const [peopleEvents, setPeopleEvents] = useState<PeopleEvent[]>([]);
  const [peopleDrawer, setPeopleDrawer] = useState<{ date: string; tab: "leave" | "wfh" } | null>(null);

  // Admin Management Dialog States
  const [showAdminMenu, setShowAdminMenu] = useState(false);
  const adminMenuRef = useRef<HTMLDivElement>(null);
  const [showManageModal, setShowManageModal] = useState(false);
  const [manageTab, setManageTab] = useState<"holidays" | "overrides">("holidays");
  const [showDialog, setShowDialog] = useState(false);
  const [showOverrideDialog, setShowOverrideDialog] = useState(false);
  const [showSuccess, setShowSuccess] = useState(false);
  const [successMessage, setSuccessMessage] = useState("");

  // Holiday Form
  const [editId, setEditId] = useState<number | null>(null);
  const [name, setName] = useState("");
  const [date, setDate] = useState("");
  const [type, setType] = useState("Company Holiday");
  const [description, setDescription] = useState("");
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [removeImage, setRemoveImage] = useState(false);

  // Override Form
  const [overrideDate, setOverrideDate] = useState("");
  const [overrideReason, setOverrideReason] = useState("");

  // Manage panel: weekend-month picker + inline override expansion
  const [manageOverrideMonth, setManageOverrideMonth] = useState(new Date().getMonth());
  const [manageOverrideYear, setManageOverrideYear] = useState(new Date().getFullYear());
  const [inlineOverrideDate, setInlineOverrideDate] = useState<string | null>(null);
  const [inlineOverrideReason, setInlineOverrideReason] = useState("");
  const [inlineOverrideLoading, setInlineOverrideLoading] = useState(false);

  useEffect(() => {
    fetchHolidays();
    fetchOverrides();
  }, []);

  // Close popups on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (adminMenuRef.current && !adminMenuRef.current.contains(e.target as Node)) {
        setShowAdminMenu(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Load approved leave/WFH for the visible month
  const viewYear = currentDate.getFullYear();
  const viewMonth = currentDate.getMonth();
  useEffect(() => {
    if (!canViewPeople) return;
    let cancelled = false;
    // the weeks run over the ends of the month, so it needs the months on both sides too
    const months = [-1, 0, 1].map((by) => new Date(viewYear, viewMonth + by, 1));
    Promise.all(months.map((m) => api.get(`/calendar/overview?month=${m.getMonth() + 1}&year=${m.getFullYear()}`)))
      .then((all) => {
        // a leave over the end of a month comes with both months
        if (!cancelled) setPeopleEvents([...new Map(all.flatMap((res) => (res.data?.data || []) as PeopleEvent[]).map((e) => [`${e.type}-${e.id}`, e])).values()]);
      })
      .catch((e) => {
        console.error(e);
        if (!cancelled) setPeopleEvents([]);
      });
    return () => {
      cancelled = true;
    };
  }, [canViewPeople, viewYear, viewMonth]);

  // Expand each entry across its date range: { "yyyy-MM-dd": { leave: [...], wfh: [...] } }
  const peopleByDay = useMemo(() => {
    const map: Record<string, DayPeople> = {};
    peopleEvents.forEach((ev) => {
      try {
        const start = parseISO(ev.start_date);
        let end = parseISO(ev.end_date);
        if (end < start) end = start;
        eachDayOfInterval({ start, end }).forEach((d) => {
          const key = format(d, "yyyy-MM-dd");
          const bucket = (map[key] ||= { leave: [], wfh: [] });
          (ev.type === "WFH" ? bucket.wfh : bucket.leave).push(ev);
        });
      } catch {
        // skip entries with unparseable dates
      }
    });
    return map;
  }, [peopleEvents]);

  // Escape closes the side popup
  useEffect(() => {
    if (!peopleDrawer) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPeopleDrawer(null);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [peopleDrawer]);

  const fetchHolidays = async () => {
    try {
      setIsLoading(true);
      const res = await api.get("/holidays");
      setHolidays(res.data.data || []);
    } catch (e) {
      console.error(e);
    } finally {
      setIsLoading(false);
    }
  };

  const fetchOverrides = async () => {
    try {
      const res = await api.get("/working-days-overrides");
      const list = (res.data?.data || []).map((o: any) => ({
        ...o,
        date: toDateKey(o.date),
      }));
      setOverrides(list);
    } catch (e) {
      console.error(e);
    }
  };

  // ── ADMIN ACTIONS ──
  const seedKeralaHolidays = async () => {
    if (
      !confirm(
        "This will pre-populate the official Kerala Bank & Public Holidays (Christmas, Gandhi Jayanthi, Vishu, Onam, Bakrid, etc.). Proceed?"
      )
    ) {
      return;
    }
    setSeedingLoading(true);
    try {
      const res = await api.post("/holidays/seed-kerala");
      const msg = res.data?.message || "Kerala bank holidays processed successfully";
      setSuccessMessage(msg);
      setShowSuccess(true);
      fetchHolidays();
    } catch (e: any) {
      const errors = e.response?.data?.errors;
      const msg = errors
        ? Object.values(errors).flat().join("\n")
        : e.response?.data?.message || "Error adding Kerala holidays.";
      alert(msg);
    } finally {
      setSeedingLoading(false);
    }
  };

  const openNewHoliday = () => {
    setEditId(null);
    setName("");
    setDate(format(currentDate, "yyyy-MM-dd"));
    setType("Company Holiday");
    setDescription("");
    setImageFile(null);
    setImagePreview(null);
    setRemoveImage(false);
    setShowDialog(true);
  };

  const openEditHoliday = (h: any) => {
    setEditId(h.id);
    setName(h.name);
    setDate(h.date);
    setType(h.type || "Company Holiday");
    setDescription(h.description || "");
    setImageFile(null);
    setImagePreview(h.image_url ? resolveCustomizationAssetUrl(h.image_url) : null);
    setRemoveImage(false);
    setShowDialog(true);
  };

  const saveHoliday = async () => {
    if (!name || !date || !type) return;
    setActionLoading(true);
    try {
      const payload = { name, date, type, description };
      const body = new FormData();
      Object.entries(payload).forEach(([k, v]) => body.append(k, v ?? ""));
      if (imageFile) body.append("image", imageFile);
      if (removeImage && !imageFile) body.append("remove_image", "1");
      if (editId) {
        // PHP does not parse multipart PUT, so spoof the method on a POST
        body.append("_method", "PUT");
        await api.post(`/holidays/${editId}`, body, { headers: { "Content-Type": "multipart/form-data" } });
        setHolidays(holidays.map((h) => (h.id === editId ? { ...h, ...payload } : h)));
        setSuccessMessage("Holiday updated successfully");
      } else {
        const res = await api.post("/holidays", body, { headers: { "Content-Type": "multipart/form-data" } });
        const newHoliday = res.data?.data || { id: Date.now(), ...payload };
        setHolidays([...holidays, newHoliday]);
        setSuccessMessage("Holiday added successfully");
      }
      setShowDialog(false);
      setShowSuccess(true);
      setTimeout(() => fetchHolidays(), 800);
    } catch (e: any) {
      const errors = e.response?.data?.errors;
      const msg = errors
        ? Object.values(errors).flat().join("\n")
        : e.response?.data?.message || "Error saving holiday.";
      alert(msg);
    } finally {
      setActionLoading(false);
    }
  };

  const deleteHoliday = async (id: number) => {
    if (!confirm("Delete this holiday?")) return;
    try {
      await api.delete(`/holidays/${id}`);
      setHolidays(holidays.filter((h) => h.id !== id));
      setSuccessMessage("Holiday removed.");
      setShowSuccess(true);
    } catch (e: any) {
      alert(e.response?.data?.message || "Error deleting holiday.");
    }
  };

  const openNewOverride = () => {
    setOverrideDate(format(currentDate, "yyyy-MM-dd"));
    setOverrideReason("");
    setShowOverrideDialog(true);
  };

  const saveOverride = async () => {
    if (!overrideDate) return;
    setActionLoading(true);
    const dateKey = toDateKey(overrideDate);
    try {
      const res = await api.post("/working-days-overrides", {
        date: dateKey,
        reason: overrideReason || "Compensatory Working Day",
      });
      // Optimistic update — do NOT call fetchOverrides() here; it races with
      // this state update and can wipe the new entry before it's committed.
      const raw = res.data?.data;
      const newOverride = {
        id: raw?.id || Date.now(),
        date: toDateKey(raw?.date) || dateKey,
        reason: raw?.reason || overrideReason || "Compensatory Working Day",
      };
      setOverrides((prev) => [...prev.filter((o) => toDateKey(o.date) !== dateKey), newOverride]);
      setShowOverrideDialog(false);
      setSuccessMessage("Working day override saved successfully");
      setShowSuccess(true);
    } catch (e: any) {
      const errors = e.response?.data?.errors;
      const msg = errors
        ? Object.values(errors).flat().join("\n")
        : e.response?.data?.message || "Error saving override.";
      alert(msg);
    } finally {
      setActionLoading(false);
    }
  };

  const deleteOverride = async (id: number | string) => {
    if (!confirm("Delete this working day override? The day will revert to being a weekend.")) return;
    // Optimistic update — remove immediately, revert only on API error.
    setOverrides((prev) => prev.filter((o) => String(o.id) !== String(id) && toDateKey(o.date) !== String(id)));
    try {
      await api.delete(`/working-days-overrides/${id}`);
    } catch (e: any) {
      alert(e.response?.data?.message || "Error deleting override.");
      fetchOverrides(); // revert optimistic on error only
    }
  };

  // Inline override save (used inside the manage panel weekend list)
  const saveInlineOverride = async (dateStr: string) => {
    setInlineOverrideLoading(true);
    const dateKey = toDateKey(dateStr);
    try {
      const res = await api.post("/working-days-overrides", {
        date: dateKey,
        reason: inlineOverrideReason || "Compensatory Working Day",
      });
      // Optimistic update — do NOT call fetchOverrides() here (race condition).
      const raw = res.data?.data;
      const newOverride = {
        id: raw?.id || Date.now(),
        date: toDateKey(raw?.date) || dateKey,
        reason: raw?.reason || inlineOverrideReason || "Compensatory Working Day",
      };
      setOverrides((prev) => [...prev.filter((o) => toDateKey(o.date) !== dateKey), newOverride]);
      setInlineOverrideDate(null);
      setInlineOverrideReason("");
    } catch (e: any) {
      const msg = e.response?.data?.message || "Error saving override.";
      alert(msg);
    } finally {
      setInlineOverrideLoading(false);
    }
  };

  if (isLoading) {
    return <PageLoader />;
  }

  // Side popup data: who is on leave / WFH on the clicked day, one row per employee
  const drawerDay = peopleDrawer ? peopleByDay[peopleDrawer.date] ?? EMPTY_DAY_PEOPLE : null;
  const drawerLeaveRows = drawerDay ? groupByEmployee(drawerDay.leave) : [];
  const drawerWfhRows = drawerDay ? groupByEmployee(drawerDay.wfh) : [];
  const drawerRows = peopleDrawer?.tab === "wfh" ? drawerWfhRows : drawerLeaveRows;

  const adminMenu = isSuperAdmin && (
            <div className="relative" ref={adminMenuRef}>
              <button
                type="button"
                onClick={() => setShowAdminMenu((prev) => !prev)}
                className="flex h-9 cursor-pointer items-center gap-1.5 rounded-full bg-white px-4 text-[13px] font-semibold text-[#0e1530]"
                title="Admin Holiday Management"
              >
                <Settings2 className="w-4 h-4" />
                <span>Admin</span>
              </button>

              {/* Render via Portal so it is never clipped by KPI card stacking contexts */}
              {showAdminMenu && (
                <Portal>
                  <div
                    style={{
                      position: "fixed",
                      top: (adminMenuRef.current?.getBoundingClientRect().bottom ?? 0) + 8,
                      right: window.innerWidth - (adminMenuRef.current?.getBoundingClientRect().right ?? 0),
                      zIndex: 99999,
                    }}
                    className="w-56 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-xl p-2 animate-in fade-in zoom-in-95 duration-100 space-y-1"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setShowAdminMenu(false);
                        openNewHoliday();
                      }}
                      className="w-full flex items-center gap-2 p-2 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-purple-50 dark:hover:bg-purple-950/40 text-left cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5 text-purple-600" />
                      <span>Add New Holiday</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowAdminMenu(false);
                        openNewOverride();
                      }}
                      className="w-full flex items-center gap-2 p-2 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-purple-50 dark:hover:bg-purple-950/40 text-left cursor-pointer"
                    >
                      <CalendarCheck2 className="w-3.5 h-3.5 text-purple-600" />
                      <span>Mark Weekend Working</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowAdminMenu(false);
                        return seedKeralaHolidays();
                      }}
                      className="w-full flex items-center gap-2 p-2 rounded-lg text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 text-left cursor-pointer"
                    >
                      <span>Pre-add Kerala Holidays</span>
                    </button>
                    <div className="border-t border-slate-100 dark:border-slate-800 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setShowAdminMenu(false);
                          setShowManageModal(true);
                        }}
                        className="w-full flex items-center gap-2 p-2 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 text-left cursor-pointer"
                      >
                        <Edit className="w-3.5 h-3.5" />
                        <span>Manage All / View List</span>
                      </button>
                    </div>
                  </div>
                </Portal>
              )}
            </div>
  );

  return (
    <div
      style={{
        fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      }}
      className="space-y-5 pb-12 relative"
    >
        <PlannerHolidayCalendar
          date={currentDate}
          setDate={setCurrentDate}
          holidays={holidays}
          overrides={overrides}
          people={canViewPeople ? peopleByDay : null}
          canEdit={isSuperAdmin}
          adminMenu={adminMenu}
          onAdd={(day) => { openNewHoliday(); setDate(day); }}
          onEdit={openEditHoliday}
          onDelete={deleteHoliday}
          onWorking={(day) => { openNewOverride(); setOverrideDate(day); }}
          onRevert={deleteOverride}
          onPeople={(date, tab) => setPeopleDrawer({ date, tab })}
        />

      {/* ── 3b. DAY SIDE POPUP: who is on leave / WFH (Super Admin) ── */}
      {peopleDrawer && drawerDay && (
        <Portal>
          <div className="fixed inset-0 z-[99999] overflow-hidden font-sans" data-side-popup="true">
            {/* Backdrop */}
            <div
              onClick={() => setPeopleDrawer(null)}
              className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200"
            />

            {/* Drawer Panel */}
            <div
              role="dialog"
              aria-modal="true"
              aria-label={`Leave and WFH on ${format(parseISO(peopleDrawer.date), "d MMMM yyyy")}`}
              className="fixed inset-y-0 right-0 w-full max-w-md sm:max-w-lg bg-white dark:bg-slate-900 shadow-2xl flex flex-col border-l border-slate-200 dark:border-slate-800 z-[99999] animate-in slide-in-from-right duration-300"
            >
              {/* Header */}
              <div className="p-5 border-b border-slate-100 dark:border-slate-800 bg-gradient-to-b from-purple-50/80 to-white dark:from-slate-800 dark:to-slate-900 shrink-0 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[var(--portal-primary-color)] dark:text-purple-300">
                    Leave &amp; WFH
                  </p>
                  <h2 className="text-lg font-semibold text-slate-900 dark:text-white leading-tight mt-0.5">
                    {format(parseISO(peopleDrawer.date), "EEEE, dd MMMM yyyy")}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setPeopleDrawer(null)}
                  className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
                  title="Close (Esc)"
                  aria-label="Close"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Tabs */}
              <div className="px-5 pt-4 flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setPeopleDrawer({ date: peopleDrawer.date, tab: "leave" })}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    peopleDrawer.tab === "leave"
                      ? "bg-emerald-600 text-white"
                      : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                  }`}
                >
                  <CalendarOff className="w-3.5 h-3.5" />
                  On Leave ({drawerLeaveRows.length})
                </button>
                <button
                  type="button"
                  onClick={() => setPeopleDrawer({ date: peopleDrawer.date, tab: "wfh" })}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    peopleDrawer.tab === "wfh"
                      ? "bg-sky-600 text-white"
                      : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                  }`}
                >
                  <Laptop className="w-3.5 h-3.5" />
                  Work From Home ({drawerWfhRows.length})
                </button>
              </div>

              {/* Body */}
              <div className="flex-1 overflow-y-auto p-5 space-y-3">
                {drawerRows.length === 0 ? (
                  <p className="text-sm font-medium text-slate-400 py-6 text-center">
                    {peopleDrawer.tab === "wfh"
                      ? "No one is working from home on this day."
                      : "No one is on leave on this day."}
                  </p>
                ) : (
                  drawerRows.map(({ user: person, entries }) => (
                    <div
                      key={person.id}
                      className="p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40"
                    >
                      <div className="flex items-center gap-3">
                        <RoyalAvatar
                          src={person.profile_photo_path}
                          name={person.name}
                          userId={person.id}
                          employeeCode={person.employee_code}
                          className="w-10 h-10 rounded-full shrink-0 border border-slate-200 dark:border-slate-700 text-sm"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold text-sm text-slate-900 dark:text-white truncate">{person.name}</p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            {[person.employee_code, person.designation].filter(Boolean).join(" · ") || "Employee"}
                          </p>
                        </div>
                        {person.team && (
                          <span className="shrink-0 max-w-[40%] truncate text-xs font-semibold px-2 py-0.5 rounded-full bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 border border-purple-200/70 dark:border-purple-800/50">
                            {person.team}
                          </span>
                        )}
                      </div>

                      <div className="mt-3 pt-3 border-t border-slate-200/70 dark:border-slate-700/60 space-y-2.5">
                        {entries.map((e) => {
                          const half =
                            e.duration === "Half-Morning"
                              ? "Morning half"
                              : e.duration === "Half-Afternoon"
                              ? "Afternoon half"
                              : null;
                          const days = formatDays(e.days);
                          return (
                            <div key={e.id} className="text-xs">
                              <div className="flex items-center flex-wrap gap-1.5">
                                <span
                                  className={`font-semibold px-2 py-0.5 rounded-md border ${
                                    e.type === "WFH"
                                      ? "bg-sky-100 dark:bg-sky-900/50 text-sky-800 dark:text-sky-300 border-sky-200 dark:border-sky-800"
                                      : "bg-emerald-100 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800"
                                  }`}
                                >
                                  {e.title}
                                </span>
                                {half && (
                                  <span className="font-semibold text-slate-500 dark:text-slate-400">{half}</span>
                                )}
                              </div>
                              <p className="mt-1 font-medium text-slate-500 dark:text-slate-400">
                                {formatEntryDates(e)}
                                {days ? ` · ${days}` : ""}
                              </p>
                              {e.reason && (
                                <p className="mt-1 text-slate-600 dark:text-slate-300 line-clamp-2" title={e.reason}>
                                  {e.reason}
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </Portal>
      )}

      {/* ── 4. ADD / EDIT HOLIDAY MODAL ── */}
      <Dialog open={showDialog} onOpenChange={setShowDialog}>
        <DialogContent className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white rounded-2xl">
          <DialogHeader className="mb-1">
            <DialogTitle className="text-lg font-semibold">
              {editId ? "Edit Holiday" : "Add New Holiday"}
            </DialogTitle>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {editId ? "Update details for this holiday." : "Create an official holiday on the company calendar."}
            </p>
          </DialogHeader>

          <div className="space-y-4 py-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Holiday Name *
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Sree Narayana Guru Samadhi"
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-sm rounded-xl px-3.5 py-2.5 outline-none focus:border-[var(--portal-primary-color)] transition-colors"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Date *
              </label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-sm rounded-xl px-3.5 py-2.5 outline-none focus:border-[var(--portal-primary-color)] transition-colors"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Holiday Type *
              </label>
              <SelectCompat
                value={type}
                onChange={(e) => setType(e.target.value)}
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-sm rounded-xl px-3.5 py-2.5 outline-none focus:border-[var(--portal-primary-color)] transition-colors"
              >
                {HOLIDAY_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </SelectCompat>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Description <span className="text-slate-400 normal-case font-normal">(optional)</span>
              </label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Additional notes..."
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-sm rounded-xl px-3.5 py-2 outline-none focus:border-[var(--portal-primary-color)] resize-none transition-colors"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Image <span className="text-slate-400 normal-case font-normal">(optional, shown on the dashboard holiday card)</span>
              </label>
              {imagePreview && !removeImage && (
                <div className="relative mb-2 h-24 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700">
                  <img src={imagePreview} alt="Holiday preview" className="w-full h-full object-cover" />
                  <button
                    type="button"
                    onClick={() => {
                      setImageFile(null);
                      setImagePreview(null);
                      setRemoveImage(true);
                    }}
                    className="absolute top-1.5 right-1.5 px-2 py-0.5 text-xs font-semibold rounded-lg bg-white/90 text-rose-600 hover:bg-white"
                  >
                    Remove
                  </button>
                </div>
              )}
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={(e) => {
                  const f = e.target.files?.[0] || null;
                  if (f && f.size > 5 * 1024 * 1024) {
                    alert("Image must be 5 MB or smaller.");
                    e.target.value = "";
                    return;
                  }
                  setImageFile(f);
                  setRemoveImage(false);
                  setImagePreview(f ? URL.createObjectURL(f) : null);
                }}
                className="block w-full text-xs text-slate-600 dark:text-slate-300 file:mr-3 file:px-3 file:py-1.5 file:rounded-lg file:border-0 file:bg-slate-100 file:text-slate-700 file:font-semibold hover:file:bg-slate-200"
              />
            </div>
          </div>

          <DialogFooter className="border-t border-slate-200 dark:border-slate-800 pt-3 flex items-center justify-between gap-3">
            {editId ? (
              <button
                type="button"
                onClick={() => {
                  setShowDialog(false);
                  return deleteHoliday(editId);
                }}
                className="text-xs font-semibold text-rose-600 hover:text-rose-700 transition-colors"
              >
                Delete
              </button>
            ) : <div />}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowDialog(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={saveHoliday}
                disabled={actionLoading || !name || !date || !type}
                className="flex items-center gap-1.5 px-5 py-2 bg-[var(--portal-primary-color)] hover:bg-purple-800 text-white text-xs font-semibold rounded-xl transition-colors disabled:opacity-50 shadow-xs cursor-pointer"
              >
                {actionLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle className="w-3.5 h-3.5" />}
                <span>{editId ? "Update" : "Save Holiday"}</span>
              </button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── 5. WEEKEND OVERRIDE MODAL ── */}
      <Dialog open={showOverrideDialog} onOpenChange={setShowOverrideDialog}>
        <DialogContent className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white rounded-2xl">
          <DialogHeader className="mb-1">
            <DialogTitle className="text-lg font-semibold">Mark Weekend as Working Day</DialogTitle>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Select a Saturday or Sunday to designate as an official working day (e.g. compensatory working day).
            </p>
          </DialogHeader>

          <div className="space-y-4 py-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Weekend Date *
              </label>
              <input
                type="date"
                value={overrideDate}
                onChange={(e) => setOverrideDate(e.target.value)}
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-sm rounded-xl px-3.5 py-2.5 outline-none focus:border-purple-500 transition-colors"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Reason / Note *
              </label>
              <input
                type="text"
                value={overrideReason}
                onChange={(e) => setOverrideReason(e.target.value)}
                placeholder="e.g. Compensatory working day for Friday holiday"
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white text-sm rounded-xl px-3.5 py-2.5 outline-none focus:border-purple-500 placeholder:text-slate-400 transition-colors"
              />
            </div>
          </div>

          <DialogFooter className="border-t border-slate-200 dark:border-slate-800 pt-3 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowOverrideDialog(false)}
              className="px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={saveOverride}
              disabled={actionLoading || !overrideDate}
              className="flex items-center gap-1.5 px-5 py-2 bg-purple-600 hover:bg-purple-700 text-white text-xs font-semibold rounded-xl transition-colors disabled:opacity-50 shadow-xs cursor-pointer"
            >
              {actionLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle className="w-3.5 h-3.5" />}
              <span>Save Working Day</span>
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── 6. MANAGE ALL HOLIDAYS & OVERRIDES — FULL-HEIGHT SIDE PANEL ── */}
      {showManageModal && (() => {
        // Compute weekends for the selected manage month
        const mStart = startOfMonth(new Date(manageOverrideYear, manageOverrideMonth, 1));
        const mEnd = endOfMonth(mStart);
        const weekendsInMonth = eachDayOfInterval({ start: mStart, end: mEnd })
          .filter((d) => d.getDay() === 0 || d.getDay() === 6);
        return (
          <Portal>
            <div className="fixed inset-0 z-[99998] overflow-hidden">
              {/* Backdrop */}
              <div
                className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200"
                onClick={() => setShowManageModal(false)}
              />
              {/* Full-height panel */}
              <div
                role="dialog"
                aria-modal="true"
                className="fixed inset-y-0 right-0 w-full max-w-xl bg-white dark:bg-slate-900 shadow-2xl flex flex-col border-l border-slate-200 dark:border-slate-800 z-[99999] animate-in slide-in-from-right duration-300"
              >
                {/* Header */}
                <div className="p-5 border-b border-slate-100 dark:border-slate-800 bg-gradient-to-b from-purple-50/80 to-white dark:from-slate-800 dark:to-slate-900 shrink-0">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[var(--portal-primary-color)] dark:text-purple-300">Admin</p>
                      <h2 className="text-lg font-semibold text-slate-900 dark:text-white leading-tight mt-0.5">Manage Holidays &amp; Overrides</h2>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {manageTab === "holidays" && (
                        <button
                          type="button"
                          onClick={() => { setShowManageModal(false); openNewHoliday(); }}
                          className="flex items-center gap-1.5 px-3 py-1.5 bg-[var(--portal-primary-color)] hover:bg-purple-800 text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer shadow-xs"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Add Holiday
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setShowManageModal(false)}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                      >
                        <X className="w-5 h-5" />
                      </button>
                    </div>
                  </div>
                  {/* Tabs */}
                  <div className="flex items-center gap-2 mt-4">
                    <button
                      type="button"
                      onClick={() => setManageTab("holidays")}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                        manageTab === "holidays" ? "bg-[var(--portal-primary-color)] text-white" : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                      }`}
                    >
                      Holidays ({holidays.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setManageTab("overrides")}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                        manageTab === "overrides" ? "bg-purple-600 text-white" : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                      }`}
                    >
                      Weekend Overrides ({overrides.length})
                    </button>
                  </div>
                </div>

                {/* Body */}
                <div className="flex-1 overflow-y-auto">
                  {manageTab === "holidays" ? (
                    <div className="p-5 space-y-2">
                      {holidays.length === 0 ? (
                        <div className="text-center py-16">
                          <Gift3D className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto mb-3" />
                          <p className="text-sm font-semibold text-slate-500 dark:text-slate-400">No holidays added yet.</p>
                          <button
                            type="button"
                            onClick={() => { setShowManageModal(false); openNewHoliday(); }}
                            className="mt-4 flex items-center gap-1.5 px-4 py-2 bg-[var(--portal-primary-color)] text-white text-xs font-semibold rounded-xl mx-auto cursor-pointer hover:bg-purple-800 transition-colors"
                          >
                            <Plus className="w-3.5 h-3.5" /> Add First Holiday
                          </button>
                        </div>
                      ) : (
                        holidays.map((h) => (
                          <div
                            key={h.id}
                            className="flex items-center justify-between p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors"
                          >
                            <div className="min-w-0 flex-1 mr-3">
                              <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">{h.name}</p>
                              <p className="text-xs text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                                {h.date} &bull; {h.type || "Company Holiday"}
                              </p>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => { setShowManageModal(false); openEditHoliday(h); }}
                                className="p-1.5 text-slate-500 hover:text-[var(--portal-primary-color)] dark:hover:text-purple-300 rounded-lg hover:bg-purple-50 dark:hover:bg-purple-950/40 transition-colors cursor-pointer"
                                title="Edit"
                              >
                                <Edit className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => deleteHoliday(h.id)}
                                className="p-1.5 text-rose-500 hover:text-rose-700 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                                title="Delete"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  ) : (
                    <div className="p-5">
                      {/* Month + Year selector for weekend list */}
                      <div className="flex items-center gap-2 mb-4 p-3 bg-purple-50/60 dark:bg-purple-950/20 border border-purple-100 dark:border-purple-900/40 rounded-xl">
                        <CalendarIcon className="w-4 h-4 text-purple-600 shrink-0" />
                        <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 shrink-0">Select Month:</span>
                        <SelectCompat
                          value={manageOverrideMonth}
                          onChange={(e) => setManageOverrideMonth(Number(e.target.value))}
                          className="text-xs font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1.5 text-slate-800 dark:text-white focus:outline-none focus:border-purple-400 cursor-pointer"
                        >
                          {MONTH_NAMES.map((m, i) => <option key={i} value={i}>{m}</option>)}
                        </SelectCompat>
                        <SelectCompat
                          value={manageOverrideYear}
                          onChange={(e) => setManageOverrideYear(Number(e.target.value))}
                          className="text-xs font-semibold bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1.5 text-slate-800 dark:text-white focus:outline-none focus:border-purple-400 cursor-pointer"
                        >
                          {[2024, 2025, 2026, 2027, 2028].map((y) => <option key={y} value={y}>{y}</option>)}
                        </SelectCompat>
                      </div>

                      <p className="text-xs font-semibold text-slate-400 dark:text-slate-500 mb-2">
                        {weekendsInMonth.length} Weekends in {MONTH_NAMES[manageOverrideMonth]} {manageOverrideYear}
                      </p>

                      <div className="space-y-2">
                        {weekendsInMonth.map((day) => {
                          const ds = format(day, "yyyy-MM-dd");
                          const existing = overrides.find((o) => toDateKey(o.date) === ds);
                          const isExpanded = inlineOverrideDate === ds;
                          return (
                            <div
                              key={ds}
                              className={`rounded-xl border transition-colors ${
                                existing
                                  ? "border-purple-200 dark:border-purple-800/60 bg-purple-50/60 dark:bg-purple-950/20"
                                  : "border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-800/50"
                              }`}
                            >
                              <div className="flex items-center justify-between p-3.5">
                                <div className="min-w-0">
                                  <p className="text-sm font-semibold text-slate-900 dark:text-white">
                                    {format(day, "EEEE, dd MMMM yyyy")}
                                  </p>
                                  {existing ? (
                                    <p className="text-xs font-semibold text-purple-700 dark:text-purple-300 mt-0.5">
                                      ✓ Working Day &bull; {existing.reason || "Compensatory"}
                                    </p>
                                  ) : (
                                    <p className="text-xs text-rose-500 font-semibold mt-0.5">Weekend</p>
                                  )}
                                </div>
                                <div className="shrink-0 ml-3">
                                  {existing ? (
                                    <button
                                      type="button"
                                      onClick={() => deleteOverride(existing.id)}
                                      className="flex items-center gap-1 text-xs font-semibold text-rose-500 hover:text-rose-700 bg-rose-50 dark:bg-rose-950/40 border border-rose-200/60 dark:border-rose-800/40 px-2.5 py-1.5 rounded-lg hover:bg-rose-100 transition-colors cursor-pointer"
                                    >
                                      <Trash2 className="w-3 h-3" /> Revert to Weekend
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setInlineOverrideDate(isExpanded ? null : ds);
                                        setInlineOverrideReason("");
                                      }}
                                      className="flex items-center gap-1 text-xs font-semibold text-purple-600 dark:text-purple-400 bg-purple-50 dark:bg-purple-950/40 border border-purple-200/60 dark:border-purple-800/40 px-2.5 py-1.5 rounded-lg hover:bg-purple-100 transition-colors cursor-pointer"
                                    >
                                      <CalendarCheck2 className="w-3 h-3" />
                                      {isExpanded ? "Cancel" : "Mark Working"}
                                    </button>
                                  )}
                                </div>
                              </div>
                              {/* Inline expand: reason + save */}
                              {isExpanded && (
                                <div className="px-3.5 pb-3.5 pt-0 flex items-center gap-2">
                                  <input
                                    type="text"
                                    value={inlineOverrideReason}
                                    onChange={(e) => setInlineOverrideReason(e.target.value)}
                                    placeholder="Reason (e.g. Compensatory working day)"
                                    className="flex-1 text-xs bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg px-3 py-2 text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-purple-400 transition-colors"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => saveInlineOverride(ds)}
                                    disabled={inlineOverrideLoading}
                                    className="flex items-center gap-1.5 px-3 py-2 bg-purple-600 hover:bg-purple-700 text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer disabled:opacity-50 shrink-0"
                                  >
                                    {inlineOverrideLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : <CheckCircle className="w-3 h-3" />}
                                    Save
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </Portal>
        );
      })()}

      {/* ── 7. SUCCESS POPUP ── */}
      {showSuccess && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div
            className="absolute inset-0 bg-black/50 backdrop-blur-xs"
            onClick={() => setShowSuccess(false)}
          />
          <div className="relative w-full max-w-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl p-6 text-center z-10 space-y-3">
            <div className="w-12 h-12 rounded-full bg-emerald-100 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
              <CheckCircle3D data-tile="" className="w-6 h-6" />
            </div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              {successMessage}
            </h3>
            <button
              type="button"
              onClick={() => setShowSuccess(false)}
              className="w-full py-2 bg-[var(--portal-primary-color)] hover:bg-purple-800 text-white text-xs font-semibold rounded-xl transition-colors cursor-pointer shadow-xs"
            >
              Continue
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
