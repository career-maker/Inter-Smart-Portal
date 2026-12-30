"use client";

import { SelectCompat } from "@/components/ui/SelectCompat";
import React, { useState, useEffect, useRef, useCallback } from "react";
import { differenceInDays, format, parseISO } from "date-fns";
import {
  Users, Clock, CheckCircle2, AlertTriangle, PlayCircle, Copy, Download, Image as ImageIcon,
  Check, X, Loader2, Lock, Layers,
} from "lucide-react";
import { FileText3D, Image3D } from "@/components/ui/icons3d";
import api from "@/services/api";
import { useAuthStore } from "@/store/auth";
import { Portal } from "@/components/ui/portal";
import { QRCodeSVG } from "qrcode.react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";

const REPORT_BASE_URL = "https://www.workplace.intersmart.in/tracker-report";

export interface DailyReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultDate?: string;
}

export function DailyReportModal({
  isOpen,
  onClose,
  defaultDate,
}: DailyReportModalProps) {
  const { user } = useAuthStore();
  const isSuperAdmin = user?.role === "Super Admin";
  const isAdmin = user?.role === "Admin";
  const isTeamLead = user?.role === "Team Lead" || !!user?.is_secondary_lead; // view only for a secondary lead
  const isEmployee = !isSuperAdmin && !isAdmin && !isTeamLead;
  const loggedInUserName = user ? `${user.first_name || ""} ${user.last_name || ""}`.trim() : "Employee";

  // Selected parameters
  const [selectedDate, setSelectedDate] = useState(
    defaultDate || format(new Date(), "yyyy-MM-dd")
  );
  const [reportType, setReportType] = useState<string>(
    isEmployee ? "my_daily" : "full_team_daily"
  );
  const [selectedTeamId, setSelectedTeamId] = useState<number | null>(null);
  const [selectedUserId, setSelectedUserId] = useState<number | null>(null);
  const [includeTimeTracking, setIncludeTimeTracking] = useState<boolean>(false);
  const [includeVerification, setIncludeVerification] = useState<boolean>(false);

  // Data & loading state
  const [reportData, setReportData] = useState<any>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [copySuccess, setCopySuccess] = useState<boolean>(false);
  const [imageModalOpen, setImageModalOpen] = useState<boolean>(false);
  const [generatedImageUrl, setGeneratedImageUrl] = useState<string | null>(null);
  const [imageGenerating, setImageGenerating] = useState<boolean>(false);
  const [imageCopied, setImageCopied] = useState<boolean>(false);

  const [shareError, setShareError] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // Set default report type based on role whenever modal opens or role is detected
  useEffect(() => {
    if (isOpen) {
      setReportType(isEmployee ? "my_daily" : "full_team_daily");
    }
  }, [isOpen, isEmployee]);

  // Fetch report data
  const fetchReport = useCallback(async () => {
    if (!isOpen) return;
    setLoading(true);
    try {
      const params: any = {
        date: selectedDate,
        report_type: reportType,
        include_time_tracking: includeTimeTracking ? 1 : 0,
      };

      if (selectedTeamId && !isEmployee) {
        params.team_id = selectedTeamId;
      }
      if (reportType === "individual_member" && !isEmployee) {
        if (selectedUserId) {
          params.user_id = selectedUserId;
        }
      }

      const res = await api.get("/project-tasks/daily-report", { params });
      setReportData(res.data);

      if (res.data?.team?.id && !selectedTeamId) {
        setSelectedTeamId(res.data.team.id);
      }
      if (res.data?.team_members?.length > 0 && !selectedUserId) {
        setSelectedUserId(res.data.team_members[0].id);
      }
    } catch (err) {
      console.error("Failed to load daily report", err);
    } finally {
      setLoading(false);
    }
  }, [isOpen, selectedDate, reportType, selectedTeamId, selectedUserId, includeTimeTracking, isEmployee]);

  useEffect(() => {
    if (isOpen) {
      fetchReport();
    }
  }, [isOpen, fetchReport]);

  if (!isOpen) return null;

  const isSingleMemberScope = isEmployee || reportType === "my_daily" || reportType === "my_tomorrow" || reportType === "individual_member";

  // Date context helpers — compare selected date to today (IST)
  const todayStr = format(new Date(), "yyyy-MM-dd");
  const isToday = selectedDate === todayStr;
  const isFutureDate = selectedDate > todayStr;

  const formatShortDate = (d?: string | null): string => {
    if (!d) return "—";
    try {
      const clean = d.split("T")[0];
      const dt = parseISO(clean);
      if (isNaN(dt.getTime())) return d;
      return format(dt, "dd MMM yyyy");
    } catch {
      return String(d);
    }
  };

  // Generate plain text report (WhatsApp-friendly, simple format)
  const generateTextReport = (): string => {
    if (!reportData) return "";

    const dateShort = format(parseISO(reportData.date || selectedDate), "dd MMM yyyy");
    const summary = reportData.summary || {};
    const RULE = "━━━━━━━━━━━━━━━━━━";

    const ymd = (d?: string | null) => {
      const dt = d ? parseISO(d.split("T")[0]) : null;
      return dt && !isNaN(dt.getTime()) ? dt : null;
    };
    // Plain-label lines, no leading spaces or icons: WhatsApp renders these consistently.
    const taskBlock = (t: any, n: number | string): string => {
      const start = ymd(t.start_date);
      const due = ymd(t.due_date);
      let s = `*${n}. ${t.project_name ? `${t.project_name} – ` : ""}${t.title}*\n`;
      s += `Status: ${t.status}${t.is_completed_overdue ? " (completed late)" : ""}\n`;
      s += `Priority: ${t.priority}\n`;
      if (start || due) {
        let range = "";
        if (start && due) {
          range = format(start, "MMM yyyy") === format(due, "MMM yyyy") && start.getDate() !== due.getDate()
            ? `${format(start, "dd")}–${format(due, "dd MMM")}`
            : start.getTime() === due.getTime() ? format(due, "dd MMM") : `${format(start, "dd MMM")} – ${format(due, "dd MMM")}`;
        } else range = format((start || due)!, "dd MMM");
        const days = start && due ? differenceInDays(due, start) : 0;
        s += `Timeline: ${range}${days > 0 ? ` (${days} Day${days === 1 ? "" : "s"})` : ""}\n`;
      }
      if (t.is_overdue || t.is_completed_overdue) s += `Delay: +${t.delay_days} day(s)\n`;
      return s + "\n";
    };
    const counts = (total: number, done: number, active: number, pending: number) =>
      `Tasks: ${total} | Completed: ${done} | In Progress: ${active} | Pending: ${pending}\n`;
    const timeLine = (id: number) => {
      const tt = includeTimeTracking ? reportData.time_tracking?.[id] : null;
      return tt ? `Attendance: ${tt.check_in} – ${tt.check_out} | Hours: ${tt.working_hours}\n` : "";
    };

    let text = "";

    if (isSingleMemberScope) {
      const member = reportData.member_reports?.[0] || {};
      const title =
        reportType === "my_tomorrow" || isFutureDate ? "WORK SCHEDULE" : isToday ? "TODAY'S WORK REPORT" : "DAILY WORK REPORT";
      text += `📊 *${title}*\n${dateShort}\n${RULE}\n\n`;
      text += `*${member.name || loggedInUserName}*\n${member.designation || user?.designation || "Team Member"}\n\n`;
      text += counts(summary.total_tasks || 0, summary.completed || 0, summary.in_progress || 0, summary.pending || 0);
      text += timeLine(member.user_id || user?.id || 0);
      text += `${RULE}\n\n`;
      const tasks = member.tasks || reportData.tasks || [];
      if (tasks.length === 0) text += `No tasks for this date\n`;
      else tasks.forEach((t: any, i: number) => { text += taskBlock(t, i + 1); });
    } else {
      const title =
        reportType === "tomorrow_team" || isFutureDate ? "TEAM WORK SCHEDULE"
        : reportType === "full_tracker" ? "TEAM TASK TRACKER"
        : isToday ? "TEAM TODAY'S WORK REPORT" : "TEAM DAILY WORK REPORT";
      text += `📊 *${title}*\n${dateShort}\n${RULE}\n\n`;
      text += `*Team:* ${reportData.team?.name || "Team"} (${summary.total_members || 0} Members)\n`;
      text += counts(summary.total_tasks || 0, summary.completed || 0, summary.in_progress || 0, summary.pending || 0);
      text += `${RULE}\n\n`;

      const members = reportData.member_reports || [];
      if (members.length === 0) text += `No member data available\n`;
      members.forEach((m: any, mi: number) => {
        const pending = Math.max(0, (m.total_tasks || 0) - (m.completed_count || 0) - (m.in_progress_count || 0));
        text += `*${mi + 1}. ${m.name}* – ${m.designation || "Member"}\n`;
        text += counts(m.total_tasks || 0, m.completed_count || 0, m.in_progress_count || 0, pending);
        text += timeLine(m.user_id);
        text += "\n";
        (m.tasks || []).forEach((t: any, i: number) => { text += taskBlock(t, `${mi + 1}.${i + 1}`); });
        text += `${RULE}\n\n`;
      });
    }

    return text.trimEnd();
  };

  const reportTitleText = (): string =>
      reportType === "my_tomorrow" ? "Tomorrow's Work Schedule"
      : reportType === "tomorrow_team" ? "Team Tomorrow's Schedule"
      : reportType === "full_tracker" ? "Team Full Task Tracker"
      : reportType === "individual_member"
        ? isToday ? "Individual Member Today's Report" : isFutureDate ? "Individual Member Work Schedule" : "Individual Member Daily Report"
      : isSingleMemberScope
        ? isToday ? "Today's Work Report" : isFutureDate ? "Work Schedule for the Day" : "Daily Work Report"
      : isToday ? "Team Today's Work Report" : isFutureDate ? "Team Work Schedule for the Day" : "Team Daily Work Report";

  // Generate Image Report (canvas, 3x). Editorial layout: hairline rows, no emoji, tracked caps labels.
  const generateImageReport = async () => {
    if (!reportData) return;
    setImageGenerating(true);
    setShareError(null);

    // Server builds + stores the report and returns a unique id; the image is drawn from that exact copy so QR page == image.
    let rd: any = reportData, publicId = "";
    if (includeVerification) try {
      const res = await api.post("/project-tasks/daily-report/share", {
        date: selectedDate,
        report_type: reportType,
        include_time_tracking: includeTimeTracking ? 1 : 0,
        title: reportTitleText(),
        ...(selectedTeamId && !isEmployee ? { team_id: selectedTeamId } : {}),
        ...(reportType === "individual_member" && !isEmployee && selectedUserId ? { user_id: selectedUserId } : {}),
      });
      rd = res.data.data;
      publicId = res.data.public_id;
    } catch (e) {
      console.error("Report share failed", e);
      setShareError("Could not create the verified report image. Please try again.");
      setImageGenerating(false);
      return;
    }
    const verifyUrl = `${REPORT_BASE_URL}/${publicId}`;

    // Make sure the web font is ready before measuring/drawing, else canvas silently falls back.
    try {
      await Promise.all(["400", "500", "600", "700"].map((w) => document.fonts.load(`${w} 12px Inter`)));
    } catch { /* fall back to system stack */ }

    const FONT = `Inter, "Segoe UI", -apple-system, BlinkMacSystemFont, Roboto, "Helvetica Neue", Arial, sans-serif`;
    const f = (weight: number, size: number) => `${weight} ${size}px ${FONT}`;
    const INK = "#0b1220", TEXT = "#334155", MUTED = "#64748b", FAINT = "#94a3b8";
    const LINE = "#cbd5e1", HAIR = "#cbd5e1", HEAD_BG = "#e8eef5", GRID = "#94a3b8", BRAND = "#00806E", BRAND_TINT = "#e6f3f1";

    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) { setImageGenerating(false); return; }

    const scale = 3;
    const width = 1000;
    const mx = 48;
    const tw = width - mx * 2; // 904
    const colWidths = [40, 366, 96, 200, 202];
    const colX: number[] = [];
    colWidths.reduce((acc, w) => { colX.push(acc); return acc + w; }, mx);

    // Team image: skip members with no tasks for the day instead of drawing an empty table for them.
    const memberReports = isSingleMemberScope
      ? rd.member_reports || []
      : (rd.member_reports || []).filter((m: any) => (m.tasks?.length || 0) > 0);
    const ROW_H = 84, TH_H = 40, BANNER_H = 56, MEMBER_GAP = 34, TT_H = 40;

    // ── height ──
    let H = 132 + 84 + 28; // header + KPI strip + gap
    if (isSingleMemberScope) {
      const n = Math.max(1, (memberReports[0]?.tasks || rd.tasks || []).length);
      if (includeTimeTracking) H += TT_H + 14;
      H += TH_H + n * ROW_H;
    } else {
      if (memberReports.length === 0) H += ROW_H;
      memberReports.forEach((m: any) => {
        H += BANNER_H + TH_H + Math.max(1, m.tasks?.length || 0) * ROW_H + MEMBER_GAP;
        if (includeTimeTracking) H += TT_H;
      });
    }
    H += includeVerification ? 150 : 56; // footer (QR block only when selected)

    canvas.width = width * scale;
    canvas.height = Math.ceil(H * scale);
    ctx.scale(scale, scale);
    ctx.textBaseline = "alphabetic";
    ctx.imageSmoothingQuality = "high";

    // ── helpers ──
    const setTrack = (px: number) => { if ("letterSpacing" in ctx) (ctx as any).letterSpacing = `${px}px`; };
    const rr = (x: number, y: number, w: number, h: number, r: number) => {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.arcTo(x + w, y, x + w, y + h, r);
      ctx.arcTo(x + w, y + h, x, y + h, r);
      ctx.arcTo(x, y + h, x, y, r);
      ctx.arcTo(x, y, x + w, y, r);
      ctx.closePath();
    };
    const hline = (y: number, color = LINE, x1 = mx, x2 = mx + tw) => {
      ctx.strokeStyle = color; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x1, Math.round(y) + 0.5); ctx.lineTo(x2, Math.round(y) + 0.5); ctx.stroke();
    };
    const dot = (x: number, y: number, r: number, color: string) => {
      ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    };
    const text = (s: string, x: number, y: number, font: string, color: string, align: CanvasTextAlign = "left", track = 0) => {
      ctx.font = font; ctx.fillStyle = color; ctx.textAlign = align; setTrack(track);
      ctx.fillText(s, x, y); setTrack(0); ctx.textAlign = "left";
    };
    const fit = (s: string, maxW: number, font: string) => {
      ctx.font = font; setTrack(0);
      if (ctx.measureText(s).width <= maxW) return s;
      let out = s;
      while (out.length > 1 && ctx.measureText(out + "…").width > maxW) out = out.slice(0, -1);
      return out.trimEnd() + "…";
    };

    // ── background + brand bar ──
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, H);
    ctx.fillStyle = BRAND;
    ctx.fillRect(0, 0, width, 6);

    // ── header ──
    text("INTER SMART WORKPLACE", mx, 46, f(700, 11), BRAND, "left", 1.6);

    const reportTitle = reportTitleText();
    text(reportTitle, mx, 80, f(700, 28), INK);

    const dateObj = parseISO(rd.date || selectedDate);
    const entityName = isSingleMemberScope
      ? `${rd.member_reports?.[0]?.name || loggedInUserName}  ·  ${rd.team?.name || "Inter Smart"}`
      : `${rd.team?.name || "Department"}  ·  Inter Smart Portal`;
    text(entityName, mx, 104, f(500, 13), MUTED);

    // right: big date
    text(format(dateObj, "dd MMM yyyy"), width - mx, 76, f(700, 22), INK, "right");
    text(format(dateObj, "EEEE").toUpperCase(), width - mx, 98, f(600, 11), MUTED, "right", 1.6);

    hline(122, LINE);

    // ── KPI strip ──
    const summary = rd.summary || {};
    const kpiY = 144, kpiH = 76;
    const metrics = [
      { label: "TOTAL TASKS", val: summary.total_tasks || 0, color: INK, dot: "#475569" },
      { label: "COMPLETED", val: summary.completed || 0, color: "#047857", dot: "#10b981" },
      { label: "IN PROGRESS", val: summary.in_progress || 0, color: "#1d4ed8", dot: "#3b82f6" },
      { label: "PENDING", val: summary.pending || 0, color: "#6d28d9", dot: "#8b5cf6" },
      { label: "OVERDUE", val: summary.overdue || 0, color: "#b91c1c", dot: "#ef4444" },
    ];
    ctx.fillStyle = "#f7f9fc"; rr(mx, kpiY, tw, kpiH, 12); ctx.fill();
    ctx.strokeStyle = LINE; ctx.lineWidth = 1; rr(mx + 0.5, kpiY + 0.5, tw - 1, kpiH - 1, 12); ctx.stroke();
    const kw = tw / metrics.length;
    metrics.forEach((m, i) => {
      const kx = mx + i * kw;
      if (i > 0) { ctx.strokeStyle = LINE; ctx.beginPath(); ctx.moveTo(Math.round(kx) + 0.5, kpiY + 16); ctx.lineTo(Math.round(kx) + 0.5, kpiY + kpiH - 16); ctx.stroke(); }
      dot(kx + 26, kpiY + 24, 3.5, m.dot);
      text(m.label, kx + 36, kpiY + 28, f(700, 11.5), TEXT, "left", 1);
      text(String(m.val), kx + 24, kpiY + 62, f(700, 32), m.color);
    });

    let y = kpiY + kpiH + 28;

    // ── table pieces ──
    const drawTableHeader = (yy: number) => {
      const base = yy + 25, pad = 12;
      ctx.fillStyle = HEAD_BG; ctx.fillRect(mx, yy, tw, TH_H);
      text("#", colX[0] + colWidths[0] / 2, base, f(700, 12), TEXT, "center", 1);
      text("TASK / DELIVERABLE", colX[1] + pad, base, f(700, 12), TEXT, "left", 1);
      text("PRIORITY", colX[2] + pad, base, f(700, 12), TEXT, "left", 1);
      text("TIMELINE", colX[3] + pad, base, f(700, 12), TEXT, "left", 1);
      text("STATUS", colX[4] + pad, base, f(700, 12), TEXT, "left", 1);
    };
    // Full table borders: outer box + a vertical line between every column (skipped for the empty-state row).
    const drawGrid = (top: number, bottom: number, vertical = true) => {
      ctx.strokeStyle = GRID; ctx.lineWidth = 1;
      ctx.strokeRect(mx + 0.5, Math.round(top) + 0.5, tw - 1, Math.round(bottom - top) - 1);
      if (!vertical) return;
      for (let i = 1; i < colX.length; i++) {
        ctx.beginPath(); ctx.moveTo(Math.round(colX[i]) + 0.5, top); ctx.lineTo(Math.round(colX[i]) + 0.5, bottom); ctx.stroke();
      }
      ctx.strokeStyle = GRID; ctx.beginPath(); ctx.moveTo(mx, Math.round(top + TH_H) + 0.5); ctx.lineTo(mx + tw, Math.round(top + TH_H) + 0.5); ctx.stroke();
    };

    const drawRow = (t: any, index: number, yy: number) => {
      const top = yy, mid = yy + ROW_H / 2, pad = 12;
      if (index % 2 === 1) { ctx.fillStyle = "#f6f8fb"; ctx.fillRect(mx, top, tw, ROW_H); }

      // #
      text(String(index + 1), colX[0] + colWidths[0] / 2, mid + 5, f(700, 15), TEXT, "center");

      // task: project (brand caps), title, note
      const taskW = colWidths[1] - pad * 2;
      text(fit(String(t.project_name || "Project").toUpperCase(), taskW, f(700, 11.5)), colX[1] + pad, top + 25, f(700, 11.5), BRAND, "left", 0.5);
      text(fit(t.title || "Task", taskW, f(700, 17)), colX[1] + pad, top + 49, f(700, 17), INK);
      const note = t.current_updates || t.description;
      text(fit(note ? String(note).replace(/\s+/g, " ") : `Task ID  #${t.id || "—"}`, taskW, f(500, 12.5)), colX[1] + pad, top + 69, f(500, 12.5), note ? TEXT : MUTED);

      // priority: dot + label
      const pty = String(t.priority || "Medium");
      const pc = pty === "Critical" ? "#dc2626" : pty === "High" ? "#ea580c" : pty === "Medium" ? "#d97706" : "#16a34a";
      dot(colX[2] + pad + 5, mid, 5, pc);
      text(pty, colX[2] + pad + 18, mid + 5, f(700, 14), INK);

      // timeline: label + value rows
      const rows: [string, string, string][] = [["Start", formatShortDate(t.start_date), TEXT], ["Due", formatShortDate(t.due_date), INK]];
      if (t.actual_completion_date) rows.push(["Done", formatShortDate(t.actual_completion_date), "#047857"]);
      const gap = 20, ty0 = mid - ((rows.length - 1) * gap) / 2 + 5;
      rows.forEach(([lab, val, col], i) => {
        text(lab.toUpperCase(), colX[3] + pad, ty0 + i * gap, f(700, 10.5), MUTED, "left", 0.6);
        text(val, colX[3] + pad + 52, ty0 + i * gap, f(lab === "Due" ? 700 : 600, 14), col);
      });

      // status pill + remark
      const isComp = t.status === "Completed";
      const isOvd = !!t.is_overdue;
      const sc = isComp ? { bg: "#d1fae5", fg: "#047857", dot: "#10b981" }
        : isOvd ? { bg: "#fee2e2", fg: "#b91c1c", dot: "#ef4444" }
        : t.status === "In Progress" ? { bg: "#dbeafe", fg: "#1d4ed8", dot: "#3b82f6" }
        : t.status === "On Hold" ? { bg: "#fee2e2", fg: "#b91c1c", dot: "#ef4444" }
        : { bg: "#e2e8f0", fg: "#475569", dot: "#94a3b8" };
      const label = String(isComp ? "Completed" : isOvd ? "Overdue" : t.status || "").toUpperCase();
      ctx.font = f(700, 12); setTrack(0.6);
      const lw = ctx.measureText(label).width; setTrack(0);
      const pw = Math.min(lw + 38, colWidths[4] - pad * 2), ph = 28, py = top + 14;
      ctx.fillStyle = sc.bg; rr(colX[4] + pad, py, pw, ph, 14); ctx.fill();
      dot(colX[4] + pad + 14, py + ph / 2, 3.5, sc.dot);
      text(label, colX[4] + pad + 26, py + 19, f(700, 12), sc.fg, "left", 0.6);

      let remark = "", rc = MUTED;
      if (t.is_completed_overdue) { remark = `Completed late  ·  +${t.delay_days}d`; rc = "#b91c1c"; }
      else if (isOvd) { remark = `${t.delay_days}d past due`; rc = "#b91c1c"; }
      else if (t.deviation) { remark = String(t.deviation); rc = "#b45309"; }
      else if (isComp) { remark = "Delivered on time"; rc = "#047857"; }
      if (remark) text(fit(remark, colWidths[4] - pad * 2, f(600, 12.5)), colX[4] + pad, top + 68, f(600, 12.5), rc);

      if (index < 1e9) hline(top + ROW_H, HAIR);
    };

    const drawEmpty = (yy: number, msg: string) => {
      text(msg, mx + tw / 2, yy + ROW_H / 2 + 5, f(600, 14), MUTED, "center");
    };

    const drawTimeBar = (yy: number, tt: any) => {
      ctx.fillStyle = "#f7f9fc"; rr(mx, yy, tw, TT_H, 8); ctx.fill();
      text("WORKING TIME", mx + 16, yy + 25, f(700, 12), BRAND, "left", 1);
      text(`In ${tt.check_in}   ·   Out ${tt.check_out}   ·   ${tt.working_hours}`, mx + 142, yy + 25, f(600, 14), TEXT);
    };

    // ── body ──
    if (isSingleMemberScope) {
      const member = memberReports[0] || {};
      const tasks = member.tasks || rd.tasks || [];
      const uid = member.user_id || user?.id || 0;
      if (includeTimeTracking && rd.time_tracking?.[uid]) { drawTimeBar(y, rd.time_tracking[uid]); y += TT_H + 14; }
      const tableTop = y;
      drawTableHeader(y); y += TH_H;
      if (tasks.length === 0) { drawEmpty(y, "No tasks recorded for this date"); y += ROW_H; }
      else tasks.forEach((t: any, i: number) => { drawRow(t, i, y); y += ROW_H; });
      drawGrid(tableTop, y, tasks.length > 0);
    } else {
      if (memberReports.length === 0) { drawEmpty(y, "No tasks recorded for this date"); y += ROW_H; }
      memberReports.forEach((m: any) => {
        // member banner: avatar + name + inline stats
        const initial = String(m.name || "U").trim().charAt(0).toUpperCase();
        dot(mx + 18, y + 22, 18, BRAND_TINT);
        text(initial, mx + 18, y + 27, f(700, 14), BRAND, "center");
        text(String(m.name || ""), mx + 46, y + 21, f(700, 17), INK);
        text(m.designation || "Member", mx + 46, y + 40, f(500, 13), MUTED);

        const stats: [string, string, number][] = [
          [`${m.completed_count} completed`, "#10b981", m.completed_count],
          [`${m.in_progress_count} in progress`, "#3b82f6", m.in_progress_count],
          [`${m.overdue_count} overdue`, "#ef4444", m.overdue_count],
        ];
        let sx = mx + tw;
        for (let i = stats.length - 1; i >= 0; i--) {
          const [lab, col] = stats[i];
          ctx.font = f(600, 13.5); setTrack(0);
          const w = ctx.measureText(lab).width;
          text(lab, sx, y + 28, f(600, 13.5), TEXT, "right");
          dot(sx - w - 10, y + 23, 3.5, col);
          sx -= w + 34;
        }
        text(`${m.total_tasks} ${m.total_tasks === 1 ? "TASK" : "TASKS"}`, sx + 8, y + 28, f(700, 12), MUTED, "right", 1);
        y += BANNER_H;

        if (includeTimeTracking && rd.time_tracking?.[m.user_id]) {
          drawTimeBar(y, rd.time_tracking[m.user_id]); y += TT_H;
        }

        const tableTop = y;
        drawTableHeader(y); y += TH_H;
        const mTasks = m.tasks || [];
        if (mTasks.length === 0) { drawEmpty(y, "No tasks assigned for this date"); y += ROW_H; }
        else mTasks.forEach((t: any, i: number) => { drawRow(t, i, y); y += ROW_H; });
        drawGrid(tableTop, y, mTasks.length > 0);
        y += MEMBER_GAP;
      });
    }

    // ── footer ──
    y += 4;
    hline(y, LINE);
    if (!includeVerification) {
      text(`Exported ${format(new Date(), "dd MMM yyyy, hh:mm a")}  ·  workplace.intersmart.in`, mx, y + 30, f(500, 12), MUTED);
    } else {
      const qrSize = 96, qy = y + 22;
      try {
        // Render the QR off-screen, then paint its modules as a vector path (no SVG-image decode, stays crisp at 3x).
        const host = document.createElement("div");
        const root = createRoot(host);
        flushSync(() => root.render(<QRCodeSVG value={verifyUrl} size={512} level="M" marginSize={0} bgColor="#ffffff" fgColor="#0b1220" />));
        const svgEl = host.querySelector("svg");
        const paths = host.querySelectorAll("path");
        const cells = Number((svgEl?.getAttribute("viewBox") || "0 0 0 0").split(/\s+/)[2]);
        const d = paths[paths.length - 1]?.getAttribute("d");
        root.unmount();
        if (!d || !cells) throw new Error("qr-empty");
        const qx = mx + tw - qrSize - 8;
        ctx.fillStyle = "#ffffff"; rr(mx + tw - qrSize - 16, qy - 8, qrSize + 16, qrSize + 16, 8); ctx.fill();
        ctx.strokeStyle = LINE; rr(mx + tw - qrSize - 15.5, qy - 7.5, qrSize + 15, qrSize + 15, 8); ctx.stroke();
        ctx.save(); ctx.translate(qx, qy); ctx.scale(qrSize / cells, qrSize / cells);
        ctx.fillStyle = "#0b1220"; ctx.fill(new Path2D(d)); ctx.restore();
      } catch (e) {
        console.error("QR draw failed", e);
        setShareError("QR code could not be drawn. Please try again.");
        setImageGenerating(false);
        return;
      }
      text("VERIFIED BY WORKPLACE", mx, qy + 8, f(700, 10), BRAND, "left", 1.4);
      text("Scan the QR code to open the saved record of this table on", mx, qy + 30, f(500, 12), TEXT);
      text("Inter Smart Workplace and confirm that it is genuine.", mx, qy + 47, f(500, 12), TEXT);
      text(`Report ID  ${publicId}`, mx, qy + 72, f(600, 11), MUTED);
      text(`Exported ${format(new Date(), "dd MMM yyyy, hh:mm a")}  ·  workplace.intersmart.in`, mx, qy + 90, f(500, 11), FAINT);
    }

    setGeneratedImageUrl(canvas.toDataURL("image/png"));
    setImageModalOpen(true);
    setImageGenerating(false);
  };

  const copyTextReport = async () => {
    const text = generateTextReport();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopySuccess(true);
      setTimeout(() => setCopySuccess(false), 3000);
    } catch (err) {
      console.error("Failed to copy text", err);
    }
  };

  const downloadImage = () => {
    if (!generatedImageUrl) return;
    const a = document.createElement("a");
    const fileName =
      isEmployee || reportType === "my_daily" || reportType === "my_tomorrow"
        ? `my_daily_report_${selectedDate}.png`
        : `team_daily_report_${selectedDate}.png`;
    a.href = generatedImageUrl;
    a.download = fileName;
    a.click();
  };

  const copyImageToClipboard = async () => {
    if (!generatedImageUrl) return;
    try {
      const res = await fetch(generatedImageUrl);
      const blob = await res.blob();
      await navigator.clipboard.write([
        new ClipboardItem({
          "image/png": blob,
        }),
      ]);
      setImageCopied(true);
      setTimeout(() => setImageCopied(false), 3000);
    } catch (err) {
      console.error("Failed to copy image to clipboard", err);
    }
  };

  const summary = reportData?.summary || {};

  if (!isOpen) return null;

  return (
    <Portal>
      {/* ── Main Daily Report Right-Side Drawer ── */}
      <div className="fixed inset-0 z-[99999] overflow-hidden font-sans" data-side-popup="true">
        <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-xs transition-opacity animate-in fade-in duration-200" onClick={onClose} />

        <div className="fixed inset-y-0 right-0 max-w-2xl sm:max-w-3xl w-full bg-white dark:bg-slate-900 shadow-2xl flex flex-col justify-between border-l border-slate-200 dark:border-slate-800 z-[99999] animate-in slide-in-from-right duration-300" data-side-popup="true">
          {/* Header Bar */}
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-gradient-to-r from-purple-50 via-white to-slate-50 dark:from-slate-900 dark:via-slate-900 dark:to-purple-950/30 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-purple-600 flex items-center justify-center text-white shadow-md shadow-purple-500/20">
                <FileText3D data-tile="" className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-lg font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                  <span>Daily Reports</span>
                  <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-purple-100 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300 border border-purple-200 dark:border-purple-800">
                    {isEmployee ? "Employee Mode" : isTeamLead ? "Team Lead Mode" : "Admin Mode"}
                  </span>
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {isEmployee
                    ? "Generate and export your personal daily work report."
                    : "Generate complete team work report or individual member reports."}
                </p>
              </div>
            </div>

            <button
              onClick={onClose}
              className="p-2 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Controls Bar */}
          <div className="p-5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 [&>*]:min-w-0">
              {/* 1. Report Type */}
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  Report Type
                </label>
                {isEmployee ? (
                  <SelectCompat
                    value={reportType}
                    onChange={(e) => setReportType(e.target.value)}
                    className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white text-xs font-semibold rounded-xl px-3 py-2 outline-none focus:ring-2 focus:ring-purple-500/20"
                  >
                    <option value="my_daily">My Daily Report</option>
                    <option value="my_tomorrow">My Tomorrow's Schedule</option>
                  </SelectCompat>
                ) : (
                  <SelectCompat
                    value={reportType}
                    onChange={(e) => setReportType(e.target.value)}
                    className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white text-xs font-semibold rounded-xl px-3 py-2 outline-none focus:ring-2 focus:ring-purple-500/20"
                  >
                    <option value="full_team_daily">Full Team Daily Report</option>
                    <option value="individual_member">Individual Member Report</option>
                    <option value="my_daily">My Daily Report</option>
                    <option value="tomorrow_team">Tomorrow's Team Schedule</option>
                    <option value="full_tracker">Full Tracker</option>
                  </SelectCompat>
                )}
              </div>

              {/* 2. Date Selector */}
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  Report Date
                </label>
                <div className="relative">
                  <input
                    type="date"
                    value={selectedDate}
                    onChange={(e) => setSelectedDate(e.target.value)}
                    className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white text-xs font-semibold rounded-xl px-3 py-2 outline-none focus:ring-2 focus:ring-purple-500/20"
                  />
                </div>
              </div>

              {/* 3. Team / Member Selector (Role-based) */}
              {isEmployee ? (
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    Employee Scope
                  </label>
                  <div className="flex items-center gap-2 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
                    <Lock className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
                    <span>Me ({loggedInUserName})</span>
                  </div>
                </div>
              ) : reportType === "individual_member" ? (
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    Select Member
                  </label>
                  <SelectCompat
                    value={selectedUserId || ""}
                    onChange={(e) => setSelectedUserId(Number(e.target.value))}
                    className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white text-xs font-semibold rounded-xl px-3 py-2 outline-none focus:ring-2 focus:ring-purple-500/20"
                  >
                    {reportData?.team_members?.map((m: any) => (
                      <option key={m.id} value={m.id}>
                        {m.name} ({m.employee_code || m.designation || "Member"})
                      </option>
                    ))}
                  </SelectCompat>
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
                    Assigned Team
                  </label>
                  {reportData?.available_teams && reportData.available_teams.length > 1 ? (
                    <SelectCompat
                      value={selectedTeamId || ""}
                      onChange={(e) => setSelectedTeamId(Number(e.target.value))}
                      className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white text-xs font-semibold rounded-xl px-3 py-2 outline-none focus:ring-2 focus:ring-purple-500/20"
                    >
                      {reportData.available_teams.map((t: any) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </SelectCompat>
                  ) : (
                    <div className="flex items-center gap-2 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
                      <Users className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
                      <span className="truncate">{reportData?.team?.name || "Assigned Team"}</span>
                    </div>
                  )}
                </div>
              )}

              {/* 4. Time Tracking Toggle */}
              <div className="flex flex-col justify-end">
                <label className="flex items-center gap-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer hover:border-purple-500/50 transition-colors">
                  <input
                    type="checkbox"
                    checked={includeTimeTracking}
                    onChange={(e) => setIncludeTimeTracking(e.target.checked)}
                    className="w-4 h-4 rounded text-purple-600 focus:ring-purple-500 border-slate-300"
                  />
                  <span>Include Time Tracking</span>
                </label>
              </div>

              {/* 5. Verification (QR) toggle - image report only */}
              <div className="flex flex-col justify-end">
                <label className="flex items-center gap-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer hover:border-purple-500/50 transition-colors">
                  <input
                    type="checkbox"
                    checked={includeVerification}
                    onChange={(e) => setIncludeVerification(e.target.checked)}
                    className="w-4 h-4 rounded text-purple-600 focus:ring-purple-500 border-slate-300"
                  />
                  <span>Add QR verification to image</span>
                </label>
              </div>
            </div>
          </div>

          {/* Metric Summary Ribbon */}
          <div className="px-6 py-3 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/90 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              {!isSingleMemberScope && reportData?.summary?.total_members !== undefined && (
                <div className="flex items-center gap-1.5 px-3 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-300">
                  <Users className="w-3.5 h-3.5 text-slate-500" />
                  <span>{summary.total_members || 0} Members</span>
                </div>
              )}

              <div className="flex items-center gap-1.5 px-3 py-1 rounded-xl bg-purple-50 dark:bg-purple-950/60 border border-purple-200 dark:border-purple-800 text-xs font-semibold text-purple-700 dark:text-purple-300">
                <Layers className="w-3.5 h-3.5 text-purple-500" />
                <span>{summary.total_tasks || 0} Total Tasks</span>
              </div>

              <div className="flex items-center gap-1.5 px-3 py-1 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                <span>{summary.completed || 0} Completed</span>
              </div>

              <div className="flex items-center gap-1.5 px-3 py-1 rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-xs font-semibold text-blue-700 dark:text-blue-300">
                <PlayCircle className="w-3.5 h-3.5 text-blue-500" />
                <span>{summary.in_progress || 0} In Progress</span>
              </div>

              {summary.overdue > 0 && (
                <div className="flex items-center gap-1.5 px-3 py-1 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-xs font-semibold text-rose-700 dark:text-rose-300">
                  <AlertTriangle className="w-3.5 h-3.5 text-rose-500" />
                  <span>{summary.overdue} Overdue</span>
                </div>
              )}
            </div>

            {/* Quick Actions */}
            <div className="flex items-center gap-2">
              <button
                onClick={copyTextReport}
                disabled={loading || !reportData}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-purple-50 hover:bg-purple-100 text-purple-700 dark:bg-purple-950/60 dark:hover:bg-purple-900/60 dark:text-purple-300 border border-purple-200 dark:border-purple-800 text-xs font-semibold transition disabled:opacity-50 cursor-pointer shadow-sm"
              >
                {copySuccess ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copySuccess ? "Copied" : "Copy Text Report"}</span>
              </button>

              <button
                onClick={generateImageReport}
                disabled={loading || !reportData || imageGenerating}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-[var(--portal-primary-color)] hover:bg-purple-800 !text-white text-xs font-semibold transition disabled:opacity-50 cursor-pointer shadow-md shadow-purple-500/20"
              >
                {imageGenerating ? <Loader2 className="w-3.5 h-3.5 animate-spin !text-white" /> : <ImageIcon className="w-3.5 h-3.5 !text-white" />}
                <span className="!text-white font-bold">Generate Image Report</span>
              </button>
            </div>
          </div>

          {shareError && <p role="alert" className="px-6 py-2 text-xs font-semibold text-rose-700 bg-rose-50 border-b border-rose-200">{shareError}</p>}

          {/* Report Preview Body */}
          <div className="flex-1 p-6 overflow-y-auto space-y-6">
            {loading ? (
              <div className="flex flex-col items-center justify-center py-20 gap-3">
                <Loader2 className="w-8 h-8 text-purple-600 animate-spin" />
                <p className="text-xs text-slate-500 dark:text-slate-400">Loading daily report data...</p>
              </div>
            ) : !reportData || (!reportData.tasks?.length && !reportData.member_reports?.[0]?.tasks?.length) ? (
              <div className="text-center py-16 text-slate-400 dark:text-slate-500 italic text-xs">
                No task records found for the selected date and filters.
              </div>
            ) : isSingleMemberScope ? (
              /* Single Employee View (Employee mode OR Individual Member Mode) */
              <div className="space-y-4">
                {/* Member Banner Card for Individual Member Report */}
                {reportType === "individual_member" && reportData.member_reports?.[0] && (
                  <div className="p-4 bg-slate-100 dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-full bg-purple-600 text-white font-semibold text-sm flex items-center justify-center">
                        {reportData.member_reports[0].name?.[0] || "U"}
                      </div>
                      <div>
                        <h3 className="font-semibold text-sm text-slate-900 dark:text-white">
                          {reportData.member_reports[0].name}
                        </h3>
                        <p className="text-xs text-slate-500">
                          {reportData.member_reports[0].designation || "Member"} {reportData.member_reports[0].employee_code && `• ${reportData.member_reports[0].employee_code}`}
                        </p>
                      </div>
                    </div>
                    <span className="text-xs font-semibold text-purple-600 dark:text-purple-400 bg-purple-50 dark:bg-purple-950/60 px-3 py-1 rounded-full border border-purple-200 dark:border-purple-800">
                      {reportData.member_reports[0].total_tasks} Tasks Scheduled
                    </span>
                  </div>
                )}

                {/* Time Tracking Card */}
                {includeTimeTracking && reportData.time_tracking && (
                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-2">
                      <Clock className="w-4 h-4 text-purple-600" />
                      <span className="font-semibold text-slate-900 dark:text-white">Time Tracking:</span>
                      <span className="text-slate-600 dark:text-slate-300">
                        Check-in: {reportData.time_tracking[reportData.member_reports?.[0]?.user_id || user?.id || 0]?.check_in || "—"} | Check-out: {reportData.time_tracking[reportData.member_reports?.[0]?.user_id || user?.id || 0]?.check_out || "—"}
                      </span>
                    </div>
                    <div className="font-semibold text-slate-700 dark:text-slate-300">
                      Total Working Hours: <span className="font-semibold text-purple-600 dark:text-purple-400">{reportData.time_tracking[reportData.member_reports?.[0]?.user_id || user?.id || 0]?.working_hours || "0h 00m"}</span>
                    </div>
                  </div>
                )}

                <div className="space-y-2.5">
                  {(reportData.member_reports?.[0]?.tasks || reportData.tasks || []).map((t: any) => (
                    <div
                      key={t.id}
                      className="p-3.5 rounded-2xl bg-white dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/80 hover:border-purple-300 dark:hover:border-purple-800 transition flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded-md bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 text-xs font-semibold border border-purple-200 dark:border-purple-800">
                            {t.project_name}
                          </span>
                          <h4 className="font-semibold text-xs sm:text-sm text-slate-900 dark:text-white truncate">
                            {t.title}
                          </h4>
                        </div>
                        {t.current_updates && (
                          <p className="text-xs text-slate-600 dark:text-slate-400 pl-2 border-l-2 border-slate-300 dark:border-slate-700">
                            {t.current_updates}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                          {t.priority}
                        </span>
                        <span
                          className={`px-2.5 py-1 rounded-full text-xs font-semibold border ${
                            t.status === "Completed"
                              ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800"
                              : t.is_overdue
                              ? "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800"
                              : "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800"
                          }`}
                        >
                          {t.status}{t.is_overdue && ` (! ${t.delay_days}d)`}{t.is_completed_overdue && ` with overdue (+${t.delay_days}d)`}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              /* Team View: Member-wise Grouping */
              <div className="space-y-6">
                {reportData.member_reports?.map((m: any) => (
                  <div
                    key={m.user_id}
                    className="border border-slate-200 dark:border-slate-800 rounded-2xl bg-white dark:bg-slate-900/60 overflow-hidden shadow-sm"
                  >
                    {/* Member Header */}
                    <div className="px-4 py-3 bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <div className="w-7 h-7 rounded-full bg-purple-600 text-white font-semibold text-xs flex items-center justify-center">
                          {m.name?.[0] || "U"}
                        </div>
                        <div>
                          <h4 className="font-semibold text-xs sm:text-sm text-slate-900 dark:text-white">
                            {m.name}
                          </h4>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {m.designation || "Member"} {m.employee_code && `• ${m.employee_code}`}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-3 text-xs">
                        {includeTimeTracking && reportData.time_tracking?.[m.user_id] && (
                          <span className="text-slate-600 dark:text-slate-400 text-xs">
                            ⏱️ {reportData.time_tracking[m.user_id].working_hours}
                          </span>
                        )}
                        <span className="font-semibold text-slate-700 dark:text-slate-300">
                          {m.total_tasks} Tasks:
                        </span>
                        <span className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-300 tabular-nums" title="Completed"><span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-emerald-500" />{m.completed_count} done</span>
                        <span className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-300 tabular-nums" title="In progress"><span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-sky-500" />{m.in_progress_count} in progress</span>
                        {m.overdue_count > 0 && <span className="inline-flex items-center gap-1 text-rose-700 tabular-nums" title="Overdue"><span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-rose-500" />{m.overdue_count} overdue</span>}
                      </div>
                    </div>

                    {/* Member Tasks */}
                    <div className="p-3.5 space-y-2">
                      {m.tasks?.length === 0 ? (
                        <p className="text-xs text-slate-400 italic py-2">No tasks assigned for this date.</p>
                      ) : (
                        m.tasks.map((t: any) => (
                          <div
                            key={t.id}
                            className="p-2.5 rounded-xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-700/60 flex items-center justify-between gap-3 text-xs"
                          >
                            <div className="min-w-0 truncate">
                              <span className="text-purple-600 dark:text-purple-400 font-semibold mr-2">
                                [{t.project_name}]
                              </span>
                              <span className="text-slate-800 dark:text-slate-200 font-medium truncate">
                                {t.title}
                              </span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="text-xs text-slate-500">{t.priority}</span>
                              <span
                                className={`px-2 py-0.5 rounded-md text-xs font-semibold ${
                                  t.status === "Completed"
                                    ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                                    : t.is_overdue
                                    ? "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300"
                                    : "bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300"
                                }`}
                              >
                                {t.status}{t.is_overdue && ` (!${t.delay_days}d)`}{t.is_completed_overdue && ` with overdue (+${t.delay_days}d)`}
                              </span>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Footer Bar */}
          <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 flex items-center justify-between">
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Live data from Inter Smart Project Tasks
            </span>
            <div className="flex items-center gap-2">
              <button
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* ── Generated Image Preview Modal ── */}
      {imageModalOpen && generatedImageUrl && (
        <div className="fixed inset-0 z-[100000] flex items-center justify-center p-4" data-side-popup="true">
          <div className="absolute inset-0 bg-black/80 backdrop-blur-md" onClick={() => setImageModalOpen(false)} />
          <div className="relative w-full max-w-4xl max-h-[90vh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl z-10 flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            {/* Header */}
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-900/90">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-purple-100 dark:bg-purple-500/20 border border-purple-200 dark:border-purple-500/30 flex items-center justify-center">
                  <Image3D data-tile="" className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Daily Report Image Preview</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Copy to clipboard or download as high-resolution PNG</p>
                </div>
              </div>
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={copyImageToClipboard}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 active:bg-slate-200 text-slate-800 dark:text-white text-xs font-semibold transition cursor-pointer border border-slate-300 dark:border-slate-600 shadow-sm"
                >
                  {imageCopied ? (
                    <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  ) : (
                    <Copy className="w-4 h-4 text-slate-600 dark:text-slate-300 shrink-0" />
                  )}
                  <span className={imageCopied ? "text-emerald-600 dark:text-emerald-400 font-semibold" : "text-slate-800 dark:text-white font-semibold"}>
                    {imageCopied ? "Copied Image" : "Copy Image"}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={downloadImage}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[var(--portal-primary-color)] hover:bg-purple-800 active:bg-purple-900 !text-white text-xs font-semibold transition cursor-pointer shadow-md"
                >
                  <Download className="w-4 h-4 !text-white shrink-0" />
                  <span className="!text-white font-bold">Download PNG</span>
                </button>
                <button
                  type="button"
                  onClick={() => setImageModalOpen(false)}
                  className="p-2 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                  title="Close"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Canvas / Image Container */}
            <div className="p-6 overflow-auto flex items-center justify-center bg-slate-200/70 dark:bg-slate-950">
              <img
                src={generatedImageUrl}
                alt="Daily Work Report"
                className="max-w-full h-auto rounded-lg shadow-xl border border-slate-300 dark:border-slate-700 bg-white"
              />
            </div>
          </div>
        </div>
      )}
    </Portal>
  );
}
