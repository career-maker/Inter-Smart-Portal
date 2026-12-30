"use client";

import { useEffect, useState, useCallback, useMemo } from "react";
import { AnimatePresence } from "framer-motion";
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem } from "@/components/ui/dropdown-menu";
import Link from "next/link";
import {
  Layers,
  Search,
  Plus,
  ChevronRight,
  RefreshCw,
  AlertCircle,
  Users,
  AlertTriangle,
  FileText,
  Upload,
  Trash2,
  Columns3,
  ArrowUpDown,
} from "lucide-react";
import { Layers3D } from "@/components/ui/icons3d";
import { useAuthStore } from "@/store/auth";
import pmApi from "@/services/pm";
import {
  Project,
  ProjectTask,
  TaskStatus,
  TaskPriority,
  TASK_STATUSES,
  TASK_PRIORITIES,
  PaginatedResponse,
  TaskFilterParams,
} from "@/types/pm";
import { TaskBoard, TaskDrawer, ArrangeArrows, photoSrc } from "@/components/project-management/TaskBoard";
import { EmployeeRail, RailItem } from "@/components/project-management/EmployeeRail";
import { EditTaskModal } from "@/components/project-management/EditTaskModal";
import { PriorityLegend } from "@/components/project-management/priorityPalette";
import { getTaskOverdueInfo } from "@/utils/taskOverdue";
import { TaskTrackerTable } from "@/components/project-management/TaskTrackerTable";
import { TeamTabs, teamColor } from "@/components/project-management/TeamTabs";
import { CreateTaskModal } from "@/components/project-management/CreateTaskModal";
import { DailyReportModal } from "@/components/project-management/DailyReportModal";
import { ImportTasksModal } from "@/components/project-management/ImportTasksModal";
import { DeleteAllTasksModal } from "@/components/project-management/DeleteAllTasksModal";
import { SearchableProjectSelect } from "@/components/project-management/SearchableProjectSelect";
import { UiverseSelect } from "@/components/ui/UiverseSelect";
import teamPermissionsApi from "@/services/teamPermissions";

