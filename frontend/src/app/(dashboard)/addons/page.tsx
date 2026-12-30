"use client";

import { useEffect, useState, useCallback } from "react";
import Link from "next/link";
import {
  ShieldCheck, Users, Check, CheckCircle2, AlertCircle, RefreshCw, Loader2,
  Settings2, ToggleLeft, ToggleRight,
} from "lucide-react";
import { Bug3D, CalendarCheck3D, HardDrive3D, LifeBuoy3D, ListOrdered3D, Mail3D, Palette3D, PartyPopper3D, Puzzle3D, ShieldCheck3D } from "@/components/ui/icons3d";
import { useAuthStore } from "@/store/auth";
import pmApi from "@/services/pm";
import { PmAddon, PmTeamSummary } from "@/types/pm";

export default function PmAddonsPage() {
  const { user } = useAuthStore();
  const userRoleStr = (user?.role || "").toLowerCase();
  const isSuperAdmin = userRoleStr === "super admin";

  const [addons, setAddons] = useState<PmAddon[]>([]);
  const [teams, setTeams] = useState<PmTeamSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savingAddonId, setSavingAddonId] = useState<number | null>(null);
  const [selectedTeamsMap, setSelectedTeamsMap] = useState<Record<number, number[]>>({});
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const fetchAddonsData = useCallback(async (isManual = false) => {
    if (isManual) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError(null);

    try {
      const res = await pmApi.getAddons();
      const rawAddons = res.addons || [];
      const finalAddons = rawAddons.filter((a: any) => a.key !== "emergency_contacts");

      // Ensure customization addon is always accessible
      if (!finalAddons.some((a: any) => a.key === "customization")) {
        finalAddons.unshift({
          id: -999,
          key: "customization",
          name: "Customization",
          description: "Customize portal font family, header background and text colors, typography scales, and dynamic page titles.",
          icon: "Palette",
          is_active: true,
          teams: [],
        } as any);
      }

      // Always listed, like Customization: not stored per team
      if (!finalAddons.some((a: any) => a.key === "menu_layout")) {
        finalAddons.push({
          id: -998,
          key: "menu_layout",
          name: "Side Menu Arrangement",
          description: "Set the order of the side menu and hide entries for Team Lead and Employee roles.",
          icon: "Menu",
          is_active: true,
          teams: [],
        } as any);
      }

      // Always listed, like Customization: stored in customization settings
      if (!finalAddons.some((a: any) => a.key === "season_celebration")) {
        finalAddons.push({
          id: -997,
          key: "season_celebration",
          name: "Season Celebration",
          description: "Turn on festive themes for the whole portal, such as Christmas. Pick one or switch it off.",
          icon: "PartyPopper",
          is_active: true,
          teams: [],
        } as any);
      }

      setAddons(finalAddons);
      setTeams(res.teams || []);

      // Initialize team assignment state
      const map: Record<number, number[]> = {};
      finalAddons.forEach((a: any) => {
        map[a.id] = (a.teams || []).map((t: any) => t.id);
      });
      setSelectedTeamsMap(map);
    } catch (err: any) {
      setError(err?.response?.data?.message || err?.message || "Failed to load add-on features.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchAddonsData();
  }, [fetchAddonsData]);

  const handleToggleTeam = (addonId: number, teamId: number) => {
    setSelectedTeamsMap((prev) => {
      const current = prev[addonId] || [];
      const updated = current.includes(teamId)
        ? current.filter((id) => id !== teamId)
        : [...current, teamId];
      return { ...prev, [addonId]: updated };
    });
  };

  const handleSaveTeams = async (addonId: number) => {
    setSavingAddonId(addonId);
    setError(null);
    setSuccessMessage(null);

    try {
      const teamIds = selectedTeamsMap[addonId] || [];
      const res = await pmApi.assignAddonTeams(addonId, teamIds);
      setSuccessMessage(res.message || "Teams assigned successfully.");
      // Refresh addon in list
      setAddons((prev) =>
        prev.map((a) => (a.id === addonId ? { ...a, teams: res.addon.teams } : a))
      );
    } catch (err: any) {
      setError(err?.response?.data?.message || err?.message || "Failed to assign teams to add-on.");
    } finally {
      setSavingAddonId(null);
    }
  };

  const handleToggleActive = async (addon: PmAddon) => {
    setSavingAddonId(addon.id);
    setError(null);
    setSuccessMessage(null);

    try {
      const res = await pmApi.toggleAddonStatus(addon.id);
      setSuccessMessage(res.message);
      setAddons((prev) =>
        prev.map((a) => (a.id === addon.id ? { ...a, is_active: res.addon.is_active } : a))
      );
    } catch (err: any) {
      setError(err?.response?.data?.message || err?.message || "Failed to toggle add-on status.");
    } finally {
      setSavingAddonId(null);
    }
  };

  if (!isSuperAdmin) {
    return (
      <div className="">
        <div className="p-8 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-amber-800 dark:text-amber-300 text-center space-y-3">
          <ShieldCheck3D className="w-12 h-12 mx-auto text-amber-600 dark:text-amber-400" />
          <h2 className="text-lg font-semibold">Super Admin Access Only</h2>
          <p className="text-xs">Only Super Administrators can configure and assign project management add-ons.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* ── Page Header ── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200/80 dark:border-slate-800/80 pb-5">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
            <span className="text-slate-900 dark:text-white">Add-ons Directory</span>
          </div>
          <h1 className="text-lg sm:text-xl font-semibold tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
            <Puzzle3D className="w-5 h-5 text-[var(--portal-primary-color)]" />
            <span>Portal Add-ons</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Manage optional features and assign module capabilities to specific delivery teams
          </p>
        </div>

        <button
          type="button"
          onClick={() => fetchAddonsData(true)}
          disabled={refreshing || loading}
          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-semibold border border-slate-200 dark:border-slate-700 transition-colors disabled:opacity-50 self-start sm:self-auto cursor-pointer"
        >
          <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin text-[var(--portal-primary-color)]" : ""}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* ── Notification Banners ── */}
      {successMessage && (
        <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-300 flex items-center justify-between text-xs font-semibold">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
            <span>{successMessage}</span>
          </div>
          <button onClick={() => setSuccessMessage(null)} className="underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {error && (
        <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-rose-700 dark:text-rose-300 flex items-start gap-2.5 text-xs">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="flex-1">{error}</div>
        </div>
      )}

      {/* ── Add-on Cards Grid ── */}
      {loading ? (
        <div className="py-20 text-center text-slate-500 space-y-3 animate-pulse">
          <Puzzle3D className="w-10 h-10 mx-auto text-slate-400 opacity-60" />
          <p className="text-sm font-medium">Loading Add-on modules…</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {addons.map((addon) => {
            const assignedTeamIds = selectedTeamsMap[addon.id] || [];
            const isSaving = savingAddonId === addon.id;

            return (
              <div
                key={addon.id}
                className={`rounded-2xl bg-white dark:bg-slate-900 border transition shadow-sm p-6 space-y-5 ${
                  addon.is_active
                    ? "border-slate-200 dark:border-slate-800 ring-1 ring-black/5 dark:ring-white/5"
                    : "border-slate-200 dark:border-slate-800 opacity-80"
                }`}
              >
                {/* Header */}
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-start gap-3">
                    <div className="p-3 rounded-2xl bg-purple-50 dark:bg-purple-950/80 text-[var(--portal-primary-color)] dark:text-purple-300 shrink-0">
                      {addon.key === "bug_tracker" ? (
                        <Bug3D data-bare="" className="w-6 h-6" />
                      ) : addon.key === "bugzilla" ? (
                        <Bug3D data-bare="" className="w-6 h-6 text-rose-600 dark:text-rose-400" />
                      ) : addon.key === "leave_policy" ? (
                        <CalendarCheck3D data-bare="" className="w-6 h-6" />
                      ) : addon.key === "permissions" ? (
                        <ShieldCheck3D data-bare="" className="w-6 h-6" />
                      ) : addon.key === "email_management" ? (
                        <Mail3D data-bare="" className="w-6 h-6" />
                      ) : addon.key === "emergency_contacts" ? (
                        <LifeBuoy3D data-bare="" className="w-6 h-6" />
                      ) : addon.key === "customization" ? (
                        <Palette3D data-bare="" className="w-6 h-6" />
                      ) : addon.key === "menu_layout" ? (
                        <ListOrdered3D data-bare="" className="w-6 h-6" />
                      ) : addon.key === "season_celebration" ? (
                        <PartyPopper3D data-bare="" className="w-6 h-6" />
                      ) : (
                        <Puzzle3D data-bare="" className="w-6 h-6" />
                      )}
                    </div>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h2 className="text-[14px] font-semibold text-slate-900 dark:text-white box-title">{addon.name}</h2>
                        <span
                          className={`text-xs font-semibold px-2 py-0.5 rounded-full border ${
                            addon.is_active
                              ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800"
                              : "bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700"
                          }`}
                        >
                          {addon.is_active ? "Active" : "Disabled"}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                        {addon.description}
                      </p>
                    </div>
                  </div>

                  {/* Toggle Active Button */}
                  <button
                    type="button"
                    onClick={() => handleToggleActive(addon)}
                    disabled={isSaving}
                    className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer shrink-0"
                    title={addon.is_active ? "Disable Add-on" : "Enable Add-on"}
                  >
                    {addon.is_active ? (
                      <ToggleRight className="w-8 h-8 text-[var(--portal-primary-color)] dark:text-purple-400" />
                    ) : (
                      <ToggleLeft className="w-8 h-8 text-slate-300 dark:text-slate-600" />
                    )}
                  </button>
                </div>

                {/* Sub-Panel Content based on Addon Type */}
                {addon.key === "customization" ? (
                  <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 text-xs text-slate-800 dark:text-slate-200 space-y-1.5">
                      <div className="font-semibold flex items-center gap-1.5">
                        <span>Portal Branding, Typography & Theme Customization</span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                        Customize global font family, header background and text colors, heading and body font scales, and browser tab page title formatting.
                      </p>
                    </div>

                    <div className="flex items-center justify-end pt-2">
                      <Link
                        href="/addons/customization"
                        style={{
                          backgroundColor: "var(--portal-primary-color, #0F766E)",
                          color: "rgb(255, 255, 255)",
                          fontFamily: 'Inter, sans-serif',
                          fontSize: "13px",
                          lineHeight: "20px",
                          fontWeight: 600,
                        }}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--portal-primary-color,#0F766E)] hover:bg-[var(--portal-hover-color,#138A80)] !text-white text-[13px] leading-[20px] font-semibold shadow-sm transition-colors cursor-pointer"
                      >
                        <Settings2 className="w-4 h-4 !text-white" />
                        <span className="!text-white">Configure Customization</span>
                      </Link>
                    </div>
                  </div>
                ) : addon.key === "leave_policy" ? (
                  <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 text-xs text-slate-800 dark:text-slate-200 space-y-1.5">
                      <div className="font-semibold flex items-center gap-1.5">
                        <span>System Policy Engine & Employee Accrual Rules</span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                        Configure monthly cycle cutoffs (26th), probation periods, automatic CL/SL accrual rates, and individual employee balances.
                      </p>
                    </div>

                    <div className="flex items-center justify-end pt-2">
                      <Link
                        href="/addons/leave-policy"
                        style={{
                          backgroundColor: "var(--portal-primary-color, #00806E)",
                          color: "rgb(255, 255, 255)",
                          fontFamily: 'Inter, sans-serif',
                          fontSize: "13px",
                          lineHeight: "20px",
                          fontWeight: 600,
                        }}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--portal-primary-color)] hover:opacity-90 !text-white text-[13px] leading-[20px] font-semibold shadow-sm transition-colors cursor-pointer"
                      >
                        <Settings2 className="w-4 h-4 !text-white" />
                        <span className="!text-white">Configure Policy Management</span>
                      </Link>
                    </div>
                  </div>
                ) : addon.key === "email_management" ? (
                  <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 text-xs text-slate-800 dark:text-slate-200 space-y-1.5">
                      <div className="font-semibold flex items-center gap-1.5">
                        <span>SMTP Server & Notification Recipient Matrix</span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                        Configure sender Google App Passwords, SMTP server settings, custom TO/CC routing for leaves, WFH, awards, and employee-specific overrides.
                      </p>
                    </div>

                    <div className="flex items-center justify-end pt-2">
                      <Link
                        href="/addons/email-management"
                        style={{
                          backgroundColor: "var(--portal-primary-color, #00806E)",
                          color: "rgb(255, 255, 255)",
                          fontFamily: 'Inter, sans-serif',
                          fontSize: "13px",
                          lineHeight: "20px",
                          fontWeight: 600,
                        }}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--portal-primary-color)] hover:opacity-90 !text-white text-[13px] leading-[20px] font-semibold shadow-sm transition-colors cursor-pointer"
                      >
                        <Settings2 className="w-4 h-4 !text-white" />
                        <span className="!text-white">Configure Email Management</span>
                      </Link>
                    </div>
                  </div>
                ) : addon.key === "season_celebration" ? (
                  <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                      Choose a celebration, or none. It applies to every page for all users.
                    </p>
                    <div className="flex items-center justify-end pt-2">
                      <Link
                        href="/addons/season-celebration"
                        style={{ backgroundColor: "var(--portal-primary-color, #00806E)", color: "rgb(255, 255, 255)", fontSize: "13px", lineHeight: "20px", fontWeight: 600 }}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl hover:opacity-90 !text-white shadow-sm transition-colors cursor-pointer"
                      >
                        <Settings2 className="w-4 h-4 !text-white" />
                        <span className="!text-white">Choose Celebration</span>
                      </Link>
                    </div>
                  </div>
                ) : addon.key === "menu_layout" ? (
                  <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                      Reorder the side menu and switch entries off for Team Leads and Employees. Display only; page access is unchanged.
                    </p>
                    <div className="flex items-center justify-end pt-2">
                      <Link
                        href="/addons/menu-layout"
                        style={{ backgroundColor: "var(--portal-primary-color, #00806E)", color: "rgb(255, 255, 255)", fontSize: "13px", lineHeight: "20px", fontWeight: 600 }}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl hover:opacity-90 !text-white shadow-sm transition-colors cursor-pointer"
                      >
                        <Settings2 className="w-4 h-4 !text-white" />
                        <span className="!text-white">Arrange Menu</span>
                      </Link>
                    </div>
                  </div>
                ) : addon.key === "permissions" ? (
                  <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 text-xs text-slate-800 dark:text-slate-200 space-y-1.5">
                      <div className="font-semibold flex items-center gap-1.5">
                        <span>Team & Role Permissions Matrix</span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                        Configure fine-grained cross-team visibility, task data tables switcher, cross-team assignment, and team-lead-only scoping.
                      </p>
                    </div>

                    <div className="flex items-center justify-end pt-2">
                      <Link
                        href="/addons/permissions"
                        style={{
                          backgroundColor: "var(--portal-primary-color, #00806E)",
                          color: "rgb(255, 255, 255)",
                          fontFamily: 'Inter, sans-serif',
                          fontSize: "13px",
                          lineHeight: "20px",
                          fontWeight: 600,
                        }}
                        className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--portal-primary-color)] hover:opacity-90 !text-white text-[13px] leading-[20px] font-semibold shadow-sm transition-colors cursor-pointer"
                      >
                        <Settings2 className="w-4 h-4 !text-white" />
                        <span className="!text-white">Configure Permissions</span>
                      </Link>
                    </div>
                  </div>
                ) : (
                  <>
                    {/* Team Assignment Selector */}
                    <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
                          <Users className="w-4 h-4 text-[#0F766E] dark:text-teal-400" />
                          <span>Assign To Team(s)</span>
                        </div>
                        <span className="text-xs text-slate-400">
                          {assignedTeamIds.length} team{assignedTeamIds.length === 1 ? "" : "s"} selected
                        </span>
                      </div>

                      <p className="text-[13px] text-slate-500 dark:text-slate-400">
                        Only members and leads of the selected teams will see this module and its menu items.
                      </p>

                      <div className="flex flex-wrap gap-2 pt-1 max-h-48 overflow-y-auto">
                        {teams.map((team) => {
                          const isAssigned = assignedTeamIds.includes(team.id);

                          return (
                            <button
                              key={team.id}
                              type="button"
                              onClick={() => handleToggleTeam(addon.id, team.id)}
                              style={{
                                backgroundColor: isAssigned ? "var(--portal-primary-color, #0F766E)" : undefined,
                                color: isAssigned ? "rgb(255, 255, 255)" : undefined,
                                fontFamily: 'Inter, sans-serif',
                                fontSize: "12px",
                                fontWeight: 400,
                              }}
                              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-normal border transition cursor-pointer ${
                                isAssigned
                                  ? "bg-[var(--portal-primary-color,#0F766E)] !text-white border-[var(--portal-primary-color,#0F766E)] shadow-2xs"
                                  : "bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-teal-300 dark:hover:border-teal-700"
                              }`}
                            >
                              <span className={isAssigned ? "!text-white" : ""}>{team.name}</span>
                              {isAssigned && <Check className="w-3.5 h-3.5 !text-white" />}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Save Changes Footer */}
                    <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
                      {addon.key === "bugzilla" ? (
                        <div className="flex items-center gap-2">
                          <Link
                            href="/project-management/bugsmart"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
                          >
                            <Settings2 className="w-3.5 h-3.5" />
                            Open BugSmart
                          </Link>
                          <Link
                            href="/project-management/bugsmart/permissions"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
                          >
                            <ShieldCheck className="w-3.5 h-3.5" />
                            Permissions
                          </Link>
                        </div>
                      ) : <div />}
                      <button
                        type="button"
                        onClick={() => handleSaveTeams(addon.id)}
                        disabled={isSaving}
                        style={{ backgroundColor: "var(--portal-primary-color, #0F766E)", color: "rgb(255, 255, 255)", fontFamily: 'Inter, sans-serif', fontSize: "13px", lineHeight: "20px", fontWeight: 400 }}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[var(--portal-primary-color,#0F766E)] hover:bg-[var(--portal-hover-color,#138A80)] !text-white text-[13px] leading-[20px] font-normal shadow-sm transition-colors disabled:opacity-50 cursor-pointer"
                      >
                        {isSaving ? (
                          <>
                            <Loader2 className="w-3.5 h-3.5 animate-spin !text-white" />
                            <span className="!text-white">Saving Teams…</span>
                          </>
                        ) : (
                          <>
                            <Check className="w-3.5 h-3.5 !text-white" />
                            <span className="!text-white">Save Assigned Teams</span>
                          </>
                        )}
                      </button>
                    </div>
                  </>
                )}
              </div>
            );
          })}

          {isSuperAdmin && (
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm p-6 space-y-3">
              <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Content Cleanup</h2>
              <p className="text-xs text-slate-600 dark:text-slate-400">Find and delete anything users created: one item, many items, or everything from a user or department.</p>
              <div className="flex justify-end">
                <Link href="/addons/content-cleanup" className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--portal-primary-color)] hover:opacity-90 text-white text-[13px] font-semibold">
                  <Settings2 className="w-4 h-4 text-white" /><span>Open Content Cleanup</span>
                </Link>
              </div>
            </div>
          )}

          {/* ── Storage & Data Retention Policy Add-on Card ── */}
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 transition shadow-sm p-6 space-y-5">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="p-3 rounded-2xl bg-purple-50 dark:bg-purple-950/80 text-[var(--portal-primary-color)] dark:text-purple-300 shrink-0">
                  <HardDrive3D data-bare="" className="w-6 h-6" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Storage & Data Retention</h2>
                    <span className="text-xs font-semibold px-2 py-0.5 rounded-full border bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800">
                      Active
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    Manage storage limits and auto-cleanup retention periods for direct chat history and community posts.
                  </p>
                </div>
              </div>
            </div>

            <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 text-xs text-slate-800 dark:text-slate-200 space-y-1.5">
                <p className="font-semibold">Automatic Monthly Cleanup</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Prune expired chat history and community posts while ensuring employee, attendance, and project data remains completely safe.
                </p>
              </div>

              <div className="flex justify-end pt-1">
                <Link
                  href="/addons/storage"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[var(--portal-primary-color)] hover:opacity-90 text-white text-[13px] leading-[20px] font-semibold shadow-sm transition-colors cursor-pointer"
                >
                  <Settings2 className="w-4 h-4 text-white" />
                  <span>Configure Storage & Retention</span>
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
