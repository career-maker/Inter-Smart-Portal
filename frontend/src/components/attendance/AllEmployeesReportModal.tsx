"use client";

import { useState } from "react";
import { format, startOfMonth, endOfMonth } from "date-fns";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2, Copy, Check, Search, AlertCircle, FileText } from "lucide-react";
import { FileSpreadsheet3D, Users3D } from "@/components/ui/icons3d";
import api from "@/services/api";
import { RoyalAvatar, RoyalName } from "@/components/ui/RoyalAvatar";
import {
  generateEmployeeReportText,
  WhatsAppIcon,
  openWhatsAppReport,
} from "@/components/employees/MonthlyReportModal";
import { EsslHoursTable } from "@/components/attendance/EsslHoursTable";

interface AllEmployeesReportModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function AllEmployeesReportModal({
  isOpen,
  onClose,
}: AllEmployeesReportModalProps) {
  const [reportMonth, setReportMonth] = useState(format(new Date(), "yyyy-MM"));
  const [startDate, setStartDate] = useState(
    format(startOfMonth(new Date()), "yyyy-MM-dd")
  );
  const [endDate, setEndDate] = useState(
    format(endOfMonth(new Date()), "yyyy-MM-dd")
  );

  const [rangeMode, setRangeMode] = useState<"month" | "custom">("month");
  const [view, setView] = useState<"hours" | "reports">("hours");
  // The range the shown figures were generated for; the date inputs may have moved on since.
  const [generatedRange, setGeneratedRange] = useState({ start: "", end: "" });
  const [isGenerating, setIsGenerating] = useState(false);
  const [employeesData, setEmployeesData] = useState<any[]>([]);
  const [hasGenerated, setHasGenerated] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [copiedAll, setCopiedAll] = useState(false);
  const [error, setError] = useState("");

  const handleMonthChange = (val: string) => {
    setReportMonth(val);
    if (val) {
      const d = new Date(val + "-01");
      if (!isNaN(d.getTime())) {
        setStartDate(format(startOfMonth(d), "yyyy-MM-dd"));
        setEndDate(format(endOfMonth(d), "yyyy-MM-dd"));
      }
    }
  };

  const handleGenerate = async () => {
    try {
      setIsGenerating(true);
      setError("");
      setCopiedId(null);
      setCopiedAll(false);

      const res = await api.get(
        `/reports/attendance-summary?start_date=${startDate}&end_date=${endDate}`,
        { timeout: 180000 } // a long custom range takes a while on the shared host
      );

      const data = res.data;
      if (!data || !data.data || data.data.length === 0) {
        throw new Error("No employee attendance data found for the selected period.");
      }

      setEmployeesData(data.data);
      setGeneratedRange({ start: startDate, end: endDate });
      setHasGenerated(true);
    } catch (err: any) {
      console.error("Generate all reports error:", err);
      const errMsg = err.response?.data?.message || err.message || "Failed to generate report";
      setError(
        errMsg === "Network Error"
          ? "Network Error: Server request timed out or was interrupted. Please ensure the latest backend changes are pulled on the server."
          : errMsg
      );
      setEmployeesData([]);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleCopyReport = async (emp: any) => {
    try {
      const text = generateEmployeeReportText(emp, generatedRange.start.slice(0, 7));
      await navigator.clipboard.writeText(text);
      setCopiedId(emp.id);
      setTimeout(() => {
        setCopiedId((prev) => (prev === emp.id ? null : prev));
      }, 2000);
    } catch (err) {
      console.error("Failed to copy report", err);
    }
  };

  const handleWhatsAppReport = (emp: any) => {
    try {
      const text = generateEmployeeReportText(emp, generatedRange.start.slice(0, 7));
      const phone = emp.phone || emp.contact_number || "";
      openWhatsAppReport(phone, text);
    } catch (err) {
      console.error("Failed to open WhatsApp report", err);
    }
  };

  const handleCopyAllReports = async () => {
    try {
      if (filteredEmployees.length === 0) return;
      const combined = filteredEmployees
        .map((emp) => generateEmployeeReportText(emp, generatedRange.start.slice(0, 7)))
        .join("\n\n==============================\n\n");
      await navigator.clipboard.writeText(combined);
      setCopiedAll(true);
      setTimeout(() => setCopiedAll(false), 2500);
    } catch (err) {
      console.error("Failed to copy all reports", err);
    }
  };

  const filteredEmployees = employeesData.filter((emp) => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return true;
    const name = `${emp.first_name || ""} ${emp.last_name || ""}`.toLowerCase();
    const code = (emp.employee_code || "").toLowerCase();
    const desig = (emp.designation || "").toLowerCase();
    const team = (emp.team?.name || "").toLowerCase();
    return (
      name.includes(q) ||
      code.includes(q) ||
      desig.includes(q) ||
      team.includes(q)
    );
  });

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="w-full sm:max-w-3xl md:max-w-4xl lg:max-w-5xl h-screen max-h-screen flex flex-col p-0 gap-0 overflow-hidden font-sans">
        {/* Header */}
        <DialogHeader className="p-6 pb-4 border-b border-slate-100 dark:border-slate-800 bg-gradient-to-r from-purple-50/50 via-white to-transparent dark:from-slate-900 dark:via-slate-900 dark:to-slate-800 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[var(--portal-primary-color)]/10 dark:bg-purple-950/50 flex items-center justify-center text-[var(--portal-primary-color)] dark:text-purple-300 border border-[var(--portal-primary-color)]/20 dark:border-purple-800/40 shrink-0">
              <FileSpreadsheet3D data-tile="" className="w-5 h-5" />
            </div>
            <div>
              <DialogTitle className="text-xl font-semibold text-slate-900 dark:text-white">
                All Employees Attendance Report
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                ESSL hours per month and attendance text reports for all active employees, for a month or any date range.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {/* Date Controls & Action Bar */}
        <div className="p-6 pb-4 border-b border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 space-y-4 shrink-0">
          <fieldset className="flex flex-wrap items-center gap-4">
            <legend className="sr-only">Period type</legend>
            {([["month", "Single month"], ["custom", "Custom range"]] as const).map(([value, label]) => (
              <label key={value} className="flex items-center gap-2 text-sm font-medium text-slate-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="radio"
                  name="report-range-mode"
                  checked={rangeMode === value}
                  onChange={() => {
                    setRangeMode(value);
                    if (value === "month") handleMonthChange(reportMonth);
                  }}
                />
                {label}
              </label>
            ))}
          </fieldset>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {rangeMode === "month" ? (
              <div className="space-y-1.5">
                <Label htmlFor="report-month" className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Report Month
                </Label>
                <Input
                  id="report-month"
                  type="month"
                  value={reportMonth}
                  onChange={(e) => handleMonthChange(e.target.value)}
                  className="bg-white dark:bg-slate-800 text-sm"
                />
              </div>
            ) : (
              <>
            <div className="space-y-1.5">
              <Label htmlFor="report-from" className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                From Date
              </Label>
              <Input
                id="report-from"
                type="date"
                value={startDate}
                max={endDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="bg-white dark:bg-slate-800 text-sm"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="report-to" className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                To Date
              </Label>
              <Input
                id="report-to"
                type="date"
                value={endDate}
                min={startDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="bg-white dark:bg-slate-800 text-sm"
              />
            </div>
              </>
            )}
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-1">
            <Button
              onClick={handleGenerate}
              disabled={isGenerating || !startDate || !endDate || endDate < startDate}
              className="w-full sm:w-auto bg-[var(--portal-primary-color)] hover:bg-[var(--portal-hover-color)] text-white font-semibold text-sm shadow-sm gap-2"
            >
              {isGenerating ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Generating Reports for All Employees...
                </>
              ) : (
                <>
                  <FileText className="h-4 w-4" />
                  Generate All Reports
                </>
              )}
            </Button>

            {hasGenerated && employeesData.length > 0 && (
              <div className="flex items-center gap-3 w-full sm:w-auto justify-end">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Total: <strong className="text-slate-800 dark:text-slate-200">{employeesData.length}</strong> employees
                </span>
                <button
                  type="button"
                  onClick={handleCopyAllReports}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 hover:text-slate-900 dark:hover:text-white transition cursor-pointer shadow-2xs"
                >
                  {copiedAll ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                      <span>All Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5 text-slate-500" />
                      <span>Copy All Reports</span>
                    </>
                  )}
                </button>
              </div>
            )}
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 flex items-center gap-2 text-rose-700 dark:text-rose-300 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </div>

        {/* Content Area: Table with 2 Columns (1. Employee Name 2. Report) */}
        <div className="flex-1 min-h-0 overflow-y-auto p-6 space-y-4">
          {!hasGenerated ? (
            <div className="text-center py-16 px-4">
              <div className="w-12 h-12 rounded-2xl bg-purple-50 dark:bg-purple-950/40 border border-purple-100 dark:border-purple-900/40 flex items-center justify-center text-[var(--portal-primary-color)] dark:text-purple-300 mx-auto mb-3">
                <FileSpreadsheet3D data-tile="" className="w-6 h-6" />
              </div>
              <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                Ready to Generate All Employee Reports
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
                Select the report month and date range above, then click &quot;Generate All Reports&quot; to view and copy individual attendance reports.
              </p>
            </div>
          ) : isGenerating ? (
            <div className="flex flex-col items-center justify-center py-16 gap-3">
              <Loader2 className="h-8 w-8 animate-spin text-[var(--portal-primary-color)] dark:text-purple-400" />
              <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
                Calculating attendance, holidays, leaves, and biometric logs for all employees...
              </p>
            </div>
          ) : employeesData.length === 0 ? (
            <div className="text-center py-12 px-4">
              <Users3D className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto mb-2 opacity-50" />
              <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                No employee attendance records found
              </p>
            </div>
          ) : (
            <>
              <div className="flex gap-1 rounded-lg bg-slate-100 dark:bg-slate-800 p-1 w-fit" role="group" aria-label="Report view">
                {([["hours", "ESSL hours"], ["reports", "Text reports"]] as const).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={view === value}
                    onClick={() => setView(value)}
                    className={`px-3 py-1.5 rounded-md text-xs font-semibold cursor-pointer ${
                      view === value ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs" : "text-slate-600 dark:text-slate-300"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {/* Search Box */}
              <div className="relative">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  placeholder="Search employee by name, code, designation..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-10 pr-4 py-2 bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white text-xs placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-[var(--portal-primary-color)]/40 dark:focus:ring-purple-400/40 transition"
                />
              </div>

              {view === "hours" ? (
                <EsslHoursTable employees={filteredEmployees} start={generatedRange.start} end={generatedRange.end} />
              ) : (
              /* 2-Column Table */
              <div className="border border-slate-200 dark:border-slate-700/80 rounded-xl overflow-x-auto shadow-xs bg-white dark:bg-slate-900">
                <table className="w-full text-left text-sm border-collapse min-w-[520px]">
                  <thead className="sticky top-0 z-10 bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-700 text-xs uppercase font-semibold text-slate-500 dark:text-slate-400">
                    <tr>
                      <th className="py-3 px-4 sm:px-5">1. Employee Name</th>
                      <th className="py-3 px-4 sm:px-5 text-right whitespace-nowrap">2. Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900">
                    {filteredEmployees.length === 0 ? (
                      <tr>
                        <td colSpan={2} className="py-8 text-center text-xs text-slate-400">
                          No employees match &quot;{searchQuery}&quot;
                        </td>
                      </tr>
                    ) : (
                      filteredEmployees.map((emp) => (
                        <tr
                          key={emp.id}
                          className="hover:bg-purple-50/30 dark:hover:bg-purple-950/20 transition-colors"
                        >
                          {/* Column 1: Employee Name */}
                          <td className="py-3.5 px-4 sm:px-5">
                            <div className="flex items-center gap-3">
                              <RoyalAvatar
                                src={emp.profile_photo_path}
                                name={`${emp.first_name} ${emp.last_name}`}
                                userId={emp.id}
                                employeeCode={emp.employee_code}
                                className="w-9 h-9 rounded-full shrink-0 border border-slate-200 dark:border-slate-700"
                              />
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <RoyalName
                                    name={`${emp.first_name} ${emp.last_name}`}
                                    userId={emp.id}
                                    employeeCode={emp.employee_code}
                                    className="font-semibold text-slate-900 dark:text-white text-sm truncate"
                                  />
                                  <span className="font-mono text-xs px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-medium shrink-0">
                                    ID: {emp.employee_code || "—"}
                                  </span>
                                </div>
                                <p className="text-xs text-slate-400 truncate mt-0.5">
                                  {emp.designation || "Team Member"} {emp.team?.name ? `• ${emp.team.name}` : ""}
                                </p>
                              </div>
                            </div>
                          </td>

                          {/* Column 2: Actions (Copy & WhatsApp buttons) */}
                          <td className="py-3.5 px-4 sm:px-5 text-right whitespace-nowrap">
                            <div className="flex items-center justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => handleCopyReport(emp)}
                                className={`inline-flex items-center justify-center gap-1.5 h-8 px-2.5 sm:px-3 rounded-lg text-xs font-semibold border transition cursor-pointer shadow-2xs shrink-0 ${
                                  copiedId === emp.id
                                    ? "bg-emerald-600 border-emerald-600 text-white hover:bg-emerald-700"
                                    : "bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 hover:text-slate-900 dark:hover:text-white hover:border-slate-300 dark:hover:border-slate-600"
                                }`}
                                title="Copy monthly attendance report as text"
                              >
                                {copiedId === emp.id ? (
                                  <>
                                    <Check className="w-3.5 h-3.5 text-white" />
                                    <span>Copied</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                                    <span>Copy</span>
                                  </>
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleWhatsAppReport(emp)}
                                className="inline-flex items-center justify-center gap-1.5 h-8 px-2.5 sm:px-3 rounded-lg text-xs font-semibold bg-[#25D366] hover:bg-[#20ba5a] active:bg-[#1da851] text-white shadow-2xs transition cursor-pointer border-none shrink-0"
                                title={
                                  emp.phone || emp.contact_number
                                    ? `Send via WhatsApp to ${emp.phone || emp.contact_number}`
                                    : "Send via WhatsApp (choose contact)"
                                }
                              >
                                <WhatsAppIcon className="w-3.5 h-3.5 fill-white shrink-0" />
                                <span>WhatsApp</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              )}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
