"use client";

import { useEffect, useState, useRef, useCallback } from "react";
import { useRouter } from "next/navigation";
import { CommonSpinner, DashboardPageLoader } from "@/components/ui/PageLoader";
import { useAuthStore } from "@/store/auth";
import api from "@/services/api";
import {
  Clock, Palmtree, Building2, ChevronRight, MessageSquare, Plus, AlertCircle,
  ArrowRight, Activity, Trophy, TrendingUp, TrendingDown, Users, Calendar,
  ExternalLink,
} from "lucide-react";
import { Activity3D, BookOpen3D, CalendarDays3D, Clock3D, Download3D, FileText3D, Fingerprint3D, Gift3D, Home3D, Layers3D, Megaphone3D, Palmtree3D, PartyPopper3D, ShieldAlert3D, Stethoscope3D, UserCircle3D, Users3D } from "@/components/ui/icons3d";
import Link from "next/link";
import { format, parseISO } from "date-fns";
import { DotLottiePlayer } from "@dotlottie/react-player";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { AttendanceWidget } from "@/components/dashboard/AttendanceWidget";
import { AttendanceAnalytics } from "@/components/dashboard/AttendanceAnalytics";
import { PlannerAnalytics } from "@/components/planner/Analytics";
import { PlannerDonut } from "@/components/planner/Charts";
import { PlannerWater } from "@/components/planner/Water";
import { CardTones } from "@/components/dashboard/CardTones";
import { RequestStepper } from "@/components/dashboard/RequestStepper";
import { WorkTargetCard, WorkTargetTable } from "@/components/attendance/WorkTargets";
import { TodayRegister } from "@/components/dashboard/TodayRegister";
import { DarkBentoMine, DarkBentoOffice } from "@/components/dashboard/DarkBentoHome";
import { PlannerBoard, PlannerHero, PlannerTiles, PlannerWeek, employeeTiles, officeTiles, usePlannerDay } from "@/components/planner/PlannerHome";
import { CertificateModal } from "@/components/recognition/CertificateModal";
import { AchievementFlipCard } from "@/components/recognition/AchievementFlipCard";
import { LeaderboardWidget } from "@/components/dashboard/LeaderboardWidget";
import { EmergencyContactsCard } from "@/components/dashboard/EmergencyContactsCard";
import { UpcomingBirthdaysWithWishes } from "@/components/dashboard/UpcomingBirthdaysWithWishes";
import { CardStack } from "@/components/ui/card-stack";
import { UpcomingHolidaysCard } from "@/components/dashboard/UpcomingHolidaysCard";
import { DayOffBanner } from "@/components/dashboard/DayOffBanner";
import { NetworkErrorWithGame } from "@/components/ui/NetworkErrorWithGame";
import { PieChart, Pie, Cell, ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, AreaChart, Area } from "recharts";
import { RoyalAvatar, RoyalName } from "@/components/ui/RoyalAvatar";
import { EmployeeAttendanceDrawer } from "@/components/attendance/EmployeeAttendanceDrawer";
import { useCustomization } from "@/context/CustomizationContext";
import { resolveCustomizationAssetUrl } from "@/services/customization";

/**
 * Role pill on the welcome banner
 */
function WelcomeRolePill({ role }: { role?: string }) {
  const normalized = (role || "").trim().toLowerCase();

  let roleLabel = role || "Employee";
  if (normalized.includes("super")) {
    roleLabel = "Super Admin";
  } else if (normalized.includes("lead")) {
    roleLabel = "Team Lead";
  } else if (normalized.includes("admin")) {
    roleLabel = "Administrator";
  } else if (normalized.includes("hr")) {
    roleLabel = "HR Manager";
  }

  return (
    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-white/10 border border-white/20 text-white">
      <Users className="w-3.5 h-3.5 shrink-0 text-slate-200" />
      <span>{roleLabel}</span>
    </span>
  );
}

