"use client";

import { PageLoader } from "@/components/ui/PageLoader";
import { useState, useEffect, useMemo } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { Loader2, Search, Filter } from "lucide-react";
import { Building23D, Home3D, Palmtree3D, Users3D } from "@/components/ui/icons3d";
import api from "@/services/api";
import { useAuthStore } from "@/store/auth";
import { Input } from "@/components/ui/input";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { RoyalAvatar, RoyalName } from "@/components/ui/RoyalAvatar";

const HallFloor = dynamic(() => import("@/components/hall/HallFloor"), {
  ssr: false,
  loading: () => <div className="h-[520px] rounded-xl bg-slate-100 dark:bg-slate-900 animate-pulse" />,
});

export default function HallPage() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  
  const [data, setData] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [teamFilter, setTeamFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [view, setView] = useState<"hall" | "list">("hall");
  const [loadError, setLoadError] = useState(false);
  const [updatedAt, setUpdatedAt] = useState(new Date());

  // Small screens start on the list; the floor plan needs room.
  useEffect(() => {
    if (window.innerWidth < 768) setView("list");
  }, []);

  useEffect(() => {
    if (!user) return;
    fetchHallData();
  }, [user]);

  const fetchHallData = async () => {
    try {
      const res = await api.get("/hall");
      setData(res.data);
      setUpdatedAt(new Date());
    } catch (e: any) {
      console.error(e);
      setLoadError(true);
      if (e.response?.status === 403) {
        router.push("/dashboard");
      }
    } finally {
      setIsLoading(false);
    }
  };

  const getStatusColor = (status: string) => {
    if (status === "Working") return "bg-green-100 text-green-700 border-green-200 dark:bg-green-500/20 dark:text-green-400 dark:border-green-500/30";
    if (status.includes("Leave")) return "bg-red-100 text-red-700 border-red-200 dark:bg-red-500/20 dark:text-red-400 dark:border-red-500/30";
    if (status.includes("WFH")) return "bg-blue-100 text-blue-700 border-blue-200 dark:bg-blue-500/20 dark:text-blue-400 dark:border-blue-500/30";
    if (status === "Holiday") return "bg-purple-100 text-purple-700 border-purple-200 dark:bg-purple-500/20 dark:text-purple-400 dark:border-purple-500/30";
    return "bg-gray-100 text-gray-700 border-gray-200 dark:bg-slate-500/20 dark:text-slate-400 dark:border-slate-500/30";
  };

  const visibleIds = useMemo(() => {
    const ids = new Set<number>();
    const q = search.toLowerCase();
    for (const emp of data?.employees ?? []) {
      const okSearch = emp.first_name.toLowerCase().includes(q) || emp.last_name.toLowerCase().includes(q) || emp.employee_code.toLowerCase().includes(q);
      const okTeam = teamFilter === "all" || emp.team === teamFilter;
      const okStatus = statusFilter === "all" || (statusFilter === "Leave" && emp.status.includes("Leave")) || (statusFilter === "WFH" && emp.status.includes("WFH")) || emp.status === statusFilter;
      if (okSearch && okTeam && okStatus) ids.add(emp.id);
    }
    return ids;
  }, [data, search, teamFilter, statusFilter]);

  if (loadError && !data) {
    return <div className="py-20 text-center text-sm text-muted-foreground">Could not load the hall. Please refresh.</div>;
  }

  if (isLoading || !data) {
    return (
      <div className="flex justify-center py-20">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  // Generate unique teams for filter
  const teams = Array.from(new Set(data.employees.map((e: any) => e.team)));

  // Filter employees
  const filteredEmployees = data.employees.filter((emp: any) => {
    const matchesSearch = 
      emp.first_name.toLowerCase().includes(search.toLowerCase()) ||
      emp.last_name.toLowerCase().includes(search.toLowerCase()) ||
      emp.employee_code.toLowerCase().includes(search.toLowerCase());
    
    const matchesTeam = teamFilter === "all" || emp.team === teamFilter;
    const matchesStatus = statusFilter === "all" || 
      (statusFilter === "Leave" && emp.status.includes("Leave")) ||
      (statusFilter === "WFH" && emp.status.includes("WFH")) ||
      emp.status === statusFilter;

    return matchesSearch && matchesTeam && matchesStatus;
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight text-slate-900 dark:text-white">View The Hall</h1>
          <p className="text-slate-600 dark:text-slate-300">Today's organization-wide employee availability.</p>
        {data.is_holiday && (
          <div className="mt-2 inline-flex items-center gap-2 px-3 py-1 bg-purple-100 text-purple-700 dark:bg-purple-500/20 dark:text-purple-300 rounded-full text-sm font-medium">
            Today is a company holiday: {data.holiday_name}
          </div>
        )}
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-6 gap-4">
        <div className="bg-white dark:bg-slate-800 p-5 rounded-md border border-slate-200 dark:border-slate-700/60 shadow-sm flex flex-col justify-between">
          <div className="flex justify-between items-start">
            <span className="text-sm font-medium text-slate-500 dark:text-slate-400">Total Employees</span>
            <Users3D className="h-5 w-5 text-slate-500 dark:text-slate-400" />
          </div>
          <span className="text-3xl font-semibold mt-2 text-slate-900 dark:text-white">{data.summary.total}</span>
        </div>
        
        <div className="bg-white dark:bg-slate-800 p-5 rounded-md border border-slate-200 dark:border-slate-700/60 border-b-4 border-b-green-500 dark:border-b-green-500 shadow-sm flex flex-col justify-between">
          <div className="flex justify-between items-start">
            <span className="text-sm font-medium text-slate-500 dark:text-slate-400">Working</span>
            <Building23D className="h-5 w-5 text-green-500" />
          </div>
          <span className="text-3xl font-semibold mt-2 text-green-600 dark:text-green-400">{data.summary.working}</span>
        </div>

        <div className="bg-white dark:bg-slate-800 p-5 rounded-md border border-slate-200 dark:border-slate-700/60 border-b-4 border-b-red-500 dark:border-b-red-500 shadow-sm flex flex-col justify-between">
          <div className="flex justify-between items-start">
            <span className="text-sm font-medium text-slate-500 dark:text-slate-400">On Leave</span>
            <Palmtree3D className="h-5 w-5 text-red-500" />
          </div>
          <span className="text-3xl font-semibold mt-2 text-red-600 dark:text-red-400">{data.summary.on_leave}</span>
        </div>

        <div className="bg-white dark:bg-slate-800 p-5 rounded-md border border-slate-200 dark:border-slate-700/60 border-b-4 border-b-rose-400 dark:border-b-rose-400 shadow-sm flex flex-col justify-between">
          <div className="flex justify-between items-start">
            <span className="text-sm font-medium text-slate-500 dark:text-slate-400">Not Checked In</span>
            <Users3D className="h-5 w-5 text-rose-400" />
          </div>
          <span className="text-3xl font-semibold mt-2 text-rose-500 dark:text-rose-400">{data.summary.not_checked_in ?? 0}</span>
        </div>

        <div className="bg-white dark:bg-slate-800 p-5 rounded-md border border-slate-200 dark:border-slate-700/60 border-b-4 border-b-blue-500 dark:border-b-blue-500 shadow-sm flex flex-col justify-between">
          <div className="flex justify-between items-start">
            <span className="text-sm font-medium text-slate-500 dark:text-slate-400">WFH</span>
            <Home3D className="h-5 w-5 text-blue-500" />
          </div>
          <span className="text-3xl font-semibold mt-2 text-blue-600 dark:text-blue-400">{data.summary.wfh}</span>
        </div>

        <div className="bg-white dark:bg-slate-800 p-5 rounded-md border border-slate-200 dark:border-slate-700/60 border-b-4 border-b-orange-400 dark:border-b-orange-400 shadow-sm flex flex-col justify-between">
          <div className="flex justify-between items-start">
            <span className="text-sm font-medium text-slate-500 dark:text-slate-400">Half Day</span>
            <div className="flex -space-x-1">
              <span className="h-5 w-5 border-2 border-white dark:border-[#182433] rounded-full bg-orange-400" />
            </div>
          </div>
          <span className="text-3xl font-semibold mt-2 text-orange-500 dark:text-orange-400">{data.summary.half_day}</span>
        </div>
      </div>

      {/* Filters & Search */}
      <div className="flex flex-col sm:flex-row gap-4 items-end">
        <div className="flex-1 w-full">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              aria-label="Search employee or code"
              placeholder="Search employee or code..."
              className="pl-9 bg-white dark:bg-slate-800 dark:text-white dark:border-slate-700/60"
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
          </div>
        </div>
        <div className="w-full sm:w-[200px]">
          <Select value={teamFilter} onValueChange={(v) => setTeamFilter(v as string)}>
            <SelectTrigger aria-label="Filter by team" className="bg-white dark:bg-slate-800 dark:text-white dark:border-slate-700/60">
              <Filter className="w-4 h-4 mr-2" />
              <SelectValue placeholder="Team" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Teams</SelectItem>
              {teams.map(t => <SelectItem key={t as string} value={t as string}>{t as string}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="w-full sm:w-[200px]">
          <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v as string)}>
            <SelectTrigger aria-label="Filter by status" className="bg-white dark:bg-slate-800 dark:text-white dark:border-slate-700/60">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Statuses</SelectItem>
              <SelectItem value="Working">Working</SelectItem>
              <SelectItem value="Leave">On Leave</SelectItem>
              <SelectItem value="Not Checked In">Not Checked In</SelectItem>
              <SelectItem value="WFH">WFH</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700/60 bg-white dark:bg-slate-800 p-0.5 text-sm" role="tablist" aria-label="Hall view">
        {([["hall", "Hall View"], ["list", "Employee List View"]] as const).map(([v, label]) => (
          <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => setView(v)}
            className={`px-3.5 py-1.5 rounded-md font-medium cursor-pointer ${view === v ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900" : "text-slate-600 dark:text-slate-300"}`}>
            {label}
          </button>
        ))}
      </div>

      {view === "hall" && (
        <HallFloor
          employees={data.employees}
          visibleIds={visibleIds}
          selectedTeam={teamFilter === "all" ? null : teamFilter}
          onSelectTeam={(t) => setTeamFilter(t ?? "all")}
          updatedAt={updatedAt}
          holidayName={data.is_holiday ? data.holiday_name : null}
        />
      )}

      {/* Employee Grid */}
      {view === "list" && (
      <div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700/60 rounded-md shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1000px] text-sm text-left">
            <thead className="bg-gray-50/50 dark:bg-slate-800/40 text-gray-500 dark:text-slate-400 font-medium border-b border-slate-200 dark:border-slate-700/60">
              <tr>
                <th className="px-3 py-3">Employee</th>
                <th className="px-3 py-3">ID</th>
                <th className="px-3 py-3">Designation</th>
                <th className="px-3 py-3">Team</th>
                <th className="px-3 py-3 text-right">Today's Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-700/60">
              {filteredEmployees.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-6 py-8 text-center text-muted-foreground">
                    No employees found matching the filters.
                  </td>
                </tr>
              ) : (
                filteredEmployees.map((emp: any) => (
                  <tr key={emp.id} className="hover:bg-gray-50/50 dark:hover:bg-slate-800/50 transition-colors">
                    <td className="px-3 py-3 font-medium text-gray-900 dark:text-white">
                      <div className="flex items-center gap-3">
                        <RoyalAvatar
                          src={emp.profile_photo_path}
                          name={`${emp.first_name} ${emp.last_name}`}
                          userId={emp.id}
                          employeeCode={emp.employee_code}
                          className="w-8 h-8 rounded-full"
                        />
                        <RoyalName
                          name={`${emp.first_name} ${emp.last_name}`}
                          userId={emp.id}
                          employeeCode={emp.employee_code}
                          className="text-gray-900 dark:text-white"
                        />
                      </div>
                    </td>
                    <td className="px-3 py-3 text-gray-500 dark:text-slate-400">
                      {emp.employee_code}
                    </td>
                    <td className="px-3 py-3 text-gray-600 dark:text-slate-400">
                      {emp.designation || "-"}
                    </td>
                    <td className="px-3 py-3">
                      <span className="inline-flex items-center px-2 py-1 rounded-md bg-gray-100 dark:bg-slate-800 text-gray-600 dark:text-slate-300 text-xs border border-transparent dark:border-slate-700/60">
                        {emp.team}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-right">
                      <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold border ${getStatusColor(emp.status)}`}>
                        {emp.status}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
      )}
    </div>
  );
}

