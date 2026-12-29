"use client";

import { PageLoader } from "@/components/ui/PageLoader";
import { Fragment, useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { Plus, Search, MoreHorizontal, FileEdit, Trash2, Ban, CheckCircle, UserMinus, UserX, ChevronLeft, ChevronRight, Loader2, LifeBuoy } from "lucide-react";
import api from "@/services/api";
import { useAuthStore } from "@/store/auth";
import { FavoriteButton } from "@/components/layout/FavoriteButton";
import { SyncHubstaffUsersModal } from "@/components/employees/SyncHubstaffUsersModal";
import { Link2 } from "lucide-react";
import { useRefreshKey } from "@/hooks/useRefreshKey";
import { format, parseISO } from "date-fns";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { RoyalAvatar, RoyalName } from "@/components/ui/RoyalAvatar";
import { PageHeader } from "@/components/ui/page-header";
import { StatusBadge } from "@/components/ui/status-badge";
import { SelectCompat } from "@/components/ui/SelectCompat";
import { EmptyState } from "@/components/ui/empty-state";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

const SORTS = [["newest", "Last added first"], ["oldest", "First added first"], ["name", "Name A to Z"], ["name_desc", "Name Z to A"], ["department", "Department wise"]] as const;
const day = (d?: string | null) => (d ? format(parseISO(d), "d MMM yyyy") : "Not set");

/** First or last person added to the portal. `emp` is undefined while loading. */
function AddedCard({ label, emp }: { label: string; emp?: any }) {
  const name = emp ? `${emp.first_name} ${emp.last_name}` : "";
  return (
    <section aria-label={label} aria-busy={!emp} className="wave-card rounded-md border border-slate-200 bg-white p-5 dark:border-slate-700/60 dark:bg-slate-800">
      <h2 className="text-sm font-medium text-slate-600 dark:text-slate-300">{label}</h2>
      {emp ? (
        <div className="mt-3 flex items-center gap-4">
          <RoyalAvatar src={emp.profile_photo_path} name={name} userId={emp.id} employeeCode={emp.employee_code} className="h-12 w-12 shrink-0 rounded-full" />
          <div className="min-w-0">
            <RoyalName name={name} userId={emp.id} employeeCode={emp.employee_code} className="text-lg font-semibold text-slate-900 dark:text-white" />
            <p className="truncate text-sm text-slate-600 dark:text-slate-300">{[emp.designation, emp.team?.name].filter(Boolean).join(", ") || emp.employee_code}</p>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">Added {day(emp.created_at)}{emp.joining_date && `, joined ${day(emp.joining_date)}`}</p>
          </div>
        </div>
      ) : (
        <div className="mt-3 flex animate-pulse items-center gap-4 motion-reduce:animate-none">
          <div className="h-12 w-12 shrink-0 rounded-full bg-slate-200 dark:bg-slate-700" />
          <div className="space-y-2 py-1.5">
            <div className="h-5 w-40 rounded bg-slate-200 dark:bg-slate-700" />
            <div className="h-4 w-28 rounded bg-slate-200 dark:bg-slate-700" />
            <div className="h-3 w-48 rounded bg-slate-200 dark:bg-slate-700" />
          </div>
        </div>
      )}
    </section>
  );
}

type Status = "" | "Active" | "Disabled" | "Resigned";
const STATUSES: [Status, string][] = [["Active", "Active"], ["Disabled", "Disabled"], ["Resigned", "Resigned"], ["", "All"]];

export default function EmployeesPage() {
  const router = useRouter();
  const refreshKey = useRefreshKey();
  const [employees, setEmployees] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<Status>("Active");
  const [teamId, setTeamId] = useState("");
  const [teams, setTeams] = useState<{ id: number; name: string }[]>([]);
  const [firstNo, setFirstNo] = useState(1); // serial number of the first row on this page
  const [sort, setSort] = useState<string>("newest");
  const [ends, setEnds] = useState<{ first?: any; last?: any } | null>({}); // null: could not be loaded
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [isSyncModalOpen, setIsSyncModalOpen] = useState(false);
  const user = useAuthStore((state) => state.user);
  const isSuperAdmin = user?.role === "Super Admin";
  const seesFormerStaff = isSuperAdmin || user?.role === "Admin";
  const shown = seesFormerStaff ? status : ""; // others have no status buttons, so they keep the whole list

  useEffect(() => {
    setCurrentPage(1);
    fetchEmployees(1);
  }, [search, status, sort, teamId, seesFormerStaff, refreshKey]);

  useEffect(() => {
    api.get("/teams").then((r) => setTeams([...(r.data?.data ?? r.data ?? [])].sort((a: any, b: any) => a.name.localeCompare(b.name)))).catch(() => {}); // the list still works without the department filter
  }, []);

  const fetchEnds = () => Promise.all(["oldest", "newest"].map((s) => api.get(`/employees?per_page=1&exclude_role=Super%20Admin&sort=${s}`)))
    .then(([first, last]) => setEnds({ first: first.data.data[0], last: last.data.data[0] }))
    .catch(() => setEnds(null));

  useEffect(() => {
    fetchEnds();
  }, [refreshKey]);

  useEffect(() => {
    fetchEmployees(currentPage);
  }, [currentPage]);

  const fetchEmployees = async (page: number = 1) => {
    setIsLoading(true);
    try {
      const response = await api.get(`/employees?search=${encodeURIComponent(search)}&page=${page}&sort=${sort}${shown ? `&status=${shown}` : ""}${teamId ? `&team_id=${teamId}` : ""}`);
      setEmployees(response.data.data);
      setTotalPages(response.data.meta?.last_page || 1);
      setFirstNo(response.data.meta?.from || 1);
      setCurrentPage(page);
    } catch (e) {
      console.error(e);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSetStatus = async (id: number, newStatus: "Active" | "Disabled" | "Resigned" | "Terminated", name: string) => {
    if (newStatus === "Resigned" || newStatus === "Terminated") {
      const ok = confirm(
        `Mark ${name} as ${newStatus}?

They are signed out and cannot log in. Their tasks move to "Old Employees' Tasks" under their name.`
      );
      if (!ok) return;
    }
    try {
      await api.post(`/employees/${id}/status`, { status: newStatus });
      fetchEmployees();
    } catch (e) {
      console.error(e);
    }
  };

  const handleDelete = async (id: number) => {
    if (confirm("Are you sure you want to delete this employee?")) {
      try {
        await api.delete(`/employees/${id}`);
        fetchEmployees();
        fetchEnds();
      } catch (e) {
        console.error(e);
      }
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <PageHeader
        title="Employees"
        description="Manage your organization's workforce."
        actions={
          <>
            <FavoriteButton label="Employees" />
            {isSuperAdmin && (
              <>
                <Button
                  onClick={() => setIsSyncModalOpen(true)}
                  variant="outline"
                  className="gap-2"
                  title="Map and sync Hubstaff users with HR Portal employee profiles"
                >
                  <Link2 className="h-4 w-4" /> Sync Users with Hubstaff
                </Button>
                <Button href="/employees/create" className="gap-2">
                  <Plus className="h-4 w-4" /> Add Employee
                </Button>
              </>
            )}
          </>
        }
      />

      {ends && (
        <div className="grid gap-4 sm:grid-cols-2">
          <AddedCard label="First added employee" emp={ends.first} />
          <AddedCard label="Last added employee" emp={ends.last} />
        </div>
      )}

      {/* Search Card */}
      <Card className="shadow-sm border-slate-200 dark:border-white/10 bg-white/50 dark:bg-slate-800/50 backdrop-blur-sm">
        <CardContent className="pt-6">
          <div className="flex flex-wrap items-center gap-3">
            {seesFormerStaff && (
              <div role="group" aria-label="Employee status" className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1 text-sm font-medium dark:border-slate-700 dark:bg-slate-900">
                {STATUSES.map(([value, label]) => (
                  <button
                    key={label}
                    type="button"
                    aria-pressed={status === value}
                    onClick={() => setStatus(value)}
                    className={`cursor-pointer rounded-lg px-4 py-1.5 transition-colors ${status === value ? "bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white" : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"}`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
            <div className="relative w-full sm:w-auto sm:max-w-sm sm:flex-1">
              <Search className="absolute left-3 top-3 h-4 w-4 text-slate-500 dark:text-slate-400" />
              <input
                type="search"
                placeholder="Search by name, email, or ID..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-10 pr-4 py-2 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-white/10 rounded-lg text-slate-900 dark:text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-amber-400 text-sm transition-colors"
              />
            </div>
            <SelectCompat aria-label="Sort employees" value={sort} onChange={(e) => { const v = e.target.value; if (v.startsWith("show:")) setStatus(v.slice(5) as Status); else setSort(v); }} className="h-10 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 dark:border-white/10 dark:bg-slate-900 dark:text-white sm:w-64">
              {SORTS.map(([value, label]) => <option key={value} value={value}>{shown ? `${shown}: ${label}` : label}</option>)}
              {/* picking one of these changes who is listed; the order stays */}
              {seesFormerStaff && STATUSES
                .filter(([value]) => value !== status)
                .map(([value, label]) => <option key={label} value={`show:${value}`}>{label} employees</option>)}
            </SelectCompat>
            <SelectCompat aria-label="Department" value={teamId} onChange={(e) => setTeamId(e.target.value)} className="h-10 w-full sm:w-56">
              <option value="">All departments</option>
              {teams.map((t) => <option key={t.id} value={String(t.id)}>{t.name}</option>)}
            </SelectCompat>
          </div>
        </CardContent>
      </Card>

      {/* Table Card */}
      <Card className="shadow-sm border-slate-200 dark:border-white/10 bg-white/50 dark:bg-slate-800/50 backdrop-blur-sm overflow-hidden">
        <CardContent className="p-0">
          {isLoading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="h-6 w-6 animate-spin text-amber-400" />
            </div>
          ) : employees.length === 0 ? (
            <EmptyState text={shown ? `No ${shown.toLowerCase()} employees found.` : "No employees found."} />
          ) : (
            <div className="overflow-x-auto">
              <table className="own-numbers w-full min-w-[1000px] text-sm">
                <thead className="border-b border-slate-200 dark:border-white/10">
                  <tr>
                    <th className="text-left py-3 px-4 font-medium text-slate-500 text-xs whitespace-nowrap">Sl. No</th>
                    <th className="text-left py-3 px-4 font-medium text-slate-500 text-xs">Employee</th>
                    <th className="text-left py-3 px-4 font-medium text-slate-500 text-xs">ID</th>
                    <th className="text-left py-3 px-4 font-medium text-slate-500 text-xs">Role</th>
                    <th className="text-left py-3 px-4 font-medium text-slate-500 text-xs">Team</th>
                    <th className="text-left py-3 px-4 font-medium text-slate-500 text-xs">Added on</th>
                    <th className="text-left py-3 px-4 font-medium text-slate-500 text-xs">Status</th>
                    {isSuperAdmin && (
                      <th className="text-right py-3 px-4 font-medium text-slate-500 text-xs">Actions</th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {employees.map((emp, i) => (
                    <Fragment key={emp.id}>
                    {sort === "department" && (i === 0 || (emp.team?.id ?? 0) !== (employees[i - 1].team?.id ?? 0)) && (
                      <tr className="border-b border-slate-200 bg-slate-50 dark:border-white/5 dark:bg-white/5">
                        <th scope="colgroup" colSpan={isSuperAdmin ? 8 : 7} className="px-4 py-2 text-left text-sm font-semibold text-slate-900 dark:text-white">{emp.team?.name ?? "No department"}</th>
                      </tr>
                    )}
                    <tr className="border-b border-slate-200 dark:border-white/5 hover:bg-slate-100 dark:hover:bg-white/5 transition-colors">
                      <td className="py-3 px-4 tabular-nums text-slate-600 dark:text-slate-300">{firstNo + i}</td>
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          <RoyalAvatar
                            src={emp.profile_photo_path}
                            name={`${emp.first_name} ${emp.last_name}`}
                            userId={emp.id}
                            employeeCode={emp.employee_code}
                            className="h-9 w-9 rounded-full"
                          />
                          <div className="flex flex-col">
                            <RoyalName
                              name={`${emp.first_name} ${emp.last_name}`}
                              userId={emp.id}
                              employeeCode={emp.employee_code}
                              className="font-medium text-slate-900 dark:text-white"
                            />
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-xs text-slate-500 dark:text-slate-400">{emp.email}</span>
                              {emp.is_emergency_contact && (
                                <span className="inline-flex items-center gap-1 text-xs text-slate-500" title="Assigned as Emergency Contact on Dashboard">
                                  <LifeBuoy className="w-2.5 h-2.5 shrink-0" />
                                  <span>Emergency Contact</span>
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-600 dark:text-slate-300">{emp.employee_code}</td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300">{emp.designation || 'N/A'}</td>
                      <td className="py-3 px-4 text-slate-600 dark:text-slate-300">{emp.team?.name ? emp.team.name : <span className="text-slate-400">Unassigned</span>}</td>
                      <td className="whitespace-nowrap py-3 px-4 text-slate-600 dark:text-slate-300">{day(emp.created_at)}</td>
                      <td className="py-3 px-4">
                        <StatusBadge tone={emp.status === 'Active' ? 'success' : 'danger'}>
                          {emp.status || 'Active'}
                        </StatusBadge>
                      </td>
                      {isSuperAdmin && (
                        <td className="py-3 px-4 text-right">
                          <DropdownMenu>
                            <DropdownMenuTrigger className="inline-flex items-center justify-center h-8 w-8 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-white/10 transition-colors">
                              <span className="sr-only">Open menu</span>
                              <MoreHorizontal className="h-4 w-4" />
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="bg-white dark:bg-slate-800 border-slate-200 dark:border-white/10">
                              <DropdownMenuGroup>
                                <DropdownMenuLabel className="text-slate-600 dark:text-slate-300">Actions</DropdownMenuLabel>
                                <DropdownMenuItem onClick={() => router.push(`/employees/${emp.id}`)} className="text-slate-600 dark:text-slate-300 cursor-pointer hover:text-slate-900 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-white/10">
                                  <FileEdit className="mr-2 h-4 w-4" /> Edit Profile
                                </DropdownMenuItem>
                                {emp.status === 'Active' ? (
                                  <>
                                    <DropdownMenuItem onClick={() => handleSetStatus(emp.id, 'Disabled', `${emp.first_name} ${emp.last_name}`)} className="text-slate-600 dark:text-slate-300 cursor-pointer hover:text-slate-900 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-white/10">
                                      <Ban className="mr-2 h-4 w-4" /> Disable Account
                                    </DropdownMenuItem>
                                    <DropdownMenuItem onClick={() => handleSetStatus(emp.id, 'Resigned', `${emp.first_name} ${emp.last_name}`)} className="text-slate-600 dark:text-slate-300 cursor-pointer hover:text-slate-900 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-white/10">
                                      <UserMinus className="mr-2 h-4 w-4" /> Mark as Resigned
                                    </DropdownMenuItem>
                                    <DropdownMenuItem onClick={() => handleSetStatus(emp.id, 'Terminated', `${emp.first_name} ${emp.last_name}`)} className="text-slate-600 dark:text-slate-300 cursor-pointer hover:text-slate-900 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-white/10">
                                      <UserX className="mr-2 h-4 w-4" /> Mark as Terminated
                                    </DropdownMenuItem>
                                  </>
                                ) : (
                                  <DropdownMenuItem onClick={() => handleSetStatus(emp.id, 'Active', `${emp.first_name} ${emp.last_name}`)} className="text-slate-600 dark:text-slate-300 cursor-pointer hover:text-slate-900 dark:hover:text-white hover:bg-slate-200 dark:hover:bg-white/10">
                                    <CheckCircle className="mr-2 h-4 w-4" /> {emp.status === 'Disabled' ? 'Enable Account' : 'Reactivate Employee'}
                                  </DropdownMenuItem>
                                )}
                              </DropdownMenuGroup>
                              <DropdownMenuSeparator className="bg-white/10" />
                              <DropdownMenuItem onClick={() => handleDelete(emp.id)} className="text-rose-400 cursor-pointer hover:text-rose-300 hover:bg-rose-500/10">
                                <Trash2 className="mr-2 h-4 w-4" /> Delete
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </td>
                      )}
                    </tr>
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Pagination */}
          {!isLoading && employees.length > 0 && totalPages > 1 && (
            <div className="flex items-center justify-between p-4 border-t border-slate-200 dark:border-white/10 bg-slate-100/50 dark:bg-slate-900/50">
              <div className="text-sm text-slate-600 dark:text-slate-300">
                Page <span className="font-semibold text-slate-900 dark:text-white">{currentPage}</span> of <span className="font-semibold text-slate-900 dark:text-white">{totalPages}</span>
              </div>
              <div className="flex items-center gap-2">
                <Button loading={isLoading}
                  variant="outline"
                  size="sm"
                  onClick={() => setCurrentPage(Math.max(1, currentPage - 1))}
                  disabled={currentPage === 1 || isLoading}
                  className="border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-white/10 hover:text-slate-900 dark:hover:text-white disabled:opacity-50"
                >
                  <ChevronLeft className="h-4 w-4 mr-1" />
                  Previous
                </Button>

                {/* Page Numbers */}
                <div className="flex items-center gap-1">
                  {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
                    const page = currentPage <= 3 ? i + 1 : currentPage - 2 + i;
                    return page <= totalPages ? (
                      <button
                        key={page}
                        onClick={() => setCurrentPage(page)}
                        disabled={isLoading}
                        className={`w-8 h-8 text-xs font-medium rounded transition-colors ${
                          currentPage === page
                            ? 'bg-amber-500 text-white'
                            : 'bg-white/10 text-slate-300 hover:bg-white/20 hover:text-white'
                        } disabled:opacity-50 disabled:cursor-not-allowed`}
                      >
                        {page}
                      </button>
                    ) : null;
                  })}
                </div>

                <Button loading={isLoading}
                  variant="outline"
                  size="sm"
                  onClick={() => setCurrentPage(Math.min(totalPages, currentPage + 1))}
                  disabled={currentPage === totalPages || isLoading}
                  className="border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-white/10 hover:text-slate-900 dark:hover:text-white disabled:opacity-50"
                >
                  Next
                  <ChevronRight className="h-4 w-4 ml-1" />
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
      <SyncHubstaffUsersModal
        isOpen={isSyncModalOpen}
        onClose={() => {
          setIsSyncModalOpen(false);
          fetchEmployees(currentPage);
        }}
      />
    </div>
  );
}