export default function DashboardPage() {
  const { settings: customizationSettings } = useCustomization();
  const isChristmas = customizationSettings?.season_celebration === "christmas";
  const welcomeBannerMedia = isChristmas ? "/videos/christmas-banner.mp4" : resolveCustomizationAssetUrl(customizationSettings?.welcome_banner_url || "/welcome-banner-bg.jpg");
  const isBannerVideo = isChristmas || customizationSettings?.welcome_banner_media_type === "video" || /\.(mp4|webm|ogg|mov)($|\?)/i.test(welcomeBannerMedia);
  const user = useAuthStore((state) => state.user);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [time, setTime] = useState(new Date());
  const [leaveModalData, setLeaveModalData] = useState<{title: string, list: any[]} | null>(null);
  const [currentRecognitionIndex, setCurrentRecognitionIndex] = useState(0);
  const [showRecognitionModal, setShowRecognitionModal] = useState(false);
  const [liveServiceStats, setLiveServiceStats] = useState<any>(null);
  const [teamId, setTeamId] = useState<number | null>(null);
  const isPlanner = customizationSettings?.ui_theme === "planner";
  const isDarkBento = customizationSettings?.ui_theme === "dark-bento";
  const plannerDay = usePlannerDay(isPlanner && user?.role !== "Super Admin", true);
  const [selectedTeamMemberForPunches, setSelectedTeamMemberForPunches] = useState<any | null>(null);

  const leaveSummaryRef = useRef<HTMLDivElement>(null);
  const [isLeaveSummaryVisible, setIsLeaveSummaryVisible] = useState(false);

  useEffect(() => {
    if (!data) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        setIsLeaveSummaryVisible(entry.isIntersecting);
      },
      { threshold: 0.05 }
    );
    if (leaveSummaryRef.current) {
      observer.observe(leaveSummaryRef.current);
    }
    return () => {
      observer.disconnect();
    };
  }, [data]);

  useEffect(() => {
    const interval = setInterval(() => setTime(new Date()), 1000);
    return () => clearInterval(interval);
  }, []);

  const fetchDashboard = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      // Add cache-busting timestamp to force fresh data from server.
      // A stuck request on the busy host used to leave a blank page until refresh:
      // give up after 20 s and try once more before showing the retry screen.
      const load = () => api.get("/dashboard", { params: { _t: Date.now() }, timeout: 20000 });
      const res = await load().catch((err) => (err.response ? Promise.reject(err) : load()));
      setData(res.data);
      // Synchronize auth store if server profile role or id differs from local store
      if (res.data?.profile) {
        const profileRole = res.data.profile.role;
        const profileId = res.data.profile.id;
        const currentUser = useAuthStore.getState().user;
        if (
          (profileRole && currentUser?.role !== profileRole) ||
          (profileId && currentUser?.id !== profileId)
        ) {
          useAuthStore.setState({
            user: {
              ...(currentUser || {}),
              id: profileId || currentUser?.id,
              role: profileRole || currentUser?.role,
              first_name: res.data.profile.first_name || currentUser?.first_name,
              last_name: res.data.profile.last_name || currentUser?.last_name,
              designation: res.data.profile.designation || currentUser?.designation,
              profile_photo_path: res.data.profile.profile_photo_path || currentUser?.profile_photo_path,
            } as any
          });
        }
      }
    } catch (e: any) {
      console.error("Failed to fetch dashboard data", e);
      setError(e.response?.data?.message || e.message || "Failed to load dashboard");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchDashboard();

    // Refresh dashboard data every 5 minutes to handle day changes (especially after midnight)
    const interval = setInterval(() => {
      fetchDashboard();
    }, 5 * 60 * 1000); // 5 minutes

    return () => clearInterval(interval);
  }, [fetchDashboard]);

  // Calculate live service stats with timer
  const calculateServiceStats = (joiningDateStr: string) => {
    if (!joiningDateStr) return null;

    try {
      // Handle different date formats
      let joiningDate = new Date(joiningDateStr);

      // If parsing failed, try parsing as YYYY-MM-DD format
      if (isNaN(joiningDate.getTime())) {
        const parts = joiningDateStr.split('-');
        if (parts.length === 3) {
          joiningDate = new Date(parseInt(parts[0]), parseInt(parts[1]) - 1, parseInt(parts[2]));
        }
      }

      if (isNaN(joiningDate.getTime())) {
        console.warn("Invalid joining date format:", joiningDateStr);
        return null;
      }

      const now = new Date();

      let years = now.getFullYear() - joiningDate.getFullYear();
      let months = now.getMonth() - joiningDate.getMonth();
      let days = now.getDate() - joiningDate.getDate();
      let hours = now.getHours() - joiningDate.getHours();
      let minutes = now.getMinutes() - joiningDate.getMinutes();
      let seconds = now.getSeconds() - joiningDate.getSeconds();

      if (seconds < 0) {
        seconds += 60;
        minutes -= 1;
      }
      if (minutes < 0) {
        minutes += 60;
        hours -= 1;
      }
      if (hours < 0) {
        hours += 24;
        days -= 1;
      }
      if (days < 0) {
        const prevMonth = new Date(now.getFullYear(), now.getMonth(), 0);
        days += prevMonth.getDate();
        months -= 1;
      }
      if (months < 0) {
        months += 12;
        years -= 1;
      }

      return { years, months, days, hours, minutes, seconds };
    } catch (error) {
      console.error("Error calculating service stats:", error);
      return null;
    }
  };

  useEffect(() => {
    if (!data?.profile?.joining_date) {
      console.log("No joining date available");
      return;
    }

    console.log("Calculating service stats for:", data.profile.joining_date);

    // Calculate and set immediately
    const stats = calculateServiceStats(data.profile.joining_date);
    console.log("Calculated stats:", stats);
    if (stats) {
      setLiveServiceStats(stats);
    }

    // Update every second
    const interval = setInterval(() => {
      const updatedStats = calculateServiceStats(data.profile.joining_date);
      if (updatedStats) {
        setLiveServiceStats(updatedStats);
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [data?.profile?.joining_date]);

  if (loading) {
    return (
      <>
        <DashboardPageLoader />
        <div className="flex min-h-[50vh] items-center justify-center"><CommonSpinner size="md" /></div>
      </>
    );
  }

  if (error || !data) {
    return <NetworkErrorWithGame onRetry={fetchDashboard} errorMessage={error || undefined} />;
  }

  const { profile, leave_metrics, widgets } = data;
  
  const hour = time.getHours();
  let greeting = "Good Evening";
  if (hour < 12) greeting = "Good Morning";
  else if (hour < 17) greeting = "Good Afternoon";

  const effectiveRole = data?.profile?.role || user?.role;
  // every team this person leads, primary first; secondary teams are for viewing only
  const teams: any[] = data.widgets?.teams ?? [];
  const team = teams.find((t) => t.id === teamId) ?? teams[0];

  if (effectiveRole === "Super Admin" && data.admin_data) {
    return (
      <SuperAdminDashboard
        data={data}
        user={user}
        time={time}
        greeting={greeting}
        leaveSummaryRef={leaveSummaryRef}
        isLeaveSummaryVisible={isLeaveSummaryVisible}
      />
    );
  }

  const hasActiveRec = !!profile.active_recognition;

  // Role-specific header color
  const getRoleHeaderColor = () => {
    switch (user?.role) {
      case "Super Admin":
        return "from-red-50 to-orange-50 border-red-200 dark:from-red-900/20 dark:to-orange-900/20 dark:border-red-500/30";
      case "Team Lead":
        return "from-blue-50 to-cyan-50 border-blue-200 dark:from-blue-900/20 dark:to-cyan-900/20 dark:border-blue-500/30";
      default:
        return "from-slate-100 to-white border-slate-200 dark:from-amber-900/20 dark:to-yellow-900/20 dark:border-amber-500/30";
    }
  };

  const getRoleAccentColor = () => {
    switch (user?.role) {
      case "Super Admin":
        return "text-red-400";
      case "Team Lead":
        return "text-blue-400";
      default:
        return "text-amber-400";
    }
  };

  // Employee Dashboard specific helper functions
  const getLeaveBalancePercentage = (used: number, total: number) => {
    if (total === 0) return 0;
    return Math.min(100, (used / total) * 100);
  };

  const daysUntilCarryForwardExpiry = (expiryDate: string | null) => {
    if (!expiryDate) return null;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const expiry = new Date(expiryDate);
    expiry.setHours(0, 0, 0, 0);
    const diffTime = expiry.getTime() - today.getTime();
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    return diffDays > 0 ? diffDays : 0;
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <CardTones tones={customizationSettings?.ui_theme === "analytics-bento"} />
      {/* ─────────────────────────────────────────────────────────────────────────────
          WELCOME HERO BANNER (TOP OF DASHBOARD FOR ALL USERS)
      ───────────────────────────────────────────────────────────────────────────── */}
      {isPlanner ? (
        <>
          <PlannerHero
            day={plannerDay}
            person={{ id: profile.id, first_name: profile.first_name, last_name: profile.last_name, photo: profile.profile_photo_path, designation: profile.designation, role: user?.role || profile.role }}
            status={profile.attendance_status || "Not punched in"}
            lead={profile.team_lead}
            award={profile.active_recognition ? { title: profile.active_recognition.title, onOpen: () => setShowRecognitionModal(true) } : null}
            off={widgets.today_off?.is_off ? widgets.today_off.name : null}
            snow={isChristmas}
            lines={[
              plannerDay.tasks?.length ? `${plannerDay.tasks.length} open ${plannerDay.tasks.length === 1 ? "task" : "tasks"} on your list.` : "Good to see you back.",
              ...(leave_metrics.pending_leaves ? [`${leave_metrics.pending_leaves} leave ${leave_metrics.pending_leaves === 1 ? "request is" : "requests are"} waiting for approval.`] : []),
              ...(profile.service_duration ? [`You have been with Inter Smart for ${profile.service_duration}.`] : []),
            ]}
            action={{ href: "/leaves/apply", label: "Apply leave" }}
          />
          <PlannerTiles tiles={employeeTiles(plannerDay, leave_metrics, widgets.upcoming_holidays ?? [])} />
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
            <PlannerBoard day={plannerDay} />
            <PlannerWater />
          </div>
        </>
      ) : isDarkBento ? (
        <DarkBentoMine profile={profile} date={format(time, "EEEE, d MMMM yyyy")} leave={leave_metrics} holidays={widgets.upcoming_holidays ?? []} onAward={hasActiveRec && profile.active_recognition ? () => setShowRecognitionModal(true) : undefined} />
      ) : (
      <div
        id="welcome-hero-banner"
        className="relative rounded-2xl overflow-hidden p-4 sm:p-6 md:p-8 min-h-[175px] flex flex-col justify-between gap-6 select-none transition duration-300 bg-[#060c18] border border-[#1c3a63]/70 shadow-none"
      >
        {/* Video Banner Background */}
        {isBannerVideo && (
          <>
            <video
              key={welcomeBannerMedia}
              autoPlay
              muted
              loop
              playsInline
              preload="auto"
              className="absolute inset-0 w-full h-full object-cover object-center pointer-events-none"
              style={{ zIndex: 0 }}
              onLoadedMetadata={(e) => {
                e.currentTarget.play().catch(() => {});
              }}
            >
              <source src={welcomeBannerMedia} type={welcomeBannerMedia.endsWith(".webm") ? "video/webm" : "video/mp4"} />
            </video>
            {/* Balanced translucent dark overlay for contrast while keeping looping video visible */}
            <div
              className="absolute inset-0 pointer-events-none z-[1] bg-[linear-gradient(to_bottom,rgba(6,12,24,0.78)_0%,rgba(6,12,24,0.52)_50%,rgba(6,12,24,0.80)_100%)] lg:bg-[linear-gradient(to_right,rgba(6,12,24,0.80)_0%,rgba(6,12,24,0.55)_45%,rgba(6,12,24,0.75)_100%)]"
            />
          </>
        )}

        {/* Building Facade Background — visible on the right when video is not active */}
        {!isBannerVideo && (
          <div
            className="absolute right-0 top-0 bottom-0 w-full sm:w-3/4 lg:w-[58%] pointer-events-none bg-right bg-cover opacity-50 mix-blend-screen"
            style={{
              backgroundImage: `url('${welcomeBannerMedia}')`,
              maskImage: "linear-gradient(to right, transparent 0%, transparent 28%, rgba(0,0,0,0.5) 52%, rgba(0,0,0,1) 100%)",
              WebkitMaskImage: "linear-gradient(to right, transparent 0%, transparent 28%, rgba(0,0,0,0.5) 52%, rgba(0,0,0,1) 100%)",
            }}
          />
        )}

        {/* Ambient Gradients & Shapes from welcome_card.html (kept unchanged, layered over video) */}
        <div className="absolute inset-0 pointer-events-none overflow-hidden z-[2]">
          {/* Base radial gradient when not video */}
          {!isBannerVideo && (
            <div className="absolute inset-0 bg-[#060c18]" />
          )}


        </div>

        {/* ── TOP ROW: PROFILE & STATS ── */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6 relative z-10">
          {/* Left: Avatar & User Information */}
          <div className="flex items-start sm:items-center gap-3.5 sm:gap-6 min-w-0">
            {/* Avatar with Radiant Neon Gradient Ring & Green Online Status Dot from welcome_card.html */}
            <div className="relative shrink-0">
              <div className="relative p-[5px] rounded-full bg-white/25">
                <div className="w-18 h-18 sm:w-22 sm:h-22 rounded-full overflow-hidden bg-slate-900 border-[3px] border-[#070e1b]">
                  <PhotoAvatar
                    src={profile.profile_photo_path}
                    name={`${profile.first_name} ${profile.last_name || ""}`.trim()}
                    className="w-full h-full object-cover"
                    textClass="text-white text-xl font-semibold"
                  />
                </div>
              </div>

              {/* Active Online Green Dot */}
              <span className="absolute bottom-1 right-1 w-4.5 h-4.5 sm:w-5 sm:h-5 rounded-full bg-[#12dc9a] border-[3px] border-[#070e1b] shadow-xs" />
            </div>

            {/* Profile Info Details */}
            <div className="min-w-0 space-y-1.5 flex-1">
              {/* Name & Role Pill */}
              <div className="flex items-center gap-2 sm:gap-2.5 flex-wrap">
                <Link
                  href="/profile"
                  className="text-xl sm:text-2xl md:text-[28px] font-medium text-white hover:text-white/80 transition-colors flex items-center gap-1.5 sm:gap-2 group cursor-pointer"
                >
                  <span className="truncate">{profile.first_name} {profile.last_name || ""}</span>
                  <ExternalLink aria-hidden="true" className="w-4 h-4 opacity-60 group-hover:opacity-100 transition-opacity text-slate-200 shrink-0" />
                </Link>

                <WelcomeRolePill role={user?.role || profile?.role} />

                {/* Active Achievement Animating Trophy Badge */}
                {hasActiveRec && profile.active_recognition && (
                  <button
                    onClick={() => setShowRecognitionModal(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1 bg-white/10 hover:bg-white/15 text-white border border-white/20 rounded-full text-xs font-medium transition-colors cursor-pointer shrink-0"
                    title={`${profile.active_recognition.title} - Click to view certificate`}
                  >
                    <Trophy aria-hidden="true" className="w-3.5 h-3.5 shrink-0 text-amber-300" />
                    <span>
                      {profile.active_recognition.title}
                    </span>
                  </button>
                )}
              </div>

              {/* Subtitle: Designation • Inter Smart, Kochi */}
              <p className="text-[13px] text-slate-300 flex items-center gap-2 flex-wrap">
                <span>{profile.designation || user?.role || "Member"}</span>
                <span className="text-slate-500">•</span>
                <span>Inter Smart, Kochi</span>
              </p>

              {/* Team Lead Contact Button if applicable */}
              {profile?.team_lead && (
                <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-lg bg-white/10 border border-white/20 text-xs text-white max-w-full flex-wrap">
                  <span className="text-xs text-slate-300">
                    Lead:
                  </span>
                  <span className="font-medium text-xs truncate">
                    {profile.team_lead.name}
                  </span>
                  <Link
                    href={`/chat?userId=${profile.team_lead.id}`}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/15 hover:bg-white/25 text-white text-xs font-medium transition-colors cursor-pointer ml-1 shrink-0"
                    title={`Direct Message ${profile.team_lead.name}`}
                  >
                    <MessageSquare aria-hidden="true" className="w-3 h-3" />
                    <span>Contact</span>
                  </Link>
                </div>
              )}

              {/* Attendance Status Pill & Date / Time */}
              <div className="flex items-center gap-2.5 sm:gap-3.5 flex-wrap pt-1">
                <span
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium border bg-white/10 border-white/20 text-white"
                >
                  <span
                    aria-hidden="true"
                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                      profile.attendance_status === 'Punched In'
                        ? 'bg-emerald-400'
                        : profile.attendance_status === 'Punched Out'
                        ? 'bg-amber-400'
                        : 'bg-rose-400'
                    }`}
                  />
                  <span>{profile.attendance_status || 'Not punched in'}</span>
                </span>

                <div className="inline-flex items-center gap-1.5 text-[13px] text-slate-200 flex-wrap">
                  <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>{format(time, "EEEE, d MMMM yyyy")}</span>
                  <span className="text-slate-500">•</span>
                  <span className="whitespace-nowrap tabular-nums">
                    {format(time, "h:mm:ss a")}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Right: Growing Together Card with 6 Metrics Boxes & Live Clock */}
          {profile.service_stats && (
            <div className="z-10 shrink-0 w-full lg:w-auto">
              <GrowingTogetherCard
                liveStats={liveServiceStats}
                defaultStats={profile.service_stats}
              />
            </div>
          )}
        </div>

        {/* Bottom row: greeting and company tagline */}
        <div className="flex items-center gap-4 relative z-10 pt-3 border-t border-white/10">
          <span className="text-[13px] text-slate-300 whitespace-nowrap">
            Good to see you back
          </span>
          <p className="hidden sm:block ml-auto shrink-0 text-[13px] leading-5 text-slate-300 text-right">
            Stronger People<br />Brighter Tomorrows
          </p>
        </div>
      </div>
      )}

      {/* Employee Dashboard: Upcoming Holidays Banner */}
      {!isPlanner && !isDarkBento && user?.role === "Employee" && data?.widgets?.upcoming_holidays && data.widgets.upcoming_holidays.length > 0 && (
        <div className="dash-card bg-rose-50 dark:bg-rose-950/20 border border-rose-200/90 dark:border-rose-500/30 rounded-2xl p-4 flex items-center justify-between gap-4 animate-slideDown mb-6 shadow-xs">
          <div className="flex items-center gap-3 min-w-0">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-rose-700 dark:text-rose-400 flex items-center gap-1.5">
Upcoming Celebration
              </p>
              <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                {data.widgets.upcoming_holidays[0]?.name}
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 ml-2">
                  • {format(parseISO(data.widgets.upcoming_holidays[0]?.date), "EEEE, MMM d, yyyy")}
                </span>
              </p>
            </div>
          </div>
          <Link
            href="/calendar"
            className="flex-shrink-0 text-xs font-semibold text-[var(--portal-primary-color)] dark:text-purple-300 hover:underline px-3.5 py-1.5 bg-white dark:bg-slate-800 border border-purple-200/80 dark:border-purple-800 rounded-xl shadow-2xs hover:bg-slate-50 transition-colors"
          >
            View Calendar →
          </Link>
        </div>
      )}

      {/* Super Admin Dashboard: Critical Alerts Banner */}
      {user?.role === "Super Admin" && data?.widgets?.critical_alerts && Array.isArray(data.widgets.critical_alerts) && data.widgets.critical_alerts.length > 0 && (
        <div className="bg-red-900/30 rounded-md p-4 border border-red-500/40 mb-6">
          <div className="flex items-start gap-3">
            <ShieldAlert3D className="w-5 h-5 text-red-400 flex-shrink-0 mt-0.5" />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-semibold text-red-300 mb-2">Critical Alerts</p>
              <ul className="space-y-1">
                {data.widgets.critical_alerts.slice(0, 3).map((alert: any, idx: number) => (
                  <li key={idx} className="text-xs text-red-200 flex items-start gap-2">
                    <span className="text-red-400 mt-0.5">•</span>
                    <span>{alert.message}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      )}

      {/*
        ===================================================================
        SEAMLESS DASHBOARD GRID (ZERO GAPS - CONTINUOUS COLUMNS)
        ===================================================================
      */}
      <div className="space-y-6">
        
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="min-w-0 lg:col-span-2">
            <WorkTargetCard />
          </div>
          <RequestStepper requests={data.widgets?.my_requests ?? []} />
        </div>

        {teams.length > 1 && (
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Your teams</h2>
            <div role="group" aria-label="Choose a team" className="flex max-w-full flex-wrap gap-2">
              {teams.map((t) => (
                <button key={t.id} type="button" aria-pressed={t.id === team.id} onClick={() => setTeamId(t.id)}
                  className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
                    t.id === team.id
                      ? "border-transparent bg-[var(--portal-primary-color)] text-white"
                      : "border-slate-300 bg-white text-slate-700 hover:border-slate-400 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200"
                  }`}>
                  {t.name}
                  <span className="text-xs opacity-80">
                    {t.is_primary ? "Lead" : "Secondary"}{t.pending_count > 0 && `, ${t.pending_count} pending`}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* ── ROW 1 (anyone who leads a team): Team Status Today + Pending Approvals ── */}
        {team && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-stretch">
            {/* Team Status Today Card */}
            <div className="lg:col-span-2 flex flex-col">
              <div className="bg-white dark:bg-slate-800 rounded-md p-5 sm:p-6 border border-slate-200/90 dark:border-slate-700/60 shadow-xs h-full flex flex-col justify-between relative overflow-hidden">
                <div>
                  {/* Card Header */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-2 mb-1.5 gap-2">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0 shadow-2xs">
                        <Users3D data-tile="" className="w-4 h-4 sm:w-4.5 sm:h-4.5 stroke-[2.2]" />
                      </div>
                      <div>
                        <h2
                          style={{
                            fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
                            fontWeight: 600,
                            fontSize: '14px',
                            lineHeight: '20px',
                            fontStyle: 'normal',
                          }}
                          className="box-title text-[#0f1824] dark:text-slate-100 tracking-tight"
                        >
                          {teams.length > 1 || !team.is_primary ? `${team.name} today` : "Team Status Today"}
                        </h2>
                        <p className="text-xs text-slate-500 dark:text-slate-400 font-medium leading-tight">
                          Daily attendance and availability breakdown
                        </p>
                      </div>
                    </div>

                    {/* Legend (hidden on holidays / weekends) */}
                    {!data?.widgets?.today_off?.is_off && (
                      <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
                        <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
                          <span className="w-2 h-2 rounded-full bg-[#10b981]" /> Present
                        </span>
                        <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
                          <span className="w-2 h-2 rounded-full bg-[#ef4444]" /> On leave
                        </span>
                        <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
                          <span className="w-2 h-2 rounded-full bg-[#3b82f6]" /> WFH
                        </span>
                        <span className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
                          <span className="w-2 h-2 rounded-full bg-[#f59e0b]" /> Half Day
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Body Content: All items in one horizontal line */}
                  {(() => {
                    // Holiday (set in Holiday Calendar) or weekend: show a friendly message instead of the status cards
                    const todayOff = data?.widgets?.today_off;
                    if (todayOff?.is_off) {
                      return <DayOffBanner type={todayOff.type === "weekend" ? "weekend" : "holiday"} name={todayOff.name} />;
                    }

                    const teamMembers = team.team_members;
                    const totalTeam = teamMembers.length;
                    const presentCount = teamMembers.filter((m: any) => (m.status || "").toLowerCase() === "present").length;
                    const wfhCount = teamMembers.filter((m: any) => (m.status || "").toLowerCase().includes("wfh")).length;
                    const halfDayCount = teamMembers.filter((m: any) => (m.status || "").toLowerCase().includes("half day")).length;
                    const leaveCount = teamMembers.filter((m: any) => (m.status || "").toLowerCase().includes("on leave")).length;
                    // before 9:30 nobody is counted as on leave for not having punched
                    const waitingCount = totalTeam - presentCount - wfhCount - halfDayCount - leaveCount;

                    // SVG Donut calculation with r=25, C ≈ 157.08
                    const C = 2 * Math.PI * 25;
                    const segments = [
                      { count: presentCount, color: "#10b981" },
                      { count: leaveCount, color: "#ef4444" },
                      { count: waitingCount, color: "#94a3b8" },
                      { count: wfhCount, color: "#3b82f6" },
                      { count: halfDayCount, color: "#f59e0b" },
                    ].filter((s) => s.count > 0);

                    let currentOffset = 0;
                    const strokeSegments = segments.map((seg) => {
                      const strokeLength = totalTeam > 0 ? (seg.count / totalTeam) * C : 0;
                      const strokeDasharray = `${strokeLength} ${C}`;
                      const strokeDashoffset = -currentOffset;
                      currentOffset += strokeLength;
                      return { ...seg, strokeDasharray, strokeDashoffset };
                    });

                    return (
                      <div className="relative flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 pt-1">
                        {/* Member avatars: outline colour shows today's status, hover/focus shows name and designation */}
                        <div className="flex-1 min-w-0 flex flex-wrap items-center gap-3 pt-2 pb-1.5 px-1">
                          {teamMembers.length > 0 ? (
                            teamMembers.map((member: any) => {
                              const statusLower = (member.status || "").toLowerCase();
                              const isPresent = statusLower === "present";
                              const isWfh = statusLower.includes("wfh");
                              const isHalfDay = statusLower.includes("half day");

                              // WFH counts as blue only once the member has checked in; otherwise red like leave. Grey = not checked in yet.
                              let ring = isWfh || statusLower.includes("leave") ? "#ef4444" : "#94a3b8";
                              let statusLabel = isWfh ? "WFH (not checked in)" : member.status || "Not checked in";
                              if (isPresent) {
                                ring = "#10b981";
                                statusLabel = "Present";
                              } else if (isWfh && member.checked_in) {
                                ring = "#3b82f6";
                                statusLabel = "WFH";
                              } else if (isHalfDay) {
                                ring = "#f59e0b";
                                statusLabel = member.status || "Half Day";
                              }

                              const initials = (() => {
                                if (!member.name) return "??";
                                const parts = member.name.trim().split(/\s+/).filter(Boolean);
                                if (parts.length === 1) return parts[0].substring(0, 2).toUpperCase();
                                return (parts[0][0] + parts[1][0]).toUpperCase();
                              })();

                              return (
                                <button
                                  type="button"
                                  key={member.id}
                                  onClick={() => setSelectedTeamMemberForPunches(member)}
                                  aria-label={`${member.name}${member.designation ? `, ${member.designation}` : ""}, ${statusLabel}. View punches`}
                                  className="group relative shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 dark:focus-visible:ring-white focus-visible:ring-offset-[6px]"
                                >
                                  <span
                                    className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-slate-700 text-white text-xs font-semibold flex items-center justify-center overflow-hidden transition-transform duration-150"
                                    style={{ outline: `2.5px solid ${ring}`, outlineOffset: "2px" }}
                                  >
                                    {member.profile_photo_path ? (
                                      <img
                                        src={member.profile_photo_path}
                                        alt=""
                                        className="w-full h-full object-cover"
                                        onError={(e) => {
                                          (e.currentTarget as HTMLElement).style.display = "none";
                                        }}
                                      />
                                    ) : (
                                      initials
                                    )}
                                  </span>
                                  <span
                                    role="tooltip"
                                    className="pointer-events-none absolute bottom-full left-0 mb-2.5 z-20 hidden group-hover:block group-focus-visible:block w-max max-w-[200px] rounded-md bg-slate-900 px-2.5 py-1.5 text-left shadow-md"
                                  >
                                    <span className="block text-xs font-semibold text-white">{member.name}</span>
                                    <span className="block text-xs text-slate-300">
                                      {member.designation || "Team member"} · {statusLabel}
                                    </span>
                                  </span>
                                </button>
                              );
                            })
                          ) : (
                            <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
                              No team members assigned
                            </p>
                          )}
                        </div>

                        {/* Vertical Divider */}
                        <div className="hidden sm:block w-px h-12 sm:h-14 bg-slate-200/80 dark:bg-slate-700/80 shrink-0 mx-0.5 sm:mx-1" />

                        {/* Right: Donut Chart + Statistics */}
                        <div className="flex items-center gap-2.5 sm:gap-3.5 shrink-0 z-10 pr-1">
                          {/* Donut Chart */}
                          <div className="relative w-12 h-12 sm:w-14 sm:h-14 shrink-0 flex items-center justify-center">
                            <svg className="w-full h-full -rotate-90" viewBox="0 0 64 64">
                              <circle
                                cx="32"
                                cy="32"
                                r="25"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="7"
                                className="text-slate-100 dark:text-slate-800"
                              />
                              {totalTeam > 0 &&
                                strokeSegments.map((seg, idx) => (
                                  <circle
                                    key={idx}
                                    cx="32"
                                    cy="32"
                                    r="25"
                                    fill="none"
                                    stroke={seg.color}
                                    strokeWidth="7"
                                    strokeDasharray={seg.strokeDasharray}
                                    strokeDashoffset={seg.strokeDashoffset}
                                    strokeLinecap="butt"
                                    className="transition-[stroke-dasharray,stroke-dashoffset] duration-200 ease-out"
                                  />
                                ))}
                            </svg>
                          </div>

                          {/* Stats Numbers */}
                          <div className="flex flex-col justify-center gap-1 shrink-0">
                            <div>
                              <div className="text-xl font-medium text-slate-900 dark:text-white leading-none tabular-nums">
                                {totalTeam}
                              </div>
                              <div className="text-xs mt-1" style={{ color: "var(--portal-secondary-text, #52525B)" }}>
                                Total team
                              </div>
                            </div>

                            <div className="flex items-center gap-2 pt-0.5 border-t border-slate-100 dark:border-slate-800">
                              <div>
                                <div className="text-sm font-medium tabular-nums text-emerald-600 dark:text-emerald-400 leading-none">
                                  {presentCount}
                                </div>
                                <div className="text-xs mt-0.5" style={{ color: "var(--portal-secondary-text, #52525B)" }}>
                                  Present
                                </div>
                              </div>
                              <div className="w-px h-4 bg-slate-200 dark:bg-slate-700 shrink-0" />
                              <div>
                                <div className="text-sm font-medium tabular-nums text-rose-600 dark:text-rose-400 leading-none">
                                  {leaveCount}
                                </div>
                                <div className="text-xs mt-0.5" style={{ color: "var(--portal-secondary-text, #52525B)" }}>
                                  On leave
                                </div>
                              </div>
                              {wfhCount > 0 && (
                                <>
                                  <div className="w-px h-4 bg-slate-200 dark:bg-slate-700 shrink-0" />
                                  <div>
                                    <div className="text-sm font-medium tabular-nums text-blue-600 dark:text-blue-400 leading-none">
                                      {wfhCount}
                                    </div>
                                    <div className="text-xs mt-0.5" style={{ color: "var(--portal-secondary-text, #52525B)" }}>
                                      WFH
                                    </div>
                                  </div>
                                </>
                              )}
                              {halfDayCount > 0 && (
                                <>
                                  <div className="w-px h-4 bg-slate-200 dark:bg-slate-700 shrink-0" />
                                  <div>
                                    <div className="text-sm font-medium tabular-nums text-amber-600 dark:text-amber-400 leading-none">
                                      {halfDayCount}
                                    </div>
                                    <div className="text-xs mt-0.5" style={{ color: "var(--portal-secondary-text, #52525B)" }}>
                                      Half Day
                                    </div>
                                  </div>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                      </div>
                    );
                  })()}
                </div>
              </div>
            </div>

            {/* Pending Approvals Card */}
            <div className="lg:col-span-1 flex flex-col">
              <div className="bg-white dark:bg-slate-800 rounded-md p-5 sm:p-6 border border-slate-200/90 dark:border-slate-700/60 shadow-sm h-full flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between mb-4">
                    <div>
                      <h2 style={{ fontFamily: 'var(--portal-font-family, Inter, sans-serif)', fontSize: "calc(14px * var(--portal-heading-multiplier, 1))", lineHeight: "20px", fontWeight: 600, color: "rgb(15, 24, 36)" }} className="dark:text-white flex items-center gap-2 box-title">
                        <Clock3D className="w-4 h-4 text-[var(--portal-primary-color)] dark:text-slate-200" />
                        {team.is_primary ? "Pending Approvals" : "Pending Requests"}
                      </h2>
                      <p style={{ fontSize: "var(--portal-desc-size, 13px)", lineHeight: "20px", color: "rgb(94, 105, 120)" }} className="dark:text-slate-400 font-normal box-subtitle card-desc">
                        {team.is_primary ? "Leave and WFH requests awaiting review" : `Waiting for ${team.team_lead || "approval"}`}
                      </p>
                    </div>
                    {team.is_primary && (
                      <Link href="/leaves/approvals" className="text-xs font-medium text-[var(--portal-primary-color)] dark:text-slate-200 hover:underline flex items-center gap-1">
                        View All <ChevronRight className="w-3 h-3" />
                      </Link>
                    )}
                  </div>
                  {team.pending_approvals.length > 0 ? (
                    <div className="space-y-2">
                      {team.pending_approvals.slice(0, 3).map((approval: any) => (
                        <div key={`${approval.kind}-${approval.id}`} className="bg-slate-50 dark:bg-white/5 rounded-md p-3 flex items-center justify-between hover:bg-slate-100 dark:hover:bg-white/10 transition-colors border border-slate-200/60 dark:border-transparent">
                          <div className="min-w-0">
                            <p className="text-[13px] font-medium text-slate-900 dark:text-white truncate">{approval.employee_name}</p>
                            <p className="text-[12px] text-slate-500 dark:text-slate-400">{approval.leave_type} • {format(parseISO(approval.start_date), "MMM d")} to {format(parseISO(approval.end_date), "MMM d")}</p>
                          </div>
                          <span className="text-xs font-semibold text-[var(--portal-primary-color)] dark:text-purple-300 shrink-0">{approval.days} d</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-4">No pending approvals</p>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {team && (
          <section aria-label={`${team.name} working hours`} className="space-y-3">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">{team.name} working hours</h2>
            <WorkTargetTable teamId={team.id} />
          </section>
        )}

        {/* ── MAIN DASHBOARD GRID (Zero Gaps: Left Column & Right Column Flow Seamlessly) ── */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-stretch">
          {/* ── LEFT COLUMN (Spans 2 columns on desktop) ── */}
          <div className="lg:col-span-2 flex flex-col gap-6">
            {/* Today's Attendance */}
            <AttendanceWidget
              initialData={data.attendance_widget_data}
              teamMembers={data?.widgets?.team_members}
              externalOpenMember={selectedTeamMemberForPunches}
              onClearExternalOpen={() => setSelectedTeamMemberForPunches(null)}
            />

            {/* Side-by-Side: Work Anniversaries & Upcoming Birthdays */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Work Anniversaries */}
              {(() => {
                const today = new Date(); today.setHours(0,0,0,0);
                const filteredAnni = (widgets.anniversaries || []).filter((a: any) => {
                  const d = new Date(a.date); d.setHours(0,0,0,0);
                  const diff = Math.round((d.getTime() - today.getTime()) / 86400000);
                  return diff >= 0 && diff <= 30;
                }).map((a: any) => {
                  const d = new Date(a.date); d.setHours(0,0,0,0);
                  return { ...a, days_remaining: Math.round((d.getTime() - today.getTime()) / 86400000) };
                });
                return (
                  <div className="bg-white dark:bg-slate-800 rounded-md p-5 sm:p-6 border border-slate-200/90 dark:border-slate-700/60 shadow-sm min-h-[240px] flex flex-col justify-between">
                    <div>
                      <div className="mb-3">
                        <h3 style={{ fontFamily: 'var(--portal-font-family, Inter, sans-serif)', fontSize: "calc(14px * var(--portal-heading-multiplier, 1))", lineHeight: "20px", fontWeight: 600, color: "rgb(15, 24, 36)" }} className="dark:text-white flex items-center gap-2 box-title">
                          <PartyPopper3D className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                          Work Anniversaries
                        </h3>
                        <p style={{ fontSize: "var(--portal-desc-size, 13px)", lineHeight: "20px", color: "rgb(94, 105, 120)" }} className="dark:text-slate-400 font-normal box-subtitle card-desc">
                          Upcoming work milestones in the next 30 days
                        </p>
                      </div>
                      {filteredAnni.length === 0 ? (
                        <div className="py-6 text-center">
                          <p style={{ fontSize: "var(--portal-body-size, 12px)", lineHeight: "18px" }} className="text-slate-500 dark:text-slate-400 empty-state-text">No work anniversaries in the next 30 days.</p>
                        </div>
                      ) : (
                        <div className="space-y-2.5">
                          {filteredAnni.map((a: any, idx: number) => (
                            <div key={idx} className="dash-item flex items-center justify-between p-2.5 bg-slate-50 dark:bg-slate-900/50 rounded-md border border-slate-200/60 dark:border-slate-800">
                              <div>
                                <p className="text-[13px] font-medium text-slate-900 dark:text-white">{a.name}</p>
                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{a.years} Year{a.years !== 1 ? 's' : ''} at Inter Smart</p>
                              </div>
                              <span className="text-xs font-semibold text-pink-700 dark:text-pink-300">
                                {format(new Date(a.date), "MMM d")}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}

              {/* Upcoming Birthdays with Wishes */}
              <div className="bg-white dark:bg-slate-800 rounded-md p-5 sm:p-6 border border-slate-200/90 dark:border-slate-700/60 shadow-sm min-h-[240px] flex flex-col justify-between">
                <UpcomingBirthdaysWithWishes items={widgets.upcoming_birthdays} />
              </div>
            </div>

            {/* Latest Updates (last item in the left column) */}
            {widgets.company_updates.length > 1 ? (
              <div className="premium-card wave-card p-6 flex-1"><div className="mb-3"><h3 className="flex items-center gap-2 box-title" style={{fontSize:"calc(14px * var(--portal-heading-multiplier, 1))",fontWeight:600}}><Megaphone3D className="w-4 h-4 text-slate-500 dark:text-slate-400" />Latest Updates</h3><p className="box-subtitle card-desc" style={{fontSize:"var(--portal-desc-size, 13px)",color:"rgb(94, 105, 120)"}}>Company announcements and news</p></div><CardStack items={widgets.company_updates} height={170} renderItem={(update: any) => (
                  <div className="space-y-3">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white leading-tight break-words">{update.title}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed line-clamp-4">{update.content || 'No description'}</p>
                    <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-white/10">
                      <p className="text-xs text-slate-500">{format(parseISO(update.created_at), "MMM d, yyyy")}</p>
                      <Link href="/announcements" className="text-xs font-semibold text-[var(--portal-primary-color)] dark:text-slate-200 hover:underline">View →</Link>
                    </div>
                  </div>
                )} /></div>
            ) : (
              <div className="flex-1 bg-white dark:bg-slate-800 rounded-md p-5 sm:p-6 border border-slate-200/90 dark:border-slate-700/60 shadow-sm flex flex-col">
                <div className="flex-1 flex flex-col">
                  <div className="flex items-center justify-between mb-4">
                    <div>
                      <h3 style={{ fontFamily: 'var(--portal-font-family, Inter, sans-serif)', fontSize: "calc(14px * var(--portal-heading-multiplier, 1))", lineHeight: "20px", fontWeight: 600, color: "rgb(15, 24, 36)" }} className="dark:text-white flex items-center gap-2 box-title">
                        <Megaphone3D className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                        Latest Updates
                      </h3>
                      <p style={{ fontSize: "var(--portal-desc-size, 13px)", lineHeight: "20px", color: "rgb(94, 105, 120)" }} className="dark:text-slate-400 font-normal box-subtitle card-desc">
                        Important company announcements and news
                      </p>
                    </div>
                    <Link href="/announcements" className="shrink-0 whitespace-nowrap text-xs font-medium text-[var(--portal-primary-color)] dark:text-slate-200 hover:underline">View all</Link>
                  </div>
                  <div className="space-y-3 flex-1 flex flex-col justify-center">
                    {widgets.company_updates.length === 0 ? (
                      <div className="flex flex-col items-center justify-center py-6 text-center my-auto">
                        <Megaphone3D className="w-8 h-8 text-slate-400 mb-2 opacity-60" />
                        <p className="text-sm text-slate-600 dark:text-slate-400">No announcements yet</p>
                        <p className="text-xs text-slate-400 mt-1">Updates will appear here</p>
                      </div>
                    ) : (
                      widgets.company_updates.slice(0, 2).map((update: any, idx: number) => (
                        <div key={idx} className="flex gap-3 items-start bg-slate-50 dark:bg-slate-900/50 p-3 rounded-md border border-slate-200/60 dark:border-slate-800 transition-colors">
                          <div className="w-2 h-2 mt-1.5 rounded-full bg-blue-500 shrink-0"></div>
                          <div className="min-w-0 flex-1">
                            <p className="text-[13px] font-medium text-slate-900 dark:text-white leading-tight">{update.title}</p>
                            <p className="text-[12px] text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">{update.content}</p>
                            <p className="text-xs text-slate-400 mt-1.5">{format(parseISO(update.created_at), "MMM d, yyyy")}</p>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* ── RIGHT COLUMN (Spans 1 column on desktop) ── */}
          <div className="lg:col-span-1 flex flex-col gap-6">
            {/* Calendar with next holiday: first item on the right */}
            <UpcomingHolidaysCard holidays={widgets.upcoming_holidays || []} />

            {/* Emergency Contacts Card */}
            <EmergencyContactsCard />

            {/* Wall of Fame / Leaderboard Widget: grows to the bottom of the row so no gap is left above Holidays */}
            <div className="flex-1 flex flex-col [&>div:first-child]:flex-1">
              <LeaderboardWidget />
            </div>
          </div>
        </div>
      </div>

      {/* Super Admin Analytics (Rendered for Super Admin below main grid) */}
      {user?.role === "Super Admin" && data && (
        <div className="space-y-6">
          {/* Key Metrics */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
            {[
              { label: 'Total Employees', value: data?.widgets?.total_employees ?? 0, trend: 2, direction: 'up' },
              { label: 'Active Employees', value: data?.widgets?.active_employees ?? 0, trend: -1, direction: 'down' },
              { label: 'On Leave Today', value: data?.widgets?.on_leave_today ?? 0, trend: -5, direction: 'down' },
              { label: 'Pending Leaves', value: data?.widgets?.pending_leave_requests ?? 0, trend: 3, direction: 'up' }
            ].map((metric, idx) => (
              <div key={idx} className="bg-white dark:bg-slate-800 rounded-md p-5 border border-slate-200/90 dark:border-slate-700/60 shadow-sm">
                <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mb-1">{metric.label}</p>
                <div className="flex items-end justify-between">
                  <p
                    style={{
                      fontFamily: 'Inter, sans-serif',
                      fontSize: "28px",
                      lineHeight: "40px",
                      fontWeight: 600,
                      color: "rgb(15, 24, 36)",
                    }}
                    className="dark:!text-white tracking-tight"
                  >
                    {Number.isNaN(metric.value) ? 0 : metric.value}
                  </p>
                  <div className={`flex items-center gap-1 text-xs font-semibold ${metric.direction === 'up' ? 'text-emerald-500' : 'text-red-500'}`}>
                    {metric.direction === 'up' ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
                    <span>{Math.abs(metric.trend)}%</span>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Recent Audit Logs */}
          <div className="bg-white dark:bg-slate-800 rounded-md p-5 sm:p-6 border border-slate-200/90 dark:border-slate-700/60 shadow-sm">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 style={{ fontFamily: 'var(--portal-font-family, Inter, sans-serif)', fontSize: "calc(14px * var(--portal-heading-multiplier, 1))", lineHeight: "20px", fontWeight: 600, color: "rgb(15, 24, 36)" }} className="dark:text-white flex items-center gap-2 box-title">
                  <Layers3D className="w-4 h-4 text-[var(--portal-primary-color)] dark:text-slate-200" />
                  Recent Audit Logs
                </h3>
                <p style={{ fontSize: "var(--portal-desc-size, 13px)", lineHeight: "20px", color: "rgb(94, 105, 120)" }} className="dark:text-slate-400 font-normal box-subtitle card-desc">
                  System activities and audit trail
                </p>
              </div>
              <Link href="/audit-logs" className="text-xs font-medium text-[var(--portal-primary-color)] dark:text-slate-200 hover:underline flex items-center gap-1">
                View All <ChevronRight className="w-3 h-3" />
              </Link>
            </div>
            {data?.widgets?.recent_audit_logs && Array.isArray(data.widgets.recent_audit_logs) && data.widgets.recent_audit_logs.length > 0 ? (
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {data.widgets.recent_audit_logs.slice(0, 8).map((log: any, idx: number) => (
                  <div key={idx} className="bg-slate-50 dark:bg-slate-900/50 rounded-md p-3 border border-slate-200/60 dark:border-slate-800 flex items-start gap-3">
                    <div className="w-2 h-2 bg-[var(--portal-primary-color)] rounded-full flex-shrink-0 mt-1.5"></div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-medium text-slate-900 dark:text-white truncate">{log.action || 'System Action'}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{log.description || log.user_name}</p>
                      <p className="text-xs text-slate-400 mt-1">{log.created_at ? format(parseISO(log.created_at), "MMM d, h:mm a") : 'Unknown time'}</p>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-4">No recent audit logs</p>
            )}
          </div>
        </div>
      )}

      {/* Active Certificate Modal Popup */}
      {showRecognitionModal && profile.active_recognition && (
        <CertificateModal
          recognition={profile.active_recognition}
          employeeName={`${profile.first_name} ${profile.last_name || ""}`.trim()}
          onClose={() => setShowRecognitionModal(false)}
        />
      )}

      {/* 
        ========================================
        MAIN CONTENT SPLIT (Left: Menu, Right: Metrics)
        ========================================
      */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        
        {/* LEFT / CENTER: MAIN MENU HUB (8 Cols) */}
        <div className="lg:col-span-12 space-y-6">
          
          <div className="grid grid-cols-2 md:grid-cols-3 gap-6">
            <MenuCard 
              href="/leaves" 
              icon={Palmtree3D} 
              title="Leaves & WFH" 
              subtitle="Apply & view status"
              color="emerald" 
            />
            <MenuCard 
              href="/announcements" 
              icon={Megaphone3D} 
              title="Updates" 
              subtitle="Company news"
              color="blue" 
            />
            <MenuCard 
              href="/calendar" 
              icon={CalendarDays3D} 
              title="Leave Calendar" 
              subtitle="Your schedule"
              color="violet" 
            />
            <MenuCard 
              href="/documents" 
              icon={FileText3D} 
              title="Request HR Documents" 
              subtitle="Request letters"
              color="amber" 
            />
            <MenuCard 
              href="/documents" 
              icon={Download3D} 
              title="Downloads" 
              subtitle="Approved files"
              color="rose" 
            />
            <MenuCard 
              href="/policies" 
              icon={BookOpen3D} 
              title="HR Policies" 
              subtitle="Rules & guidelines"
              color="cyan" 
            />
            <MenuCard 
              href="/profile" 
              icon={UserCircle3D} 
              title="My Profile" 
              subtitle="View details"
              color="indigo" 
              className="md:col-span-2 lg:col-span-1"
            />
            
            <Link 
              href="/hall"
              className="md:col-span-3 lg:col-span-2 group relative rounded-md p-5 sm:p-6 bg-white dark:bg-slate-800 text-slate-900 dark:text-white border border-slate-200/90 dark:border-slate-700/60 hover:border-[var(--portal-primary-color)]/40 dark:hover:border-purple-400/40 transition-colors duration-200"
            >
              <div className="relative z-10 flex items-center justify-between h-full">
                <div className="space-y-1">
                  {(user?.role === "Super Admin" || user?.role === "Team Lead") && (
                    <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400 mb-0.5">
                      <Building2 className="w-3.5 h-3.5 text-slate-400" />
                      <span className="text-xs font-medium">Management Only</span>
                    </div>
                  )}
                  <h3
                    style={{ fontFamily: 'Inter, sans-serif', fontSize: "14px", lineHeight: "20px", fontWeight: 600, color: "rgb(15, 24, 36)" }}
                    className="dark:text-white leading-tight box-title"
                  >
                    View The Hall
                  </h3>
                </div>
                <div className="w-10 h-10 rounded-md bg-slate-100 dark:bg-slate-700/60 text-slate-600 dark:text-slate-300 flex items-center justify-center">
                  <ArrowRight className="w-5 h-5" />
                </div>
              </div>
            </Link>
          </div>
        </div>


      </div>

      {/* 
        ========================================
        BOTTOM: FULL-WIDTH HORIZONTAL LEAVE SUMMARY
        ========================================
      */}
      <div ref={leaveSummaryRef} className="premium-card wave-card p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          
          {/* Left section: title and stats grid */}
          <div className="flex-1 space-y-5">
            <h2 className="text-lg font-semibold text-emerald-300 flex items-center gap-2">
              <CalendarDays3D className="w-5 h-5" />
              Leave Summary
            </h2>

            {/* Probation notice */}
            {leave_metrics.is_in_probation && (
              <div className="bg-amber-500/10 border border-amber-500/30 rounded-md p-4 text-amber-300 text-sm space-y-1">
                <p className="font-semibold flex items-center gap-2">Currently Under Probation</p>
                <p className="text-amber-300/80 text-xs">Paid leave benefits will become active on <strong className="text-amber-200">{new Date(leave_metrics.probation_end_date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}</strong>. All leaves during probation are treated as Unpaid (LOP).</p>
              </div>
            )}
            
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {/* Casual Leave Indicator */}
              <div className="flex items-center justify-between p-4 rounded-md bg-white/5 border border-slate-200 dark:border-white/10 group hover:bg-slate-200 dark:hover:bg-white/10 transition duration-300">
                <div>
                  <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Casual Leaves</p>
                  <p className="text-2xl font-semibold text-slate-900 dark:text-white mt-1">{Math.max(0, leave_metrics.casual_leave_balance)}</p>
                </div>
                <div className="w-10 h-10 rounded-full bg-emerald-500/20 flex items-center justify-center text-emerald-400 transition-transform">
                  <Palmtree3D data-tile="" className="w-5 h-5" />
                </div>
              </div>

              {/* Sick Leave Indicator */}
              <div className="flex items-center justify-between p-4 rounded-md bg-white/5 border border-slate-200 dark:border-white/10 group hover:bg-slate-200 dark:hover:bg-white/10 transition duration-300">
                <div>
                  <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Sick Leaves</p>
                  <p className="text-2xl font-semibold text-slate-900 dark:text-white mt-1">{Math.max(0, leave_metrics.sick_leave_balance)}</p>
                </div>
                <div className="w-10 h-10 rounded-full bg-rose-500/20 flex items-center justify-center text-rose-400 transition-transform">
                  <Stethoscope3D data-tile="" className="w-5 h-5" />
                </div>
              </div>

              {/* Total Leaves Taken Indicator */}
              <div className="flex items-center justify-between p-4 rounded-md bg-white/5 border border-slate-200 dark:border-white/10 group hover:bg-slate-200 dark:hover:bg-white/10 transition duration-300">
                <div>
                  <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Total Taken</p>
                  <p className="text-2xl font-semibold text-slate-900 dark:text-white mt-1">{Math.max(0, leave_metrics.total_leaves_taken)}</p>
                </div>
                <div className="w-10 h-10 rounded-full bg-indigo-500/20 flex items-center justify-center text-indigo-400 transition-transform">
                  <CalendarDays3D data-tile="" className="w-5 h-5" />
                </div>
              </div>
            </div>
          </div>

          {/* Right section: pending notice and apply action */}
          <div className="flex flex-col justify-center items-stretch lg:items-end gap-3 shrink-0 min-w-[260px] w-full lg:w-auto pt-4 lg:pt-8">
            {leave_metrics.pending_leaves > 0 && (
              <div className="flex items-center gap-2 text-orange-600 dark:text-orange-400 text-xs font-medium justify-center lg:justify-start w-full">
                <Clock className="w-4 h-4 shrink-0" />
                <span>{leave_metrics.pending_leaves} request(s) pending approval</span>
              </div>
            )}
            
            <Link 
              href="/leaves/apply" 
              className="w-full flex items-center justify-center gap-2 bg-[#00BDA1] hover:bg-[#00A58C] text-white font-semibold py-3.5 px-6 rounded-[9px] hover:shadow-xl transition duration-300 active:scale-95 whitespace-nowrap"
            >
              <Palmtree className="w-5 h-5" />
              Apply for Leave
            </Link>
          </div>
        </div>
      </div>
      <div className="h-32 md:hidden" aria-hidden="true" />
      {/* Sticky floating mobile Apply Leave button */}
      {!isLeaveSummaryVisible && (
        <div className="fixed bottom-11 left-3 right-[4.75rem] z-40 md:hidden animate-in fade-in slide-in-from-bottom-5 duration-300">
          <Link
            href="/leaves/apply"
            className="w-full flex items-center justify-center gap-2 bg-[#00BDA1] hover:bg-[#00A58C] text-white font-semibold py-3.5 px-6 rounded-[9px] shadow-md active:scale-95 transition duration-150"
          >
            <Plus className="w-5 h-5" />
            Apply Leave
          </Link>
        </div>
      )}
    </div>
  );
}

// Growing Together Card — Redesigned with Exact Visual Design from Screenshot
function GrowingTogetherCard({ liveStats, defaultStats }: { liveStats: any; defaultStats?: any }) {
  const current = liveStats || defaultStats;
  if (!current) return null;
  const years = current.years ?? 0;
  const months = current.months ?? 0;
  const days = current.days ?? 0;
  const hours = String(current.hours ?? 0).padStart(2, "0");
  const minutes = String(current.minutes ?? 0).padStart(2, "0");
  const seconds = String(current.seconds ?? 0).padStart(2, "0");

  const statBoxes = [
    { label: "YRS", value: years },
    { label: "MTH", value: months },
    { label: "DAYS", value: days },
    { label: "HRS", value: hours },
    { label: "MINS", value: minutes },
    { label: "SECS", value: seconds },
  ];

  return (
    <div className="gt-card w-full lg:w-auto rounded-[22px] p-3.5 sm:p-4.5 transition duration-300 backdrop-blur-md relative overflow-hidden bg-[#0b1220]/90 border border-white/10"
    >

      {/* Top Header */}
      <div className="flex items-center justify-between gap-2 sm:gap-4 mb-3 sm:mb-3.5 relative z-10">
        {/* Left: Golden Badge + Title */}
        <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
          <div className="gt-badge w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-white/10 flex items-center justify-center text-white shrink-0">
            <Users3D data-tile="" aria-hidden="true" className="w-4.5 h-4.5 sm:w-5 sm:h-5 text-white" strokeWidth={1.5} />
          </div>
          <h4 className="gt-title text-[13px] font-medium text-white leading-tight truncate">
            Growing together
          </h4>
        </div>

        {/* Right: Ring / Gauge Icon */}
        <div className="gt-ring w-6 h-6 sm:w-7 sm:h-7 rounded-full border border-white/20 flex items-center justify-center shrink-0 ml-1">
          <svg aria-hidden="true" className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-slate-300 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="9.5" stroke="currentColor" strokeWidth="1.75" />
            <line x1="12" y1="2.5" x2="12" y2="5" stroke="currentColor" strokeWidth="2" />
            <line x1="12" y1="12" x2="16.5" y2="7.5" stroke="currentColor" strokeWidth="2" />
            <circle cx="12" cy="12" r="1.5" fill="currentColor" />
          </svg>
        </div>
      </div>

      {/* 6 Stat Boxes */}
      <div className="grid grid-cols-6 gap-1 sm:gap-2 relative z-10">
        {statBoxes.map((box, idx) => (
          <div
            key={idx}
            className="gt-box rounded-xl py-1.5 sm:py-2.5 px-0.5 sm:px-2 flex flex-col items-center justify-center text-center min-w-0 bg-[#060a12]/80 border border-white/10"
          >
            <span className="gt-num font-mono text-sm sm:text-lg md:text-xl font-medium leading-tight text-white">
              {box.value}
            </span>
            <span className="gt-lbl text-xs mt-1 sm:mt-1.5 leading-none text-slate-300">
              {box.label}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

// Avatar that always shows initials underneath — photo overlays on top, hidden on error
function PhotoAvatar({ src, name, className = "", textClass = "" }: { src?: string|null; name: string; className?: string; textClass?: string }) {
  const initials = name.split(' ').filter(Boolean).map(n => n[0]).join('').substring(0, 2).toUpperCase();
  return (
    <div className={`relative overflow-hidden flex items-center justify-center font-semibold ${className}`}>
      <span className={textClass}>{initials}</span>
      {src && (
        <img
          src={src}
          alt=""
          className="absolute inset-0 w-full h-full object-cover"
          onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }}
        />
      )}
    </div>
  );
}

function SuperAdminDashboard({ data, user, time, greeting, leaveSummaryRef, isLeaveSummaryVisible }: any) {
  const { settings: customizationSettings } = useCustomization();
  const isChristmas = customizationSettings?.season_celebration === "christmas";
  const welcomeBannerMedia = isChristmas ? "/videos/christmas-banner.mp4" : resolveCustomizationAssetUrl(customizationSettings?.welcome_banner_url || "/welcome-banner-bg.jpg");
  const isBannerVideo = isChristmas || customizationSettings?.welcome_banner_media_type === "video" || /\.(mp4|webm|ogg|mov)($|\?)/i.test(welcomeBannerMedia);
  const isPlanner = customizationSettings?.ui_theme === "planner";
  const isDarkBento = customizationSettings?.ui_theme === "dark-bento";
  const plannerDay = usePlannerDay(isPlanner, false);
  const { profile, admin_data, widgets } = data;
  const { kpis, activity_feed } = admin_data;
  const [leaveModalData, setLeaveModalData] = useState<{title: string, list: any[]} | null>(null);
  const [selectedEmployeeForAttendance, setSelectedEmployeeForAttendance] = useState<any | null>(null);

  const handleSelectEmployee = async (item: any) => {
    if (item.id) {
      setSelectedEmployeeForAttendance(item);
      return;
    }
    // Fallback if ID was not in cached list: search by name
    try {
      const res = await api.get(`/employees?search=${encodeURIComponent(item.name)}`);
      const list = res.data?.data || (Array.isArray(res.data) ? res.data : []);
      const matched = list.find((e: any) =>
        `${e.first_name || ""} ${e.last_name || ""}`.trim().toLowerCase() === (item.name || "").trim().toLowerCase()
      ) || list[0];
      if (matched) {
        setSelectedEmployeeForAttendance({
          ...matched,
          name: `${matched.first_name} ${matched.last_name}`,
        });
      } else {
        setSelectedEmployeeForAttendance(item);
      }
    } catch {
      setSelectedEmployeeForAttendance(item);
    }
  };
  
  const [activityPage, setActivityPage] = useState(1);
  const activityPerPage = 5;
  const totalActivityPages = Math.ceil(activity_feed.length / activityPerPage);
  const paginatedActivity = activity_feed.slice((activityPage - 1) * activityPerPage, activityPage * activityPerPage);

  return (
    <div className="space-y-6 w-full animate-in fade-in duration-300">
      {/* ─────────────────────────────────────────────────────────────────────────────
          SUPER ADMIN KEKA-STYLE WELCOME HERO BANNER (MATCHING ALL ROLES)
      ───────────────────────────────────────────────────────────────────────────── */}
      {isPlanner ? (
        <PlannerHero
          day={plannerDay}
          person={{ id: profile.id, first_name: profile.first_name, last_name: profile.last_name, photo: profile.profile_photo_path, designation: profile.designation, role: user?.role || profile.role }}
          snow={isChristmas}
          lines={[
            kpis.pending_requests ? `${kpis.pending_requests} ${kpis.pending_requests === 1 ? "request is" : "requests are"} waiting for review.` : "Nothing is waiting for review.",
            `${kpis.on_leave_today ?? 0} on leave and ${kpis.wfh_today ?? 0} working from home today.`,
          ]}
          office={{
            total: kpis.total_employees ?? 0,
            parts: [
              { title: "ESSL entries", count: kpis.present_today ?? 0, tone: "green" },
              { title: "Working from home", count: kpis.wfh_today ?? 0, tone: "sky" },
              { title: "On leave", count: kpis.on_leave_today ?? 0, tone: "coral" },
            ],
          }}
          action={{ href: "/leaves/approvals", label: `${kpis.pending_requests ?? 0} pending` }}
        />
      ) : isDarkBento ? (
        <DarkBentoOffice name={profile.first_name} date={format(time, "EEEE, d MMMM yyyy")} kpis={kpis} onOpenList={(title, list) => setLeaveModalData({ title, list })} />
      ) : (
      <div
        id="welcome-hero-banner-admin"
        className="relative rounded-2xl overflow-hidden p-4 sm:p-6 md:p-8 min-h-[175px] flex flex-col justify-between gap-6 select-none transition duration-300 bg-[#060c18] border border-[#1c3a63]/70 shadow-none"
      >
        {/* Video Banner Background */}
        {isBannerVideo && (
          <>
            <video
              key={welcomeBannerMedia}
              autoPlay
              muted
              loop
              playsInline
              preload="auto"
              className="absolute inset-0 w-full h-full object-cover object-center pointer-events-none"
              style={{ zIndex: 0 }}
              onLoadedMetadata={(e) => {
                e.currentTarget.play().catch(() => {});
              }}
            >
              <source src={welcomeBannerMedia} type={welcomeBannerMedia.endsWith(".webm") ? "video/webm" : "video/mp4"} />
            </video>
            {/* Balanced translucent dark overlay for contrast while keeping looping video visible */}
            <div
              className="absolute inset-0 pointer-events-none z-[1] bg-[linear-gradient(to_bottom,rgba(6,12,24,0.78)_0%,rgba(6,12,24,0.52)_50%,rgba(6,12,24,0.80)_100%)] lg:bg-[linear-gradient(to_right,rgba(6,12,24,0.80)_0%,rgba(6,12,24,0.55)_45%,rgba(6,12,24,0.75)_100%)]"
            />
          </>
        )}

        {/* Building Facade Background — visible on the right side when video is not active */}
        {!isBannerVideo && (
          <div
            className="absolute right-0 top-0 bottom-0 w-full sm:w-3/4 lg:w-[58%] pointer-events-none bg-right bg-cover opacity-50 mix-blend-screen"
            style={{
              backgroundImage: `url('${welcomeBannerMedia}')`,
              maskImage: "linear-gradient(to right, transparent 0%, transparent 28%, rgba(0,0,0,0.5) 52%, rgba(0,0,0,1) 100%)",
              WebkitMaskImage: "linear-gradient(to right, transparent 0%, transparent 28%, rgba(0,0,0,0.5) 52%, rgba(0,0,0,1) 100%)",
            }}
          />
        )}

        {/* Ambient Gradients & Shapes from welcome_card.html (kept unchanged, layered over video) */}
        <div className="absolute inset-0 pointer-events-none overflow-hidden z-[2]">
          {/* Base radial gradient when not video */}
          {!isBannerVideo && (
            <div className="absolute inset-0 bg-[#060c18]" />
          )}


        </div>

        {/* ── TOP ROW: PROFILE & PENDING ITEMS ── */}
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6 relative z-10">
          {/* Left: Avatar & Admin Information */}
          <div className="flex items-start sm:items-center gap-3.5 sm:gap-6 min-w-0">
            {/* Avatar with Radiant Neon Gradient Ring & Green Online Status Dot from welcome_card.html */}
            <div className="relative shrink-0">
              <div className="relative p-[5px] rounded-full bg-white/25">
                <div className="w-18 h-18 sm:w-22 sm:h-22 rounded-full overflow-hidden bg-slate-900 border-[3px] border-[#070e1b]">
                  <PhotoAvatar
                    src={profile.profile_photo_path}
                    name={`${profile.first_name} ${profile.last_name || ""}`.trim()}
                    className="w-full h-full object-cover"
                    textClass="text-white text-xl font-semibold"
                  />
                </div>
              </div>

              {/* Active Online Green Dot */}
              <span className="absolute bottom-1 right-1 w-4.5 h-4.5 sm:w-5 sm:h-5 rounded-full bg-[#12dc9a] border-[3px] border-[#070e1b] shadow-xs" />
            </div>

            {/* Profile Info Details */}
            <div className="min-w-0 space-y-1.5 flex-1">
              {/* Name & Role Pill */}
              <div className="flex items-center gap-2 sm:gap-2.5 flex-wrap">
                <Link
                  href="/profile"
                  className="text-xl sm:text-2xl md:text-[28px] font-medium text-white hover:text-white/80 transition-colors flex items-center gap-1.5 sm:gap-2 group cursor-pointer"
                >
                  <span className="truncate">{profile.first_name} {profile.last_name || ""}</span>
                  <ExternalLink aria-hidden="true" className="w-4 h-4 opacity-60 group-hover:opacity-100 transition-opacity text-slate-200 shrink-0" />
                </Link>

                <WelcomeRolePill role="Super Admin" />
              </div>

              {/* Subtitle: Role • Location */}
              <p className="text-[13px] text-slate-300 flex items-center gap-2 flex-wrap">
                <span>{profile.designation || "Super Administrator"}</span>
                <span className="text-slate-500">•</span>
                <span>Inter Smart, Kochi</span>
              </p>

              {/* Date & Time */}
              <div className="flex items-center gap-2.5 sm:gap-3.5 flex-wrap pt-1">
                <div className="inline-flex items-center gap-1.5 text-[13px] text-slate-200 flex-wrap">
                  <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span>{format(time, "EEEE, d MMMM yyyy")}</span>
                  <span className="text-slate-500">•</span>
                  <span className="whitespace-nowrap tabular-nums">
                    {format(time, "h:mm:ss a")}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Right: Pending Items Card Only (Growing Together hidden for Super Admin) */}
          <div className="z-10 shrink-0">
            <Link
              href="/leaves/approvals"
              className="group flex flex-col justify-center bg-white/5 border border-white/15 hover:border-white/30 transition-colors rounded-xl p-4 sm:p-5 cursor-pointer min-w-[190px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
            >
              <p className="text-xs font-medium text-slate-300 mb-2">

                Pending Items
              </p>
              <div className="flex items-baseline gap-2">
                <p className="text-3xl sm:text-4xl font-semibold text-white tabular-nums">
                  {kpis.pending_requests}
                </p>
                <p className="text-xs text-slate-400 font-semibold">request{kpis.pending_requests !== 1 ? 's' : ''}</p>
              </div>
              <p className="text-xs text-slate-400 mt-2 group-hover:text-white transition-colors">
                Awaiting review
              </p>
            </Link>
          </div>
        </div>

        {/* Bottom row: greeting and company tagline */}
        <div className="flex items-center gap-4 relative z-10 pt-3 border-t border-white/10">
          <span className="text-[13px] text-slate-300 whitespace-nowrap">
            Good to see you back
          </span>
          <p className="hidden sm:block ml-auto shrink-0 text-[13px] leading-5 text-slate-300 text-right">
            Stronger People<br />Brighter Tomorrows
          </p>
        </div>
      </div>
      )}

      {/* KPI Cards (4 cols); the Register theme shows the same figures as an attendance register */}
      {customizationSettings?.ui_theme === "register" ? (
        <TodayRegister kpis={kpis} onOpenList={(title, list) => setLeaveModalData({ title, list })} />
      ) : isPlanner ? (
        <>
          <PlannerTiles tiles={officeTiles(kpis, (title, list) => setLeaveModalData({ title, list }))} />
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
            <PlannerWeek />
            <PlannerWater />
          </div>
        </>
      ) : !isDarkBento && (
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 md:gap-6">
        <KPICard title="Employees" value={kpis.total_employees} trend={kpis.trends.employees} icon={UserCircle3D} color="bg-blue-500" href="/employees" />
        <KPICard
          title="ESSL entries"
          value={kpis.present_today}
          trend={kpis.trends.attendance}
          icon={Fingerprint3D}
          color="bg-emerald-500"
          onClick={() => setLeaveModalData({
            title: "Essl Entries Today",
            list: kpis.present_today_list || []
          })}
        />
        <KPICard
          title="On Leave"
          value={kpis.on_leave_today}
          trend=""
          icon={Palmtree3D}
          color="bg-orange-500"
          onClick={() => setLeaveModalData({
            title: "On Leave Today",
            list: kpis.on_leave_today_list || []
          })}
        />
        <KPICard
          title="WFH"
          value={kpis.wfh_today}
          trend=""
          icon={Home3D}
          color="bg-cyan-500"
          onClick={() => setLeaveModalData({
            title: "Working From Home Today",
            list: kpis.wfh_today_list || []
          })}
        />

      </div>
      )}

      <CardTones tones={customizationSettings?.ui_theme === "analytics-bento"} />
      {customizationSettings?.ui_theme === "analytics-bento" && <AttendanceAnalytics />}
      {isPlanner && <PlannerAnalytics />}

      {/* Analytics Charts Section */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mt-8">
        {/* Employee Status Pie Chart */}
        {isPlanner ? (
          <PlannerDonut
            title="Today's attendance"
            sub="Point at a slice to read it"
            total={kpis.total_employees ?? 0}
            unit="employees"
            parts={[
              { name: "Checked in", value: kpis.present_today ?? 0, tone: "green" },
              { name: "Working from home", value: kpis.wfh_today ?? 0, tone: "sky" },
              { name: "On leave", value: kpis.on_leave_today ?? 0, tone: "coral" },
              { name: "Not checked in", value: Math.max(0, (kpis.total_employees ?? 0) - (kpis.present_today ?? 0) - (kpis.on_leave_today ?? 0) - (kpis.wfh_today ?? 0)), tone: "track" },
            ]}
          />
        ) : (
        <div className="bg-white dark:bg-slate-800 rounded-md p-4 sm:p-5 border border-slate-200 dark:border-slate-700/60 shadow-sm">
          <h2 style={{ fontFamily: 'var(--portal-font-family, Inter, sans-serif)', fontSize: "calc(14px * var(--portal-heading-multiplier, 1))", lineHeight: "20px", fontWeight: 600, color: "rgb(15, 24, 36)" }} className="dark:text-white mb-2 sm:mb-3 flex items-center gap-2 box-title">
            <span aria-hidden="true" className="h-2 w-2 rounded-full bg-emerald-500" />
            Today&apos;s attendance
          </h2>
          {kpis?.total_employees ? (
            <div className="h-40 flex flex-col">
              {(() => {
                const slices = [
                  { name: 'Checked In', value: kpis.present_today ?? 0, color: '#2F7A5B' },
                  { name: 'On Leave', value: kpis.on_leave_today ?? 0, color: '#3E6FA3' },
                  { name: 'WFH', value: kpis.wfh_today ?? 0, color: '#C4583D' },
                  { name: 'Not Checked In', value: Math.max(0, (kpis.total_employees ?? 0) - (kpis.present_today ?? 0) - (kpis.on_leave_today ?? 0) - (kpis.wfh_today ?? 0)), color: '#CBD5E1' },
                ];
                // Zero-size slices left a stray sliver when one group held everyone: draw only real slices, keep all four in the legend.
                const drawn = slices.filter((x) => x.value > 0);
                return (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart margin={{ top: 5, right: 0, bottom: 0, left: 0 }}>
                  <Pie
                    data={drawn}
                    isAnimationActive={false}
                    cx="50%"
                    cy="72%"
                    startAngle={180}
                    endAngle={0}
                    innerRadius={52}
                    outerRadius={75}
                    paddingAngle={drawn.length > 1 ? 2 : 0}
                    labelLine={false}
                    label={false}
                    fill="#8884d8"
                    dataKey="value"
                  >
                    {drawn.map((x) => <Cell key={x.name} fill={x.color} />)}
                  </Pie>
                  <Tooltip
                    formatter={(value) => `${value} employees`}
                    contentStyle={{ backgroundColor: '#0f172a', border: '1px solid #334155', borderRadius: '8px', color: '#ffffff', boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.5)' }}
                    itemStyle={{ color: '#ffffff', fontWeight: 500 }}
                    labelStyle={{ color: '#ffffff', fontWeight: 600 }}
                  />
                  <Legend
                    layout="horizontal"
                    align="center"
                    verticalAlign="bottom"
                    content={() => (
                      <ul className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
                        {slices.map((x) => (
                          <li key={x.name} className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400">
                            <span aria-hidden="true" className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: x.color }} />
                            {x.name}
                          </li>
                        ))}
                      </ul>
                    )}
                  />
                </PieChart>
              </ResponsiveContainer>
                );
              })()}
            </div>
          ) : (
            <div className="h-40 flex items-center justify-center text-slate-500 dark:text-slate-400">No employee data available</div>
          )}
        </div>
        )}

        {/* Leave Requests Status Bar Chart */}
        <div className="bg-white dark:bg-slate-800 rounded-md p-4 sm:p-5 border border-slate-200 dark:border-slate-700/60 shadow-sm">
          <h2 style={{ fontFamily: 'var(--portal-font-family, Inter, sans-serif)', fontSize: "calc(14px * var(--portal-heading-multiplier, 1))", lineHeight: "20px", fontWeight: 600, color: "rgb(15, 24, 36)" }} className="dark:text-white mb-2 sm:mb-3 flex items-center gap-2 box-title">
            <Palmtree3D className="w-5 h-5 text-slate-500 dark:text-slate-400" />
            Leave Requests Today
          </h2>
          {kpis ? (
            <div className="h-40 flex flex-col items-center justify-center gap-1">
              <span className="text-[28px] leading-8 font-semibold tabular-nums text-slate-900 dark:text-white">{kpis.on_leave_today ?? 0}</span>
              <span className="text-xs text-slate-500 dark:text-slate-400">{(kpis.on_leave_today ?? 0) === 1 ? "employee on leave today" : "employees on leave today"}</span>
            </div>
          ) : (
            <div className="h-40 flex items-center justify-center text-slate-500 dark:text-slate-400">No data available</div>
          )}
        </div>
      </div>

      {/* 
        ========================================
        ENGAGEMENT SECTION: Updates, Celebrations, Birthdays
        ========================================
      */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 mb-8 mt-6">
        {/* Announcements — Rotating Card */}
        {widgets.company_updates.length > 1 ? (
          <RotatingCard
              title="Company Announcements"
              subtitle="Latest company news and updates"
              icon={Megaphone3D}
              iconColorClass="text-slate-500 dark:text-slate-400"
              items={widgets.company_updates}
              emptyMessage="No announcements yet"
              renderItem={(update) => (
                <div className="space-y-3">
                  <p className="text-sm font-semibold text-slate-900 dark:text-white leading-tight break-words">{update.title}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed line-clamp-4">{update.content || 'No description'}</p>
                  <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-white/10">
                    <p className="text-xs text-slate-500">{format(parseISO(update.created_at), "MMM d, yyyy")}</p>
                    <Link href="/announcements" className="text-xs font-semibold text-[var(--portal-primary-color)] dark:text-slate-200 hover:underline">View →</Link>
                  </div>
                </div>
              )}
            />
        ) : (
          <div className="premium-card wave-card p-6">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 style={{ fontFamily: 'var(--portal-font-family, Inter, sans-serif)', fontSize: "calc(14px * var(--portal-heading-multiplier, 1))", lineHeight: "20px", fontWeight: 600, color: "rgb(15, 24, 36)" }} className="dark:text-white flex items-center gap-2 box-title">
                  <Megaphone3D className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                  Company Announcements
                </h3>
                <p style={{ fontSize: "var(--portal-desc-size, 13px)", lineHeight: "20px", color: "rgb(94, 105, 120)" }} className="dark:text-slate-400 font-normal box-subtitle card-desc">
                  Latest company news and updates
                </p>
              </div>
              <Link href="/announcements" className="shrink-0 whitespace-nowrap text-xs font-medium text-[var(--portal-primary-color)] dark:text-slate-200 hover:underline">View all</Link>
            </div>
            <div className="space-y-3">
                {widgets.company_updates.length === 0 ? (
                  <p style={{ fontSize: "var(--portal-body-size, 12px)", lineHeight: "18px" }} className="text-slate-500 dark:text-slate-400 font-normal empty-state-text">No recent announcements.</p>
                ) : (
                  widgets.company_updates.slice(0, 1).map((update: any, idx: number) => (
                    <div key={idx} className="flex gap-3 items-start border-b border-slate-200 dark:border-white/10 pb-3 last:border-0 last:pb-0">
                      <div className="w-2 h-2 mt-1.5 rounded-full bg-[var(--portal-primary-color)] shrink-0"></div>
                      <div>
                        <p className="text-sm font-medium text-slate-900 dark:text-white leading-tight">{update.title}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{format(new Date(update.created_at), "MMM d, yyyy")}</p>
                      </div>
                    </div>
                  ))
                )}
            </div>
          </div>
        )}

        {/* Work Anniversaries — rotating, 30-day filter */}
        {(() => {
          const today = new Date(); today.setHours(0,0,0,0);
          const filteredAnni = (widgets.anniversaries || []).filter((a: any) => {
            const d = new Date(a.date); d.setHours(0,0,0,0);
            const diff = Math.round((d.getTime() - today.getTime()) / 86400000);
            return diff >= 0 && diff <= 30;
          }).map((a: any) => {
            const d = new Date(a.date); d.setHours(0,0,0,0);
            return { ...a, days_remaining: Math.round((d.getTime() - today.getTime()) / 86400000) };
          });
          return (
            <RotatingCard
              title="Work Anniversaries"
              subtitle="Team milestones in the next 30 days"
              icon={PartyPopper3D}
              iconColorClass="text-slate-500 dark:text-slate-400"
              items={filteredAnni}
              emptyMessage="No work anniversaries in the next 30 days."
              renderItem={(a) => (
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">{a.name}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{a.years} Year{a.years !== 1 ? 's' : ''} with Inter Smart</p>
                  </div>
                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">{format(new Date(a.date), "MMM d")}</span>
                    {a.days_remaining === 0 ? (
                      <span className="text-xs font-medium bg-[var(--portal-primary-color)] text-white px-2 py-0.5 rounded-md">Today</span>
                    ) : (
                      <span className="text-xs font-medium tabular-nums bg-slate-100 dark:bg-white/10 text-slate-600 dark:text-slate-300 px-2 py-0.5 rounded-md">In {Math.floor(a.days_remaining)} d</span>
                    )}
                  </div>
                </div>
              )}
            />
          );
        })()}

        {/* Upcoming Birthdays Widget with Wishes */}
        <div className="bg-white dark:bg-slate-800 rounded-md p-6 border border-slate-200/90 dark:border-slate-700/60 shadow-sm min-h-[240px] flex flex-col justify-between">
          <UpcomingBirthdaysWithWishes items={widgets.upcoming_birthdays} />
        </div>

        {/* Leaderboard Widget */}
        <LeaderboardWidget />

        {/* Manage Employees Widget */}
        <Link href="/employees" className="block h-full group">
          <div className="premium-card p-6 h-full flex flex-col justify-between hover:border-slate-300 dark:hover:border-slate-600 transition-colors">
            <div>
              <div className="flex items-center justify-between mb-4">
                <h3 style={{ fontFamily: 'var(--portal-font-family, Inter, sans-serif)', fontSize: "calc(14px * var(--portal-heading-multiplier, 1))", lineHeight: "20px", fontWeight: 600, color: "rgb(15, 24, 36)" }} className="dark:text-white flex items-center gap-2 box-title">
                  <Users className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                  Manage Employees
                </h3>
                <span className="shrink-0 whitespace-nowrap text-xs font-medium text-[var(--portal-primary-color)] dark:text-slate-200 group-hover:underline flex items-center gap-1">
                  Manage <ArrowRight aria-hidden="true" className="w-3 h-3" />
                </span>
              </div>
              <p style={{ fontSize: "var(--portal-desc-size, 13px)", lineHeight: "20px" }} className="text-slate-500 dark:text-slate-400 leading-relaxed card-desc box-subtitle">
                View directory, create & edit employee profiles, and manage team allocations.
              </p>
            </div>
            <div className="pt-4 mt-4 border-t border-slate-200 dark:border-white/10 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Employee Directory</span>
              <span className="text-xs text-slate-500 dark:text-slate-400">Go to section</span>
            </div>
          </div>
        </Link>

        {/* Attendance Management Widget */}
        <Link href="/attendance/management" className="block h-full group">
          <div className="premium-card p-6 h-full flex flex-col justify-between hover:border-slate-300 dark:hover:border-slate-600 transition-colors">
            <div>
              <div className="flex items-center justify-between mb-4">
                <h3 style={{ fontFamily: 'var(--portal-font-family, Inter, sans-serif)', fontSize: "calc(14px * var(--portal-heading-multiplier, 1))", lineHeight: "20px", fontWeight: 600, color: "rgb(15, 24, 36)" }} className="dark:text-white flex items-center gap-2 box-title">
                  <Clock className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                  Attendance Management
                </h3>
                <span className="shrink-0 whitespace-nowrap text-xs font-medium text-[var(--portal-primary-color)] dark:text-slate-200 group-hover:underline flex items-center gap-1">
                  Manage <ArrowRight aria-hidden="true" className="w-3 h-3" />
                </span>
              </div>
              <p style={{ fontSize: "var(--portal-desc-size, 13px)", lineHeight: "20px" }} className="text-slate-500 dark:text-slate-400 leading-relaxed card-desc box-subtitle">
                Review daily attendance logs, biometric punches, check-in/out times & corrections.
              </p>
            </div>
            <div className="pt-4 mt-4 border-t border-slate-200 dark:border-white/10 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Live Attendance</span>
              <span className="text-xs text-slate-500 dark:text-slate-400">Open console</span>
            </div>
          </div>
        </Link>
      </div>

      {/* 12-Column Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 mt-8">
        {/* Left 70% (8 cols) */}
        <div className="lg:col-span-8 space-y-8">
          
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 mb-4">
             {/* Quick Actions (Moved from right side to main area) */}
             <QuickActionCard href="/leaves" icon={Palmtree3D} title="Leaves" color="emerald" />
             <QuickActionCard href="/announcements" icon={Megaphone3D} title="Updates" color="blue" />
             <QuickActionCard href="/documents" icon={Download3D} title="Downloads" color="rose" />
             <QuickActionCard href="/policies" icon={BookOpen3D} title="Policies" color="cyan" />
             
             <Link 
              href="/hall" 
              className="lg:col-span-2 group relative overflow-hidden rounded-md p-6 bg-white dark:bg-slate-800 text-slate-900 dark:text-white hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors border border-slate-200 dark:border-slate-700/60"
            >
              <div className="relative z-10 flex items-center justify-between h-full">
                <div className="space-y-1">
                  <span className="text-sm font-semibold text-slate-900 dark:text-white relative z-10">View The Hall</span>
                </div>
                <div aria-hidden="true" className="w-10 h-10 rounded-md bg-slate-100 dark:bg-white/10 flex items-center justify-center">
                  <ArrowRight className="w-5 h-5" />
                </div>
              </div>
            </Link>
          </div>

          {/* Activity Feed */}
          <div className="premium-card wave-card p-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 style={{ fontFamily: 'var(--portal-font-family, Inter, sans-serif)', fontSize: "calc(14px * var(--portal-heading-multiplier, 1))", lineHeight: "20px", fontWeight: 600, color: "rgb(15, 24, 36)" }} className="dark:text-white flex items-center gap-2 box-title">
                  <Activity3D className="w-4 h-4 text-[var(--portal-primary-color)] dark:text-slate-200" />
                  Recent Activity
                </h3>
                <p style={{ fontSize: "var(--portal-desc-size, 13px)", lineHeight: "20px", color: "rgb(94, 105, 120)" }} className="dark:text-slate-400 font-normal box-subtitle card-desc">
                  Latest actions across the portal
                </p>
              </div>
              <Link href="/activities" className="text-xs font-medium text-[var(--portal-primary-color)] dark:text-slate-200 hover:underline">View All</Link>
            </div>
            <div className="space-y-4">
              {paginatedActivity.map((act: any, i: number) => (
                <div key={i} className="flex items-start gap-3">
                  <div className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${act.type === 'leave' ? 'bg-orange-500/20 text-orange-400' : act.type === 'user' ? 'bg-emerald-500/20 text-emerald-400' : 'bg-blue-500/20 text-blue-400'}`}>
                    {act.type === 'leave' ? <Palmtree3D data-tile="" className="w-4 h-4"/> : act.type === 'user' ? <UserCircle3D data-tile="" className="w-4 h-4"/> : <BookOpen3D data-tile="" className="w-4 h-4"/>}
                  </div>
                  <div>
                    <p className="text-sm font-medium text-slate-900 dark:text-white">{act.message}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{format(new Date(act.date), "MMM d, h:mm a")}</p>
                  </div>
                </div>
              ))}
              {activity_feed.length === 0 && <p className="text-sm text-slate-500 dark:text-slate-400">No recent activity in the last 2 days.</p>}
              
              {/* Pagination */}
              {totalActivityPages > 1 && (
                <div className="flex items-center justify-between pt-2">
                  <button
                    onClick={() => setActivityPage(p => Math.max(1, p - 1))}
                    disabled={activityPage === 1}
                    className="text-xs font-semibold text-[var(--portal-primary-color)] dark:text-slate-200 disabled:opacity-50"
                  >
                    Previous
                  </button>
                  <span className="text-xs text-slate-500 dark:text-slate-400">Page {activityPage} of {totalActivityPages}</span>
                  <button
                    onClick={() => setActivityPage(p => Math.min(totalActivityPages, p + 1))}
                    disabled={activityPage === totalActivityPages}
                    className="text-xs font-semibold text-[var(--portal-primary-color)] dark:text-slate-200 disabled:opacity-50"
                  >
                    Next
                  </button>
                </div>
              )}
            </div>
          </div>

        </div>

        {/* Right 30% (4 cols) */}
        <div className="lg:col-span-4 space-y-8">


          {/* Upcoming Holidays */}
          <UpcomingHolidaysCard holidays={widgets.upcoming_holidays || []} />

          {/* Leave Summary (Reused from regular dashboard) */}
           <div className="premium-card wave-card p-6">
            <div className="flex items-center justify-between mb-5">
              <div>
                <h3 style={{ fontFamily: 'var(--portal-font-family, Inter, sans-serif)', fontSize: "calc(14px * var(--portal-heading-multiplier, 1))", lineHeight: "20px", fontWeight: 600, color: "rgb(15, 24, 36)" }} className="dark:text-white flex items-center gap-2 box-title">
                  <CalendarDays3D className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                  Company Leave Overview
                </h3>
                <p style={{ fontSize: "var(--portal-desc-size, 13px)", lineHeight: "20px", color: "rgb(94, 105, 120)" }} className="dark:text-slate-400 font-normal box-subtitle card-desc">
                  Leave summary for today
                </p>
              </div>
              <Link href="/manage-leaves" className="text-xs font-medium text-[var(--portal-primary-color)] dark:text-slate-200 hover:underline">Manage</Link>
            </div>
            <div className="space-y-4">
               <div className="flex justify-between items-center bg-white/5 border border-slate-200 dark:border-white/10 p-4 rounded-md">
                 <span className="text-sm font-semibold text-slate-600 dark:text-slate-300">Pending Requests</span>
                 <span className="text-xl font-semibold text-slate-900 dark:text-white">{kpis.pending_requests}</span>
               </div>
               <div className="flex justify-between items-center bg-white/5 border border-slate-200 dark:border-white/10 p-4 rounded-md">
                 <span className="text-sm font-semibold text-slate-600 dark:text-slate-300">On Leave Today</span>
                 <span className="text-xl font-semibold text-slate-900 dark:text-white">{kpis.on_leave_today}</span>
               </div>
            </div>
          </div>

        </div>
      </div>

      {/* Leave / Present Details Drawer Modal */}
      <Dialog
        open={!!leaveModalData && !selectedEmployeeForAttendance}
        onOpenChange={(open) => !open && setLeaveModalData(null)}
      >
        <DialogContent
          className="sm:max-w-md bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white p-0 overflow-hidden flex flex-col shadow-2xl"
        >
          {/* Header with Royal Purple gradient accent matching other drawers */}
          <div className="relative px-6 py-5 border-b border-slate-100 dark:border-slate-800 bg-gradient-to-b from-purple-50/80 via-purple-50/30 to-white dark:from-slate-850 dark:to-slate-900 shrink-0">
            <div className="flex items-center justify-between pr-8">
              <DialogTitle className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2.5">
                <span>{leaveModalData?.title}</span>
                <span className="text-xs font-semibold text-[var(--portal-primary-color)] dark:text-purple-300">
                  {leaveModalData?.list.length || 0}
                </span>
              </DialogTitle>
            </div>
            <DialogDescription className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Click any employee to view their date-filtered attendance timeline
            </DialogDescription>
          </div>

          {/* Employee List Container */}
          <div className="flex-1 max-h-[calc(100vh-120px)] overflow-y-auto p-5 space-y-2.5 bg-slate-50/50 dark:bg-slate-900/50 custom-scrollbar">
            {leaveModalData?.list.length === 0 ? (
              <div className="text-center py-12 text-slate-400 text-sm">
                No employees to show.
              </div>
            ) : (
              leaveModalData?.list.map((item: any, idx: number) => {
                const empId = item.id;
                const empCode = item.employee_code;
                const empName = item.name || `${item.first_name || ""} ${item.last_name || ""}`.trim();
                const empSubtitle = item.leave_type || item.designation || "Employee";

                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleSelectEmployee(item)}
                    className="w-full flex items-center justify-between p-3.5 bg-white hover:bg-purple-50/50 dark:bg-slate-800/80 dark:hover:bg-slate-750 border border-slate-200/80 hover:border-[var(--portal-primary-color)]/40 dark:border-slate-700/80 dark:hover:border-purple-500/50 rounded-xl transition group text-left cursor-pointer shadow-xs hover:shadow-sm"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <RoyalAvatar
                        src={item.profile_photo_path}
                        name={empName}
                        userId={empId}
                        employeeCode={empCode}
                        className="w-10 h-10 rounded-full shrink-0 border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 dark:text-white group-hover:text-[var(--portal-primary-color)] dark:group-hover:text-purple-300 transition-colors truncate">
                          <RoyalName
                            name={empName}
                            userId={empId}
                            employeeCode={empCode}
                            className="font-semibold"
                          />
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5 font-medium">
                          {empSubtitle}
                          {empCode ? ` • Code: ${empCode}` : ""}
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-[var(--portal-primary-color)] dark:group-hover:text-purple-300 group-hover:translate-x-0.5 transition shrink-0 ml-2" />
                  </button>
                );
              })
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Employee Attendance Side Popup Drawer */}
      <EmployeeAttendanceDrawer
        employee={selectedEmployeeForAttendance}
        isOpen={!!selectedEmployeeForAttendance}
        onClose={() => {
          setSelectedEmployeeForAttendance(null);
          setLeaveModalData(null);
        }}
        onBack={() => {
          setSelectedEmployeeForAttendance(null);
          // leaveModalData remains open so user seamlessly returns to Present Today list!
        }}
        backButtonLabel={leaveModalData ? `← Back to ${leaveModalData.title}` : "← Change Employee"}
      />
    </div>
  );
}

function KPICard({ title, value, href, onClick, icon: Icon }: any) {
  // A stat card is a number: label, figure, and where to see the list behind it.
  const interactive = Boolean(href || onClick);
  const CardContent = (
    <div className={`wave-card h-full rounded-md p-5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700/60 text-left ${interactive ? 'group transition-colors hover:border-slate-300 dark:hover:border-slate-600' : ''}`}>
      {Icon && <Icon className="float-right ml-2 h-10 w-10" />}
      <p className="text-sm font-medium text-slate-600 dark:text-slate-300">{title}</p>
      <p className="kpi-number mt-1 tabular-nums">{value ?? 0}</p>
      {interactive && (
        <p className="mt-3 inline-flex items-center gap-1 text-xs font-medium text-[var(--portal-primary-color)] dark:text-slate-200 group-hover:underline">
          {href ? 'View all' : 'View list'}
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </p>
      )}
    </div>
  );

  if (href && !onClick) return <Link href={href} className="block h-full rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--portal-primary-color)]">{CardContent}</Link>;
  if (onClick) return <button type="button" onClick={onClick} className="block h-full w-full rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--portal-primary-color)]">{CardContent}</button>;
  return CardContent;
}

function QuickActionCard({ href, icon: Icon, title, color }: any) {
  const iconAccent: Record<string, string> = {
    emerald: 'bg-emerald-500/20 text-emerald-400',
    blue:    'bg-blue-500/20 text-blue-400',
    violet:  'bg-violet-500/20 text-violet-400',
    amber:   'bg-amber-500/20 text-amber-400',
    rose:    'bg-rose-500/20 text-rose-400',
    cyan:    'bg-cyan-500/20 text-cyan-400',
    slate:   'bg-slate-500/20 text-slate-300',
  };
  const waveBgMap: Record<string, string> = {
    emerald: 'bg-emerald-50 dark:bg-transparent',
    blue:    'bg-blue-50 dark:bg-transparent',
    violet:  'bg-violet-50 dark:bg-transparent',
    amber:   'bg-amber-50 dark:bg-transparent',
    rose:    'bg-rose-50 dark:bg-transparent',
    cyan:    'bg-cyan-50 dark:bg-transparent',
    slate:   'bg-slate-50 dark:bg-transparent',
  };
  // Quiet chrome: every quick action uses the same neutral chip.
  void iconAccent; void waveBgMap; void color;
  const accent = 'bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300';

  return (
    <Link href={href}>
      <div className="bg-white dark:bg-slate-800 rounded-md p-5 h-full relative overflow-hidden hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700/60 transition-colors group flex flex-col items-start gap-3">
        <div aria-hidden="true" className={`w-10 h-10 rounded-md ${accent} flex items-center justify-center relative z-10`}>
          <Icon data-tile="" className="w-5 h-5" />
        </div>
        <span className="text-sm font-semibold text-slate-900 dark:text-white relative z-10">{title}</span>
      </div>
    </Link>
  );
}

function EngagementCard({ title, items, icon: Icon, colorClass = "bg-orange-50/70 text-orange-600" }: any) {
  const bg = colorClass.split(' ')[0];
  const colorName = bg.replace('bg-', '').replace('-50/70', '');
  return (
    <div className={`wave-card group ${bg} rounded-md p-5 shadow-sm border border-slate-200 dark:border-slate-700/60 transition-colors`} style={{ '--wave-color': `var(--tw-color-${colorName}-100, #ffedd5)` } as any}>
      <h3 className={`font-semibold ${colorClass.split(' ')[1]} text-sm flex items-center gap-2 mb-3 relative z-10`}>
        <Icon className="w-5 h-5" />
        {title}
      </h3>
      {items.length === 0 ? (
        <p className="text-xs text-slate-500 dark:text-slate-400 font-medium relative z-10">None today</p>
      ) : (
        <div className="space-y-3 relative z-10">
          {items.map((item: any, i: number) => (
            <div key={i} className="flex justify-between items-center text-xs">
              <span className="font-semibold text-slate-900 dark:text-white">{item.name} {item.years ? `(${item.years}Y)` : ''}</span>
              <span className="text-slate-600 dark:text-slate-300 bg-white/60 px-2 py-1 rounded-md shadow-sm font-semibold">{format(new Date(item.date), "MMM d")}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// Auto-rotating card: shows one item at a time, fades every 3s, pauses on hover
function RotatingCard({
  title, subtitle, icon: Icon, iconColorClass, headerClass, items, emptyMessage, renderItem, cardHeight = 224
}: {
  title: string; subtitle?: string; icon: any; iconColorClass?: string; headerClass?: string; items: any[];
  emptyMessage: string; renderItem: (item: any) => React.ReactNode; cardHeight?: number;
}) {
  const [activeIdx, setActiveIdx] = useState(0);
  const [visible, setVisible] = useState(true);
  const [paused, setPaused] = useState(false);
  const count = items.length;

  // When items list changes, reset index
  useEffect(() => { setActiveIdx(0); setVisible(true); }, [count]);

  // Start fade-out every 6s
  useEffect(() => {
    if (count <= 1 || paused) return;
    const t = setInterval(() => setVisible(false), 6000);
    return () => clearInterval(t);
  }, [count, paused]);

  // When faded out, advance index then fade back in
  useEffect(() => {
    if (visible) return;
    const t = setTimeout(() => {
      setActiveIdx(prev => (prev + 1) % Math.max(1, count));
      setVisible(true);
    }, 350);
    return () => clearTimeout(t);
  }, [visible, count]);

  const safeIdx = count > 0 ? activeIdx % count : 0;

  return (
    <div
      className="premium-card wave-card p-6 flex flex-col overflow-hidden"
      style={count > 0 ? { height: `${cardHeight}px` } : undefined}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <div className="flex items-center justify-between mb-3 shrink-0">
        <div>
          <h3
            style={{ fontFamily: 'var(--portal-font-family, Inter, sans-serif)', fontSize: "calc(14px * var(--portal-heading-multiplier, 1))", lineHeight: "20px", fontWeight: 600, color: "rgb(15, 24, 36)" }}
            className="dark:text-white flex items-center gap-2 box-title"
          >
            <Icon className={`w-4 h-4 ${iconColorClass || (headerClass ? headerClass.replace('text-', 'text-') : 'text-slate-500 dark:text-slate-400')}`} />
            {title}
          </h3>
          {subtitle && (
            <p style={{ fontSize: "var(--portal-desc-size, 13px)", lineHeight: "20px", color: "rgb(94, 105, 120)" }} className="dark:text-slate-400 font-normal box-subtitle card-desc">
              {subtitle}
            </p>
          )}
        </div>
      </div>
      <div className="flex-1 min-h-0 flex flex-col justify-between">
        {count === 0 ? (
          <p style={{ fontSize: "var(--portal-body-size, 12px)", lineHeight: "18px" }} className="text-slate-500 dark:text-slate-400 font-normal empty-state-text">{emptyMessage}</p>
        ) : (
          <>
            <div
              className="flex-1"
              style={{ opacity: visible ? 1 : 0, transition: 'opacity 0.35s ease' }}
            >
              {renderItem(items[safeIdx])}
            </div>
            {count > 1 && (
              <div className="flex items-center gap-1.5 justify-center pt-3 shrink-0">
                {items.map((_, i) => (
                  <div
                    key={i}
                    onClick={() => { setVisible(false); setTimeout(() => { setActiveIdx(i); setVisible(true); }, 350); }}
                    className="p-1.5 -m-1.5 cursor-pointer flex items-center justify-center"
                  >
                    <span
                      className="block h-2 rounded-full transition duration-300"
                      style={{ width: i === safeIdx ? '16px' : '8px', background: i === safeIdx ? 'rgba(255,255,255,0.7)' : 'rgba(255,255,255,0.25)' }}
                    />
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function UpcomingBirthdaysWidget({ items }: { items: any[] }) {
  // Only show birthdays within the next 14 days
  const filtered = (items || []).filter((b: any) =>
    typeof b.days_remaining === 'number' && b.days_remaining >= 0 && b.days_remaining <= 14
  );

  return (
    <RotatingCard
      title="Upcoming Birthdays"
      icon={Gift3D}
      headerClass="text-fuchsia-300"
      items={filtered}
      emptyMessage="No upcoming birthdays in the next 2 weeks."
      renderItem={(b) => (
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <PhotoAvatar
              src={b.profile_photo_path}
              name={b.name}
              className="w-10 h-10 rounded-full border border-fuchsia-400/30 shrink-0 bg-fuchsia-500/20 text-sm"
              textClass="text-fuchsia-700 dark:text-fuchsia-300"
            />
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white leading-tight">{b.name}</p>
              <p className="text-xs text-slate-600 dark:text-slate-300 font-medium">{b.designation || 'Employee'} • {b.department}</p>
            </div>
          </div>
          <div className="flex flex-col items-end gap-1 shrink-0">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">{format(new Date(b.date), "MMM d")}</span>
            {b.days_remaining === 0 ? (
              <span className="text-xs font-semibold bg-fuchsia-500/80 text-white px-2 py-0.5 rounded-lg">Today</span>
            ) : (
              <span className="text-xs font-semibold bg-fuchsia-500/30 text-fuchsia-300 px-2 py-0.5 rounded-lg">In {Math.floor(b.days_remaining)} d</span>
            )}
          </div>
        </div>
      )}
    />
  );
}

function CelebrationCard({ recognition, firstName }: { recognition: any; firstName: string }) {
  return (
    <div
      className="relative rounded-md overflow-hidden mb-6"
      style={{
        background: 'linear-gradient(135deg, #16213E 0%, #243B67 50%, #3B2F80 100%)',
        boxShadow: '0 20px 60px rgba(67,56,202,0.35), 0 8px 24px rgba(0,0,0,0.4)',
        border: '1px solid rgba(255,255,255,0.10)',
      }}
    >
      {/* Floating particle layer */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden" aria-hidden>
        {[...Array(18)].map((_, i) => (
          <div
            key={i}
            className="absolute rounded-full"
            style={{
              width: `${4 + (i % 5) * 3}px`,
              height: `${4 + (i % 5) * 3}px`,
              background: i % 3 === 0
                ? 'rgba(255,215,0,0.35)'
                : i % 3 === 1
                ? 'rgba(167,139,250,0.30)'
                : 'rgba(255,255,255,0.18)',
              left: `${(i * 47 + 11) % 100}%`,
              top: `${(i * 31 + 7) % 100}%`,
              animation: `float-particle ${3.5 + (i % 4) * 1.2}s ease-in-out ${(i * 0.4) % 3}s infinite alternate`,
            }}
          />
        ))}
      </div>

      {/* Soft radial glow behind center */}
      <div
        className="absolute inset-0 pointer-events-none"
        style={{ background: 'radial-gradient(ellipse 60% 70% at 50% 50%, rgba(99,102,241,0.22) 0%, transparent 70%)' }}
        aria-hidden
      />

      {/* Three-column layout: anim | content | anim */}
      <div className="relative z-10 flex items-center gap-0">

        {/* Left Lottie — hidden on mobile */}
        <div className="hidden sm:flex items-center justify-center w-36 md:w-44 shrink-0 self-stretch">
          <DotLottiePlayer
            src="https://lottie.host/de999a51-b191-434c-8cb0-8e1844885ad7/IK6zp320mX.lottie"
            autoplay
            loop
            style={{ width: '140px', height: '140px' }}
          />
        </div>

        {/* Center: content */}
        <div className="flex-1 flex flex-col items-center text-center py-8 px-4 md:px-8">

          {/* Mobile-only top animation */}
          <div className="flex sm:hidden justify-center mb-2">
            <DotLottiePlayer
              src="https://lottie.host/de999a51-b191-434c-8cb0-8e1844885ad7/IK6zp320mX.lottie"
              autoplay
              loop
              style={{ width: '100px', height: '100px' }}
            />
          </div>

          {/* Trophy icon — pulsing glow */}
          <div
            className="mb-4 text-5xl md:text-6xl"
            style={{ animation: 'trophy-pulse 2s ease-in-out infinite' }}
          >
            {recognition.icon || '🏆'}
          </div>

          {/* Recognition title — glowing */}
          <div
            className="mb-3 px-5 py-2 rounded-md"
            style={{
              background: 'rgba(255,255,255,0.06)',
              border: '1px solid rgba(255,215,0,0.25)',
              boxShadow: '0 0 24px rgba(255,215,0,0.18), inset 0 1px 0 rgba(255,255,255,0.08)',
              backdropFilter: 'blur(12px)',
            }}
          >
            <h2
              style={{
                fontSize: 'clamp(1.25rem, 4vw, 2rem)',
                fontWeight: 800,
                color: '#FFD700',
                textTransform: 'uppercase',
                letterSpacing: '0.08em',
                textShadow: '0 0 24px rgba(255,215,0,0.55), 0 2px 4px rgba(0,0,0,0.4)',
              }}
            >
              {recognition.title}
            </h2>
          </div>

          {/* Name */}
          <p
            style={{
              fontSize: 'clamp(1.1rem, 3vw, 1.5rem)',
              fontWeight: 700,
              color: '#FFFFFF',
              textShadow: '0 2px 8px rgba(0,0,0,0.4)',
            }}
            className="mb-3"
          >
            Congratulations, {firstName}!
          </p>

          {/* Description */}
          {recognition.description && (
            <p
              className="mb-5 italic max-w-lg text-sm md:text-base leading-relaxed px-4 py-3 rounded-md"
              style={{
                color: 'rgba(255,255,255,0.85)',
                background: 'rgba(255,255,255,0.06)',
                border: '1px solid rgba(255,255,255,0.10)',
                backdropFilter: 'blur(8px)',
              }}
            >
              "{recognition.description}"
            </p>
          )}

          {/* Validity badge */}
          <div
            className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full text-xs font-semibold"
            style={{
              background: 'rgba(255,255,255,0.08)',
              border: '1px solid rgba(255,255,255,0.15)',
              color: 'rgba(255,255,255,0.75)',
              backdropFilter: 'blur(8px)',
            }}
          >
            Valid: {format(new Date(recognition.start_date), "dd MMM yyyy")} — {format(new Date(recognition.end_date), "dd MMM yyyy")}
          </div>

          {/* Mobile-only bottom animation */}
          <div className="flex sm:hidden justify-center mt-2">
            <DotLottiePlayer
              src="https://lottie.host/64db1917-38b0-4233-8a8d-d109330691a5/O2ZACjATpn.lottie"
              autoplay
              loop
              style={{ width: '100px', height: '100px' }}
            />
          </div>
        </div>

        {/* Right Lottie — hidden on mobile */}
        <div className="hidden sm:flex items-center justify-center w-36 md:w-44 shrink-0 self-stretch">
          <DotLottiePlayer
            src="https://lottie.host/64db1917-38b0-4233-8a8d-d109330691a5/O2ZACjATpn.lottie"
            autoplay
            loop
            style={{ width: '140px', height: '140px' }}
          />
        </div>
      </div>
    </div>
  );
}

function MenuCard({ href, icon: Icon, title, subtitle, className = "" }: any) {
  return (
    <Link href={href} className={`block ${className}`}>
      <div className="h-full rounded-md p-5 sm:p-6 bg-white dark:bg-slate-800 border border-slate-200/90 dark:border-slate-700/60 hover:border-[var(--portal-primary-color)]/40 dark:hover:border-purple-400/40 transition-colors duration-200">
        <div className="w-10 h-10 rounded-md bg-slate-100 dark:bg-slate-700/60 text-[var(--portal-primary-color)] dark:text-purple-300 flex items-center justify-center mb-4">
          <Icon data-tile="" className="w-5 h-5" />
        </div>
        <h3 style={{ fontFamily: 'var(--portal-font-family, Inter, sans-serif)', fontSize: "calc(14px * var(--portal-heading-multiplier, 1))", lineHeight: "20px", fontWeight: 600, color: "rgb(15, 24, 36)" }} className="dark:text-white box-title">{title}</h3>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>
      </div>
    </Link>
  );
}