export default function AllTasksPage() {
  const { user } = useAuthStore();
  const userRoleStr = (user?.role || "").toLowerCase();
  const isSuperAdmin = userRoleStr === "super admin";
  const isTeamLead = userRoleStr === "team lead";
  const isEmployee = !isSuperAdmin && !isTeamLead && userRoleStr !== "admin" && userRoleStr !== "manager";

  const [userPermissions, setUserPermissions] = useState<Record<string, boolean>>({});

  useEffect(() => {
    teamPermissionsApi.getMyPermissions()
      .then((res) => {
        setUserPermissions(res.permissions || {});
      })
      .catch((err) => console.warn("Failed to fetch user permissions", err));
  }, []);

  const canViewCrossTeam = isSuperAdmin || userRoleStr === "admin" || Boolean(userPermissions.task_cross_team_view);
  const canEditTasks = !isEmployee || Boolean(userPermissions.task_cross_team_assign) || Boolean(userPermissions.task_cross_team_edit);

  const [loading, setLoading] = useState(true);
  const [showEveryone, setShowEveryone] = useState(false);
  const [isDeleteAllOpen, setIsDeleteAllOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [updatingTaskId, setUpdatingTaskId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [tasksData, setTasksData] = useState<PaginatedResponse<ProjectTask> | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [teamMembers, setTeamMembers] = useState<
    Array<{ id: number; first_name: string; last_name: string; name?: string; employee_code?: string; designation?: string; department?: string; team_id?: number | null }>
  >([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("Active");
  const [priorityFilter, setPriorityFilter] = useState<string>("All");
  const [projectFilter, setProjectFilter] = useState<string>("");
  const [selectedTeamId, setSelectedTeamId] = useState<number | "all">("all");
  // Team whose tasks "Delete All" removes: the filter's team, else the leader's own team
  const deleteTeamId: number | null =
    selectedTeamId !== "all" ? Number(selectedTeamId) : isTeamLead && user?.team_id ? Number(user.team_id) : null;
  const [currentPage, setCurrentPage] = useState(1);
  // Employee order is the user's own, kept in this browser. `arrange` shows the move arrows.
  const [arrange, setArrange] = useState(false);
  const [allCols, setAllCols] = useState(false);
  const [selEmp, setSelEmp] = useState<string | null>(null);
  const [openTaskId, setOpenTaskId] = useState<number | null>(null);
  const [editingOpen, setEditingOpen] = useState(false);
  const [empOrder, setEmpOrder] = useState<string[]>([]);
  useEffect(() => {
    try { setEmpOrder(JSON.parse(localStorage.getItem("pm_employee_order") || "[]")); } catch { /* storage unavailable */ }
  }, []);
  const moveEmployee = (keys: string[], key: string, dir: -1 | 1) => {
    const i = keys.indexOf(key), j = i + dir;
    if (i < 0 || j < 0 || j >= keys.length) return;
    const next = [...keys];
    [next[i], next[j]] = [next[j], next[i]];
    setEmpOrder(next);
    try { localStorage.setItem("pm_employee_order", JSON.stringify(next)); } catch { /* storage unavailable */ }
  };
  const [viewMode, setViewMode] = useState<"grouped" | "flat" | "board" | "project">("grouped");
  // Users who see every team, and Team Leads, start on the project-wise view (once; their own pick wins after)
  const [defaultedView, setDefaultedView] = useState(false);
  useEffect(() => {
    if ((canViewCrossTeam || isTeamLead) && !defaultedView) { setViewMode("project"); setDefaultedView(true); }
  }, [canViewCrossTeam, isTeamLead, defaultedView]);
  // Height of the fixed header + menu tabs, so the team tabs can stick right under it
  const [headerH, setHeaderH] = useState(104);
  useEffect(() => {
    const el = document.getElementById("global-fixed-header-container");
    if (!el) return;
    const measure = () => setHeaderH(el.offsetHeight);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const [teamList, setTeamList] = useState<Array<{ id: number; name: string }>>([]);

  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [selectedAssigneeForModal, setSelectedAssigneeForModal] = useState<number | undefined>(undefined);
  const [isDailyReportOpen, setIsDailyReportOpen] = useState(false);

  // Fetch Projects for dropdown
  useEffect(() => {
    const fetchProjects = async () => {
      try {
        const res = await pmApi.getProjects({ page: 1, per_page: "all", all: true } as any);
        setProjects(res.data || []);
      } catch (err) {
        console.warn("Failed to load projects list", err);
      }
    };
    fetchProjects();
  }, []);

  // Fetch Team Members for grouped view
  useEffect(() => {
    if (canEditTasks || canViewCrossTeam) {
      pmApi.getTeamMembers()
        .then((res: any) => {
          if (res && Array.isArray(res.members)) {
            setTeamMembers(res.members);
          }
        })
        .catch((err) => console.warn("Failed to load team members", err));
    }
  }, [canEditTasks, canViewCrossTeam]);

  const fetchTasks = useCallback(
    async (page = 1, isManual = false) => {
      if (isManual) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);

      try {
        if (isEmployee && !canViewCrossTeam) {
          const params: any = { page, per_page: 500 };
          if (statusFilter && statusFilter !== "All") params.status = statusFilter;
          const data = await pmApi.getMyTasks(params);
          setTasksData(data);
        } else {
          const params: TaskFilterParams = { page, per_page: 500 };
          if (search.trim()) params.search = search.trim();
          if (statusFilter && statusFilter !== "All") params.status = statusFilter;
          if (priorityFilter && priorityFilter !== "All") params.priority = priorityFilter;
          if (projectFilter) params.project_id = Number(projectFilter);
          if (selectedTeamId && selectedTeamId !== "all") params.team_id = Number(selectedTeamId);

          const data = await pmApi.getTasks(params);
          setTasksData(data);
        }
        setCurrentPage(page);
      } catch (err: any) {
        setError(err?.response?.data?.message || err?.message || "Failed to load tasks.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [search, statusFilter, priorityFilter, projectFilter, selectedTeamId, isEmployee, canViewCrossTeam]
  );

  useEffect(() => {
    fetchTasks(1);
  }, [fetchTasks]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    fetchTasks(1);
  };

  const handleTaskCreated = (newTask: ProjectTask) => {
    fetchTasks(1, true);
    setSelectedAssigneeForModal(undefined);
  };

  const handleQuickStatusChange = async (taskId: number, newStatus: TaskStatus, keepInList = false) => {
    setUpdatingTaskId(taskId);

    const todayStr = new Date().toISOString().split("T")[0];
    const isNowCompleted = newStatus === "Completed";
    const isExitingActive =
      (statusFilter === "Active" || !statusFilter || TASK_STATUSES.includes(statusFilter as any)) &&
      (newStatus === "Completed" || newStatus === "Rejected" || newStatus === "Cancelled");
    const isExitingCompleted = statusFilter === "Completed" && newStatus !== "Completed";
    const isExitingRejected = statusFilter === "Rejected" && newStatus !== "Rejected" && newStatus !== "Cancelled";

    // Optimistically update local state
    setTasksData((prev) => {
      if (!prev) return prev;

      if (!keepInList && (isExitingActive || isExitingCompleted || isExitingRejected)) {
        // Immediately remove task from current filtered table
        return {
          ...prev,
          data: prev.data.filter((t) => t.id !== taskId),
          total: Math.max(0, (prev.total || prev.data.length) - 1),
        };
      }

      return {
        ...prev,
        data: prev.data.map((t) => {
          if (t.id !== taskId) return t;
          const updated: ProjectTask = {
            ...t,
            status: newStatus,
          };
          if (isNowCompleted && !updated.actual_completion_date) {
            updated.actual_completion_date = todayStr;
          }
          return updated;
        }),
      };
    });

    try {
      if (isNowCompleted) {
        const currentTask = tasksData?.data.find((t) => t.id === taskId);
        const completionDate = currentTask?.actual_completion_date || todayStr;
        await pmApi.updateTask(taskId, {
          status: newStatus,
          actual_completion_date: completionDate,
        });
      } else {
        await pmApi.updateTaskStatus(taskId, { status: newStatus });
      }
    } catch (err: any) {
      console.error("Failed to update status", err);
      fetchTasks(currentPage, true);
    } finally {
      setUpdatingTaskId(null);
    }
  };

  const handleQuickPriorityChange = async (taskId: number, newPriority: TaskPriority) => {
    setUpdatingTaskId(taskId);
    setTasksData((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        data: prev.data.map((t) => (t.id === taskId ? { ...t, priority: newPriority } : t)),
      };
    });

    try {
      await pmApi.updateTask(taskId, { priority: newPriority });
    } catch (err: any) {
      console.error("Failed to update priority", err);
      fetchTasks(currentPage, true);
    } finally {
      setUpdatingTaskId(null);
    }
  };

  const handleQuickDateChange = async (
    taskId: number,
    field: "start_date" | "due_date" | "actual_completion_date",
    newDate: string | null
  ) => {
    setUpdatingTaskId(taskId);
    setTasksData((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        data: prev.data.map((t) => (t.id === taskId ? { ...t, [field]: newDate } : t)),
      };
    });

    try {
      await pmApi.updateTask(taskId, { [field]: newDate });
    } catch (err: any) {
      console.error("Failed to update date", err);
      fetchTasks(currentPage, true);
    } finally {
      setUpdatingTaskId(null);
    }
  };

  const handleUpdatesChange = async (taskId: number, text: string) => {
    setTasksData((prev) => (prev ? { ...prev, data: prev.data.map((t) => (t.id === taskId ? { ...t, current_updates: text } : t)) } : prev));
    try {
      await pmApi.updateTask(taskId, { current_updates: text });
    } catch (err: any) {
      console.error("Failed to save updates", err);
      fetchTasks(currentPage, true);
    }
  };

  const handleTaskEdit = async (taskId: number, patch: { title: string; sub_phase_id: number | null }) => {
    await pmApi.updateTask(taskId, patch);
    const fresh = await pmApi.getTask(taskId); // the update response has no phase name
    setTasksData((prev) => (prev ? { ...prev, data: prev.data.map((t) => (t.id === taskId ? { ...t, title: patch.title, sub_phase_id: patch.sub_phase_id, sub_phase: fresh.data?.sub_phase ?? null } : t)) } : prev));
  };

  const handleDeleteTask = async (t: ProjectTask) => {
    if (!window.confirm(`Delete task "${t.title}"? This removes it from every list.`)) return;
    try {
      await pmApi.deleteTask(t.id);
      setTasksData((prev) => (prev ? { ...prev, data: prev.data.filter((x) => x.id !== t.id), total: Math.max(0, (prev.total || prev.data.length) - 1) } : prev));
    } catch (err: any) {
      setError(err?.response?.data?.message || "Could not delete the task.");
    }
  };

  const handleDuplicateTask = async (t: ProjectTask) => {
    try {
      await pmApi.createProjectTask(t.project_id, {
        title: `${t.title} (copy)`,
        description: t.description,
        sub_phase_id: t.sub_phase_id,
        team_id: t.team_id,
        coordinator_id: t.coordinator_id,
        priority: t.priority,
        start_date: t.start_date,
        due_date: t.due_date,
        include_saturday: t.include_saturday,
        include_sunday: t.include_sunday,
        sprint: t.sprint,
        sprint_link: t.sprint_link || null,
        allotted_days: t.allotted_days,
        assignee_ids: (t.assignees || []).map((a: any) => a.id),
      });
      fetchTasks(currentPage, true);
    } catch (err: any) {
      setError(err?.response?.data?.message || "Could not duplicate the task.");
    }
  };

  const rawList = tasksData?.data || [];
  const totalTasks = tasksData?.total ?? rawList.length;
  const lastPage = tasksData?.last_page || 1;

  // Filter tasks by Team if Super Admin selects one
  // A Team Lead (no cross-team access) is always limited to their own team
  const scopeTeamId: number | "all" =
    selectedTeamId !== "all" ? selectedTeamId : isTeamLead && !canViewCrossTeam && user?.team_id ? Number(user.team_id) : "all";
  const tasksList = useMemo(() => {
    if (scopeTeamId === "all") return rawList;
    return rawList.filter((t) => {
      // A task belongs to the tabs of the people doing it. Only tasks nobody is assigned to
      // fall back to the task's own team, then the project's team.
      const assignees = t.assignees || [];
      if (assignees.length > 0) return assignees.some((a: any) => a.team_id === scopeTeamId);
      return (t.team_id ?? t.project?.team_id) === scopeTeamId;
    });
  }, [rawList, scopeTeamId]);

  // Project-wise grouping (tasksList is already limited to the selected team tab)
  const tabColor = useMemo(() => {
    const i = teamList.findIndex((t) => t.id === selectedTeamId);
    return i >= 0 ? teamColor(i) : "#64748b";
  }, [teamList, selectedTeamId]);
  const projectGroups = useMemo(() => {
    const m = new Map<string, { key: string; name: string; tasks: ProjectTask[] }>();
    tasksList.forEach((t) => {
      const key = t.project?.id ? String(t.project.id) : "none";
      if (!m.has(key)) m.set(key, { key, name: t.project?.name || "No project", tasks: [] });
      m.get(key)!.tasks.push(t);
    });
    return Array.from(m.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [tasksList]);
  // One table per team: tasks listed project by project
  const projectTasks = useMemo(() => projectGroups.flatMap((g) => g.tasks), [projectGroups]);

  // Group tasks by team member for Team Leads
  const { employeeGroups, unassignedTasks, oldEmployeeGroups } = useMemo(() => {
    // Resigned / Terminated people, and names from the old tracker that have no account here
    const oldMap = new Map<string, { name: string; code?: string; designation?: string; status: string; tasks: ProjectTask[] }>();
    const addOld = (key: string, name: string, status: string, task: ProjectTask, code?: string, designation?: string) => {
      const e = oldMap.get(key) || { name, code, designation, status, tasks: [] };
      if (!e.tasks.some((t) => t.id === task.id)) e.tasks.push(task);
      oldMap.set(key, e);
    };

    const memberMap = new Map<number, {
      member: { id: number; first_name: string; last_name: string; name: string; employee_code?: string; designation?: string; team_id?: number | null };
      tasks: ProjectTask[];
    }>();

    // 1. Pre-seed with all known team members
    teamMembers.forEach((m) => {
      if (selectedTeamId !== "all" && m.team_id && m.team_id !== selectedTeamId) {
        return;
      }

      const fName = m.first_name || "";
      const lName = m.last_name || "";
      const fullName = m.name || `${fName} ${lName}`.trim() || `User #${m.id}`;
      memberMap.set(m.id, {
        member: {
          id: m.id,
          first_name: fName || fullName,
          last_name: lName,
          name: fullName,
          employee_code: m.employee_code,
          designation: m.designation,
          team_id: m.team_id,
        },
        tasks: [],
      });
    });

    const unassigned: ProjectTask[] = [];

    // 2. Distribute tasks to assignees
    tasksList.forEach((task) => {
      if (!task.assignees || !Array.isArray(task.assignees) || task.assignees.length === 0) {
        if (task.old_assignee_name) {
          addOld(`n:${task.old_assignee_name.trim().toLowerCase()}`, task.old_assignee_name.trim(), "Not in portal", task);
        } else {
          unassigned.push(task);
        }
        return;
      }

      task.assignees.forEach((assignee: any) => {
        const aId = assignee.id || assignee.user_id;
        if (!aId) return;

        if (assignee.status === "Resigned" || assignee.status === "Terminated") {
          const nm = `${assignee.first_name || ""} ${assignee.last_name || ""}`.trim() || `User #${aId}`;
          addOld(`u:${aId}`, nm, assignee.status, task, assignee.employee_code, assignee.designation);
          return;
        }

        if (selectedTeamId !== "all" && assignee.team_id && assignee.team_id !== selectedTeamId && task.team_id !== selectedTeamId && task.project?.team_id !== selectedTeamId) {
          return;
        }

        if (!memberMap.has(aId)) {
          const aName = assignee.first_name ? `${assignee.first_name} ${assignee.last_name || ""}`.trim() : assignee.name || `User #${aId}`;
          memberMap.set(aId, {
            member: {
              id: aId,
              first_name: assignee.first_name || aName,
              last_name: assignee.last_name || "",
              name: aName,
              employee_code: assignee.employee_code,
              designation: assignee.designation,
              team_id: assignee.team_id,
            },
            tasks: [],
          });
        }

        const entry = memberMap.get(aId);
        if (entry && !entry.tasks.some((t) => t.id === task.id)) {
          entry.tasks.push(task);
        }
      });
    });

    const filteredEmployeeGroups = Array.from(memberMap.values()).filter((g) => {
      if (selectedTeamId === "all") return true;
      const belongsToTeam = g.member.team_id === selectedTeamId;
      const hasTeamTasks = g.tasks.length > 0;
      return belongsToTeam || hasTeamTasks;
    });

    return {
      employeeGroups: filteredEmployeeGroups,
      unassignedTasks: unassigned,
      oldEmployeeGroups: Array.from(oldMap.values()).sort((a, b) => a.name.localeCompare(b.name)),
    };
  }, [tasksList, teamMembers, selectedTeamId]);

  const sortedGroups = useMemo(() => {
    const rank = (id: number) => { const i = empOrder.indexOf(`u${id}`); return i < 0 ? Number.MAX_SAFE_INTEGER : i; };
    return [...employeeGroups].sort((a, b) => rank(a.member.id) - rank(b.member.id));
  }, [employeeGroups, empOrder]);
  const shownGroups = sortedGroups.filter((g) => showEveryone || g.tasks.length > 0);
  const shownKeys = shownGroups.map((g) => `u${g.member.id}`);

  const overdueOf = (list: ProjectTask[]) => list.filter((t) => getTaskOverdueInfo(t.due_date, t.status, t.actual_completion_date).isOverdue).length;
  const railItems: RailItem[] = [
    ...shownGroups.map((g) => ({ key: `u${g.member.id}`, name: g.member.name, sub: g.member.designation || g.member.employee_code, count: g.tasks.length, overdue: overdueOf(g.tasks), photo: g.tasks.flatMap((t) => t.assignees || []).find((a: any) => a.id === g.member.id)?.profile_photo_path })),
    ...(unassignedTasks.length ? [{ key: "unassigned", name: "Unassigned", count: unassignedTasks.length, overdue: overdueOf(unassignedTasks) }] : []),
    ...oldEmployeeGroups.map((g) => ({ key: `old:${g.name}`, name: g.name, sub: g.status, count: g.tasks.length, overdue: overdueOf(g.tasks) })),
  ];
  // Everyone by default; one person's table only after their face is clicked.
  const sel = selEmp && (selEmp === "all" || railItems.some((i) => i.key === selEmp)) ? selEmp : "all";
  const pick = (key: string) => sel === "all" || sel === key;
  const openTask = tasksList.find((t) => t.id === openTaskId) || null;

  return (
    <div className="space-y-6">
      {/* ── Top Header Bar ── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200/80 dark:border-slate-800/80 pb-6 relative z-40">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 dark:text-slate-400 mb-1">
            <Link href="/project-management" className="hover:text-purple-600 dark:hover:text-purple-400">
              Project Management
            </Link>
            <ChevronRight className="w-3.5 h-3.5" />
            <span className="text-slate-900 dark:text-white">All Tasks</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-semibold text-slate-900 dark:text-white tracking-tight">
            All Tasks
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Monitor, assign, and track deliverable milestones across all team members and projects.
          </p>
        </div>

        {/* Action Controls */}
        <div className="flex items-center gap-2.5 self-start sm:self-auto flex-wrap xl:shrink-0">
          {/* Team selector for Super Admin or users with Cross-Team Permission */}

          {/* View Mode Toggle (Grouped by Employee vs Flat List) */}
          {canEditTasks && (
            <div className="flex items-center bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700">
              {(
                <button
                  type="button"
                  onClick={() => setViewMode("project")}
                  className={`flex items-center gap-1.5 px-3 py-1.5 max-sm:min-h-11 rounded-lg text-xs font-semibold transition cursor-pointer ${
                    viewMode === "project"
                      ? "bg-white dark:bg-slate-900 text-[#00806E] dark:text-purple-300 shadow-sm"
                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>By Project</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setViewMode("grouped")}
                className={`flex items-center gap-1.5 px-3 py-1.5 max-sm:min-h-11 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  viewMode === "grouped"
                    ? "bg-white dark:bg-slate-900 text-[#00806E] dark:text-purple-300 shadow-sm"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                <span>By Employee</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode("flat")}
                className={`flex items-center gap-1.5 px-3 py-1.5 max-sm:min-h-11 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  viewMode === "flat"
                    ? "bg-white dark:bg-slate-900 text-[#00806E] dark:text-purple-300 shadow-sm"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>All Tasks</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode("board")}
                className={`flex items-center gap-1.5 px-3 py-1.5 max-sm:min-h-11 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  viewMode === "board"
                    ? "bg-white dark:bg-slate-900 text-[#00806E] dark:text-purple-300 shadow-sm"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                }`}
              >
                <Columns3 className="w-3.5 h-3.5" />
                <span>Board</span>
              </button>
            </div>
          )}

          {canEditTasks && viewMode !== "flat" && viewMode !== "project" && (
            <button
              type="button"
              onClick={() => setArrange((v) => !v)}
              aria-pressed={arrange}
              className={`inline-flex items-center gap-1.5 px-3 py-2 max-sm:min-h-11 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${arrange ? "bg-[#00806E] text-white border-transparent" : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700"}`}
            >
              <ArrowUpDown className="w-3.5 h-3.5" />
              {arrange ? "Done arranging" : "Arrange order"}
            </button>
          )}


          <Link
            href="/project-management/tasks/my"
            className="inline-flex h-9 max-sm:h-11 items-center px-3 rounded-md border border-slate-200 bg-white text-sm text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            My Tasks
          </Link>

          <DropdownMenu>
            <DropdownMenuTrigger
              className="h-9 max-sm:h-11 px-3 rounded-md border border-slate-200 bg-white text-sm text-slate-700 hover:bg-slate-50 cursor-pointer"
              aria-label="More actions"
            >
              More
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="bg-white border-slate-200 min-w-44">
              <DropdownMenuItem onClick={() => setIsDailyReportOpen(true)} className="cursor-pointer text-slate-700">
                <FileText className="mr-2 h-4 w-4" /> Daily Reports
              </DropdownMenuItem>
              {canEditTasks && (
                <DropdownMenuItem onClick={() => setIsImportModalOpen(true)} className="cursor-pointer text-slate-700">
                  <Upload className="mr-2 h-4 w-4" /> Import Tasks
                </DropdownMenuItem>
              )}
              {(isSuperAdmin || isTeamLead) && (
                <DropdownMenuItem
                  disabled={!deleteTeamId}
                  onClick={() => setIsDeleteAllOpen(true)}
                  className="cursor-pointer text-rose-600"
                  title={deleteTeamId ? undefined : "Pick a team in the team filter first"}
                >
                  <Trash2 className="mr-2 h-4 w-4" /> Delete All Tasks
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>

          <button
            onClick={() => fetchTasks(currentPage, true)}
            disabled={refreshing || loading}
            aria-label="Refresh Tasks"
            className="p-2.5 max-sm:min-h-11 max-sm:min-w-11 max-sm:inline-flex max-sm:items-center max-sm:justify-center rounded-xl bg-slate-100 dark:bg-slate-800/80 hover:bg-slate-200 dark:hover:bg-slate-700/80 !text-slate-800 dark:!text-slate-200 border border-slate-300 dark:border-slate-700 transition-colors disabled:opacity-50"
            title="Refresh List"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? "animate-spin text-[#00806E]" : "text-slate-700 dark:text-slate-300"}`} />
          </button>

          {canEditTasks && (
            <>

              <button
                onClick={() => {
                  setSelectedAssigneeForModal(undefined);
                  setIsCreateModalOpen(true);
                }}
                style={{ backgroundColor: "#00806E", color: "rgb(255, 255, 255)", fontFamily: 'Inter, sans-serif', fontSize: "13px", lineHeight: "20px", fontWeight: 400 }}
                className="inline-flex items-center gap-2 px-4 py-2.5 max-sm:min-h-11 rounded-xl bg-[#00806E] hover:bg-[#006B5C] !text-white text-[13px] leading-[20px] font-normal shadow-sm transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4 !text-white" />
                <span className="!text-white">Create Task</span>
              </button>
            </>
          )}
        </div>
      </div>

      {canViewCrossTeam && (
        // Pinned just under the fixed top header + menu tabs while the page scrolls
        <div style={{ top: headerH }} className="sticky z-40 -mx-1 px-1 py-2 bg-[#F8FAFC] dark:bg-slate-950">
          <TeamTabs
            selectedTeamId={selectedTeamId}
            onSelectTeam={setSelectedTeamId}
            onLoaded={(ts) => {
              setTeamList(ts);
              // Start on the first team (the view shows one team's tasks at a time)
              setSelectedTeamId((cur) => (cur === "all" && ts.length ? ts[0].id : cur));
            }}
          />
        </div>
      )}

      {/* ── Filters & Search Header ── */}
      <div className="rounded-2xl bg-white/80 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800/80 p-4 sm:p-5 shadow-sm space-y-4 relative z-30">
        {/* Status Category Tabs */}
        <div className="flex flex-wrap items-center gap-2 pb-1 border-b border-slate-200/80 dark:border-slate-800">
          {[
            { label: "Active Tasks", value: "Active" },
            { label: "Completed", value: "Completed" },
            { label: "Rejected / Cancelled", value: "Rejected" },
            { label: "All History", value: "All" },
          ].map((tab) => {
            const isSelected = statusFilter === tab.value;
            return (
              <button
                key={tab.value}
                onClick={() => setStatusFilter(tab.value)}
                style={{
                  fontFamily: 'Inter, sans-serif',
                  fontSize: "13px",
                  lineHeight: "20px",
                  fontWeight: isSelected ? 600 : 400,
                }}
                className={`px-3.5 py-1.5 max-sm:min-h-11 rounded-xl text-[13px] leading-[20px] transition cursor-pointer ${
                  isSelected
                    ? "bg-[#00806E] text-white shadow-xs"
                    : "bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200/80 dark:border-slate-700"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Sub-status Pills for Active view */}
        {statusFilter !== "Completed" && statusFilter !== "Rejected" && (
          <div className="flex items-center gap-1.5 max-sm:flex-wrap max-sm:gap-2 overflow-x-auto max-sm:overflow-visible pb-1 scrollbar-none">
            <span className="text-xs font-semibold text-slate-400 dark:text-slate-500 mr-1 shrink-0">
              Filter:
            </span>
            {["Active", "Yet to Start", "Being Developed", "Ready for QA", "Assigned to QA", "In Progress", "On Hold", "Forecast"].map((st) => {
              const isSelected = statusFilter === st;
              return (
                <button
                  key={st}
                  onClick={() => setStatusFilter(st)}
                  style={{
                    fontFamily: 'Inter, sans-serif',
                    fontSize: "12px",
                    lineHeight: "16px",
                    fontWeight: isSelected ? 600 : 400,
                  }}
                  className={`px-2.5 py-1 max-sm:min-h-10 rounded-lg text-xs whitespace-nowrap transition cursor-pointer ${
                    isSelected
                      ? "bg-purple-100 dark:bg-purple-950 text-[#00806E] dark:text-purple-300 border border-purple-300 dark:border-purple-800 font-semibold"
                      : "bg-slate-50 dark:bg-slate-800/50 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200/60 dark:border-slate-700/60"
                  }`}
                >
                  {st === "Active" ? "All Active" : st}
                </button>
              );
            })}
          </div>
        )}

        {/* Search, Project & Priority Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <form onSubmit={handleSearchSubmit} className="sm:col-span-2 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              aria-label="Search tasks by title or sprint"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search tasks by title or sprint..."
              className="w-full pl-10 pr-20 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-purple-500/20 focus:border-purple-500"
            />
            {search && (
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  return fetchTasks(1);
                }}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                Clear
              </button>
            )}
          </form>

          <div className="min-w-[180px]">
            <SearchableProjectSelect
              projects={projects}
              value={projectFilter}
              onChange={(val) => setProjectFilter(val ? String(val) : "")}
              allowAllOption
              allOptionLabel="All Projects"
              placeholder="All Projects"
              size="sm"
            />
          </div>

          <div>
            <UiverseSelect
              value={priorityFilter}
              onChange={(val) => setPriorityFilter(val)}
              placeholder="All Priorities"
              className="w-full min-w-[140px]"
            >
              <option value="All">All Priorities</option>
              {TASK_PRIORITIES.map((pr) => (
                <option key={pr} value={pr}>
                  {pr} Priority
                </option>
              ))}
            </UiverseSelect>
          </div>
        </div>
      </div>

      {/* ── Error Banner ── */}
      {error && (
        <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-rose-700 dark:text-rose-300 flex items-start gap-3 text-sm">
          <AlertCircle className="w-5 h-5 shrink-0 text-rose-500 mt-0.5" />
          <div className="flex-1">
            <p className="font-semibold">Unable to load tasks</p>
            <p className="text-xs text-rose-600/80 dark:text-rose-400/80 mt-0.5">{error}</p>
          </div>
          <button
            onClick={() => fetchTasks(currentPage, true)}
            className="text-xs font-semibold underline hover:no-underline text-rose-700 dark:text-rose-300 shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* ── Main Content Area ── */}
      {loading ? (
        <div className="rounded-2xl bg-white/80 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800/80 p-16 text-center text-slate-500 space-y-3 animate-pulse">
          <Layers3D className="w-8 h-8 mx-auto text-slate-400 opacity-60" />
          <p className="text-sm font-semibold">Loading deliverables directory…</p>
        </div>
      ) : tasksList.length === 0 ? (
        <div className="rounded-2xl bg-white/80 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800/80 py-16 text-center p-6 space-y-3">
          <Layers3D className="w-10 h-10 mx-auto text-slate-400 opacity-50" />
          <p className="text-base font-semibold text-slate-800 dark:text-slate-200">No tasks found</p>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
            {search || statusFilter !== "All" || priorityFilter !== "All" || projectFilter
              ? "No tasks match the selected filters. Try clearing your search parameters."
              : "No deliverable tasks have been created yet."}
          </p>
          {canEditTasks && (
            <button
              onClick={() => {
                setSelectedAssigneeForModal(undefined);
                setIsCreateModalOpen(true);
              }}
              className="mt-2 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-semibold shadow-sm transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create First Task</span>
            </button>
          )}
        </div>
      ) : viewMode === "board" && canEditTasks ? (
        <div className="space-y-3 lg:grid lg:grid-cols-[44px_minmax(0,1fr)] lg:gap-5 lg:space-y-0">
        <EmployeeRail items={railItems} value={sel} onChange={setSelEmp} arrange={arrange} onMove={(key, dir) => moveEmployee(shownKeys, key, dir)} />
        <TaskBoard
          tasks={sel === "all" ? tasksList : (railItems.find((i) => i.key === sel) ? [...shownGroups.filter((g) => pick(`u${g.member.id}`)).flatMap((g) => g.tasks), ...(pick("unassigned") ? unassignedTasks : []), ...oldEmployeeGroups.filter((g) => pick(`old:${g.name}`)).flatMap((g) => g.tasks)] : tasksList)}
          arrange={arrange}
          onMoveGroup={(key, dir) => moveEmployee(sortedGroups.filter((g) => g.tasks.length > 0).map((g) => `u${g.member.id}`), key, dir)}
          groups={[
            ...sortedGroups.filter((g) => g.tasks.length > 0 && pick(`u${g.member.id}`)).map((g) => ({ key: `u${g.member.id}`, name: g.member.name, sub: [g.member.employee_code, g.member.designation].filter(Boolean).join(" · "), tasks: g.tasks })),
            ...(unassignedTasks.length && pick("unassigned") ? [{ key: "unassigned", name: "Unassigned", tasks: unassignedTasks }] : []),
            ...oldEmployeeGroups.filter((g) => pick(`old:${g.name}`)).map((g) => ({ key: `old:${g.name}`, name: g.name, sub: g.status, tasks: g.tasks })),
          ]}
          canEdit={canEditTasks}
          updatingTaskId={updatingTaskId}
          onMove={(t, st) => handleQuickStatusChange(t.id, st, true)}
          onPriority={(t, p) => handleQuickPriorityChange(t.id, p)}
          onUpdated={(u) => setTasksData((prev) => (prev ? { ...prev, data: prev.data.map((x) => (x.id === u.id ? { ...x, ...u } : x)) } : prev))}
        />
        </div>
      ) : viewMode === "project" && canEditTasks ? (
        /* ══════════════════════════════════════════════════════════════════
           PROJECT-WISE VIEW: one table per project for the selected team tab
           ══════════════════════════════════════════════════════════════════ */
        <div className="space-y-6 min-w-0">
          <PriorityLegend />
          {projectGroups.length === 0 && (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
              No tasks match the selected team and filters.
            </div>
          )}
          {projectGroups.length > 0 && (
            <div
              style={{ borderTopColor: tabColor, borderTopWidth: 4 }}
              className="rounded-2xl bg-white/80 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800/80 shadow-sm overflow-hidden"
            >
              <div className="flex items-center justify-between px-5 py-3.5 bg-slate-50/80 dark:bg-slate-800/60 border-b border-slate-200/90 dark:border-slate-800">
                <span className="font-semibold text-sm text-slate-900 dark:text-white">
                  {teamList.find((t) => t.id === selectedTeamId)?.name ?? (isTeamLead && !canViewCrossTeam ? ((user as any)?.team?.name ?? "My team") : "All teams")}
                </span>
                <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  {projectGroups.length} {projectGroups.length === 1 ? "Project" : "Projects"} · {projectTasks.length} {projectTasks.length === 1 ? "Task" : "Tasks"}
                </span>
              </div>
              <TaskTrackerTable
                colorKey={`team${selectedTeamId}`}
                slim={!allCols}
                hideLegend
                pageSize={500}
                projectRowColors
                onOpenTask={(t) => setOpenTaskId(t.id)}
                tasks={projectTasks}
                canEdit={canEditTasks}
                onStatusChange={handleQuickStatusChange}
                onPriorityChange={handleQuickPriorityChange}
                onDateChange={handleQuickDateChange}
                onDuplicateTask={handleDuplicateTask}
                onDeleteTask={handleDeleteTask}
                onUpdatesChange={handleUpdatesChange}
                onTaskEdit={handleTaskEdit}
                updatingTaskId={updatingTaskId}
                showAssigneesCol={true}
              />
            </div>
          )}
        </div>
      ) : viewMode === "grouped" && canEditTasks ? (
        /* ══════════════════════════════════════════════════════════════════
           GROUPED BY EMPLOYEE TABLES VIEW (For Team Leads & Admins)
           ══════════════════════════════════════════════════════════════════ */
        <div className="space-y-3 lg:grid lg:grid-cols-[44px_minmax(0,1fr)] lg:gap-5 lg:space-y-0">
        <EmployeeRail items={railItems} value={sel} onChange={setSelEmp} arrange={arrange} onMove={(key, dir) => moveEmployee(shownKeys, key, dir)} />
        <div className="space-y-6 min-w-0">
          <PriorityLegend />
          {(() => {
            const idle = employeeGroups.filter((g) => g.tasks.length === 0).length;
            return idle > 0 ? (
              <button
                type="button"
                aria-pressed={showEveryone}
                onClick={() => setShowEveryone((v) => !v)}
                className="h-9 max-sm:h-11 px-3 rounded-md text-sm border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                {showEveryone ? "Hide people with no tasks" : `Show everyone (${idle} with no tasks hidden)`}
              </button>
            ) : null;
          })()}
          {shownGroups.filter((g) => pick(`u${g.member.id}`)).map((group, gi) => {
            const initial = group.member.first_name?.[0] || group.member.name?.[0] || "U";

            return (
              <div
                key={group.member.id}
                className="rounded-2xl bg-white/80 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800/80 shadow-sm overflow-hidden"
              >
                {/* Employee Header Bar */}
                <div className="flex items-center justify-between px-5 py-3.5 bg-slate-50/80 dark:bg-slate-800/60 border-b border-slate-200/90 dark:border-slate-800">
                  <div className="flex items-center gap-3">
                    {(() => {
                      const photo = photoSrc((group.member as any).profile_photo_path || group.tasks.flatMap((t) => t.assignees || []).find((x: any) => x.id === group.member.id)?.profile_photo_path);
                      return photo ? (
                        <img src={photo} alt={group.member.name} className="w-8 h-8 rounded-full object-cover border border-slate-200 dark:border-slate-700" referrerPolicy="no-referrer" />
                      ) : (
                        <div className="w-8 h-8 rounded-full bg-purple-100 dark:bg-purple-900/40 text-[#00806E] dark:text-purple-300 font-semibold text-xs flex items-center justify-center border border-purple-200 dark:border-purple-800">
                          {initial}
                        </div>
                      );
                    })()}
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-sm text-slate-900 dark:text-white">
                          {group.member.name}
                        </span>
                        {group.member.employee_code && (
                          <span className="text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-200/60 dark:bg-slate-700/60 px-1.5 py-0.5 rounded">
                            {group.member.employee_code}
                          </span>
                        )}
                        {group.member.designation && (
                          <span className="text-xs text-slate-500 dark:text-slate-400">
                            • {group.member.designation}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    {arrange && (
                      <ArrangeArrows label={group.member.name} canBack={gi > 0} canFwd={gi < shownGroups.length - 1} onMove={(d) => moveEmployee(shownKeys, `u${group.member.id}`, d)} />
                    )}
                    <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                      {group.tasks.length} {group.tasks.length === 1 ? "Task" : "Tasks"}
                    </span>
                    <button
                      onClick={() => {
                        setSelectedAssigneeForModal(group.member.id);
                        setIsCreateModalOpen(true);
                      }}
                      className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 max-sm:px-0 max-sm:w-11 max-sm:min-h-11 rounded-lg bg-[#00806E] hover:bg-[#006B5C] text-white text-xs font-semibold shadow-sm transition-colors cursor-pointer"
                      title={`Assign task to ${group.member.name}`}
                      aria-label={`New task for ${group.member.name}`}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span className="max-sm:hidden">New Task</span>
                    </button>
                  </div>
                </div>

                {/* 12-Column Table for this employee */}
                <TaskTrackerTable
                  colorKey={`u${group.member.id}`}
                  slim={!allCols}
                  hideLegend
                  onOpenTask={(t) => setOpenTaskId(t.id)}
                  tasks={group.tasks}
                  canEdit={canEditTasks}
                  onStatusChange={handleQuickStatusChange}
                  onPriorityChange={handleQuickPriorityChange}
                  onDateChange={handleQuickDateChange}
                  onDuplicateTask={handleDuplicateTask}
                  onDeleteTask={handleDeleteTask}
                  onUpdatesChange={handleUpdatesChange}
                  onTaskEdit={handleTaskEdit}
                  updatingTaskId={updatingTaskId}
                  emptyMessage={`No active tasks assigned to ${group.member.name}. Click "+ New Task" to assign one.`}
                />
              </div>
            );
          })}

          {/* Old Employees' Tasks: resigned / terminated staff and old-tracker names with no account */}
          {oldEmployeeGroups.some((g) => pick(`old:${g.name}`)) && (
            <div className="space-y-4" data-testid="old-employee-tasks">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-800 dark:text-slate-100">
                <span>Old Employees&apos; Tasks</span>
                <span className="text-xs font-semibold text-slate-500">
                  ({oldEmployeeGroups.reduce((n, g) => n + g.tasks.length, 0)} tasks, {oldEmployeeGroups.length} people)
                </span>
              </div>
              {oldEmployeeGroups.filter((g) => pick(`old:${g.name}`)).map((g) => (
                <div
                  key={g.name + g.status}
                  className="rounded-2xl bg-white/80 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800/80 shadow-sm overflow-hidden"
                >
                  <div className="flex items-center justify-between px-5 py-3.5 bg-slate-100/80 dark:bg-slate-800/60 border-b border-slate-200/90 dark:border-slate-800">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-semibold text-sm text-slate-900 dark:text-white">{g.name}</span>
                      {g.code && (
                        <span className="text-xs font-medium text-slate-500 bg-slate-200/60 dark:bg-slate-700/60 px-1.5 py-0.5 rounded">{g.code}</span>
                      )}
                      {g.designation && <span className="text-xs text-slate-500">• {g.designation}</span>}
                      <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300">
                        {g.status}
                      </span>
                    </div>
                    <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                      {g.tasks.length} {g.tasks.length === 1 ? "Task" : "Tasks"}
                    </span>
                  </div>
                  <TaskTrackerTable
                  slim={!allCols}
                  hideLegend
                  onOpenTask={(t) => setOpenTaskId(t.id)}
                    colorKey={`old:${g.name}`}
                    tasks={g.tasks}
                    canEdit={canEditTasks}
                    onStatusChange={handleQuickStatusChange}
                    onPriorityChange={handleQuickPriorityChange}
                    onDateChange={handleQuickDateChange}
                    onDuplicateTask={handleDuplicateTask}
                    onDeleteTask={handleDeleteTask}
                    onUpdatesChange={handleUpdatesChange}
                    onTaskEdit={handleTaskEdit}
                    updatingTaskId={updatingTaskId}
                  />
                </div>
              ))}
            </div>
          )}

          {/* Unassigned Deliverables Block (if any exist) */}
          {unassignedTasks.length > 0 && pick("unassigned") && (
            <div className="rounded-2xl bg-white/80 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800/80 shadow-sm overflow-hidden">
              <div className="flex items-center justify-between px-5 py-3.5 bg-amber-50/60 dark:bg-amber-950/30 border-b border-slate-200/90 dark:border-slate-800">
                <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300 font-semibold text-sm">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>Unassigned Tasks ({unassignedTasks.length})</span>
                </div>
              </div>
              <TaskTrackerTable
                  slim={!allCols}
                  hideLegend
                  onOpenTask={(t) => setOpenTaskId(t.id)}
                colorKey="unassigned"
                tasks={unassignedTasks}
                canEdit={canEditTasks}
                onStatusChange={handleQuickStatusChange}
                onPriorityChange={handleQuickPriorityChange}
                onDateChange={handleQuickDateChange}
                onDuplicateTask={handleDuplicateTask}
                onDeleteTask={handleDeleteTask}
                onUpdatesChange={handleUpdatesChange}
                onTaskEdit={handleTaskEdit}
                updatingTaskId={updatingTaskId}
              />
            </div>
          )}
        </div>
        </div>
      ) : (
        /* ══════════════════════════════════════════════════════════════════
           UNIFIED ALL TASKS TABLE VIEW (Flat List)
           ══════════════════════════════════════════════════════════════════ */
        <div className="rounded-2xl bg-white/80 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800/80 shadow-sm overflow-hidden">
          <div className="p-2"><PriorityLegend /></div>
          <TaskTrackerTable
                  slim={!allCols}
                  hideLegend
                  onOpenTask={(t) => setOpenTaskId(t.id)}
            colorKey="flat"
            tasks={tasksList}
            canEdit={canEditTasks}
            onStatusChange={handleQuickStatusChange}
            onPriorityChange={handleQuickPriorityChange}
            onDateChange={handleQuickDateChange}
            onDuplicateTask={handleDuplicateTask}
            onDeleteTask={handleDeleteTask}
            onUpdatesChange={handleUpdatesChange}
            onTaskEdit={handleTaskEdit}
            updatingTaskId={updatingTaskId}
            showAssigneesCol={true}
          />

          {/* Pagination Footer */}
          {totalTasks > 0 && lastPage > 1 && (
            <div className="flex items-center justify-between px-6 py-4 border-t border-slate-200/80 dark:border-slate-800/80 bg-slate-50/50 dark:bg-slate-800/30 text-xs text-slate-500">
              <div>
                Showing page <strong className="text-slate-800 dark:text-slate-200">{currentPage}</strong>{" "}
                of <strong className="text-slate-800 dark:text-slate-200">{lastPage}</strong> (
                {totalTasks} total tasks)
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => fetchTasks(currentPage - 1)}
                  disabled={currentPage <= 1 || loading}
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors"
                >
                  <ChevronRight className="w-4 h-4 rotate-180" />
                </button>
                <button
                  onClick={() => fetchTasks(currentPage + 1)}
                  disabled={currentPage >= lastPage || loading}
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      <AnimatePresence>
        {openTask && (
          <TaskDrawer
            key={openTask.id}
            task={openTask}
            canEdit={canEditTasks}
            onClose={() => setOpenTaskId(null)}
            onMove={(t, st) => handleQuickStatusChange(t.id, st, true)}
            onPriority={(t, p) => handleQuickPriorityChange(t.id, p)}
            onEdit={() => setEditingOpen(true)}
          />
        )}
      </AnimatePresence>
      {openTask && editingOpen && (
        <EditTaskModal
          isOpen
          task={openTask}
          onClose={() => setEditingOpen(false)}
          onSuccess={(u) => setTasksData((prev) => (prev ? { ...prev, data: prev.data.map((x) => (x.id === u.id ? { ...x, ...u } : x)) } : prev))}
        />
      )}

      {/* ── Create Task Modal ── */}
      <CreateTaskModal
        isOpen={isCreateModalOpen}
        onClose={() => {
          setIsCreateModalOpen(false);
          setSelectedAssigneeForModal(undefined);
        }}
        onSuccess={handleTaskCreated}
        defaultAssigneeId={selectedAssigneeForModal}
      />

      {/* ── Role-Based Daily Report Modal ── */}
      <DailyReportModal
        isOpen={isDailyReportOpen}
        onClose={() => setIsDailyReportOpen(false)}
      />

      <DeleteAllTasksModal
        isOpen={isDeleteAllOpen}
        teamId={deleteTeamId}
        onClose={() => setIsDeleteAllOpen(false)}
        onDeleted={() => fetchTasks(1, true)}
      />

      {/* ── Import Tasks Modal ── */}
      <ImportTasksModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        projects={projects}
        onSuccess={() => {
          fetchTasks(1, true);
        }}
      />
    </div>
  );
}
