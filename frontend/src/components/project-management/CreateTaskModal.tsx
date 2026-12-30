"use client";

import { SelectCompat } from "@/components/ui/SelectCompat";
import { useState, useEffect, useMemo } from "react";
import { X, Loader2, AlertCircle } from "lucide-react";
import { Layers3D } from "@/components/ui/icons3d";
import { useAuthStore } from "@/store/auth";
import api from "@/services/api";
import { TaskPrioritySelect, TaskStatusSelect } from "@/components/project-management/priorityPalette";
import pmApi from "@/services/pm";
import { SearchableProjectSelect } from "@/components/project-management/SearchableProjectSelect";
import { Portal } from "@/components/ui/portal";
import { TaskCatalogModal } from "@/components/project-management/TaskCatalogModal";
import {
  Project,
  ProjectTask,
  ProjectTaskCatalog,
  StoreProjectTaskPayload,
  TaskStatus,
  TaskPriority,
  TASK_STATUSES,
  TASK_PRIORITIES,
} from "@/types/pm";

interface CreateTaskModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (newTask: ProjectTask) => void;
  defaultProjectId?: number;
  defaultAssigneeId?: number;
}

// In-memory cache for ultra-fast instantaneous modal opening
let cachedProjects: Project[] | null = null;
let cachedCatalogs: ProjectTaskCatalog[] | null = null;
let cachedTeamMembers: { id: number; first_name: string; last_name: string; employee_code?: string; designation?: string; department?: string }[] | null = null;
let cachedTeamNameLabel: string = "My Team";

export function CreateTaskModal({
  isOpen,
  onClose,
  onSuccess,
  defaultProjectId,
  defaultAssigneeId,
}: CreateTaskModalProps) {
  const { user } = useAuthStore();

  const [projectId, setProjectId] = useState<number | "">(defaultProjectId || "");
  const [formData, setFormData] = useState<StoreProjectTaskPayload>({
    title: "",
    catalog_task_id: null,
    description: "",
    status: "Yet to Start",
    priority: "Medium",
    start_date: new Date().toISOString().split("T")[0],
    due_date: "",
    include_saturday: false,
    include_sunday: false,
    allotted_days: null,
    sprint: "",
    sprint_link: "",
    current_updates: "",
    assignee_ids: defaultAssigneeId ? [defaultAssigneeId] : [],
    coordinator_id: null,
  });

  const [projects, setProjects] = useState<Project[]>(() => cachedProjects || []);
  const [catalogs, setCatalogs] = useState<ProjectTaskCatalog[]>(() => cachedCatalogs || []);
  const [teamMembers, setTeamMembers] = useState<
    { id: number; first_name: string; last_name: string; employee_code?: string; designation?: string; department?: string }[]
  >(() => cachedTeamMembers || []);
  const [teamNameLabel, setTeamNameLabel] = useState<string>(() => cachedTeamNameLabel);
  const [loadingTeamMembers, setLoadingTeamMembers] = useState(false);

  const [showTemplateModal, setShowTemplateModal] = useState(false);
  const isTeamLead = user?.role === "Team Lead";

  const reloadCatalogs = async () => {
    const raw = await pmApi.getTaskCatalog({ is_active: true, all: true });
    const list = Array.isArray(raw) ? raw : (raw as any)?.data || [];
    cachedCatalogs = Array.isArray(list) ? list : [];
    setCatalogs(cachedCatalogs);
  };

  const [loadingData, setLoadingData] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Load auxiliary data when opened (instant from cache + background refresh)
  useEffect(() => {
    if (!isOpen) return;

    if (cachedProjects) setProjects(cachedProjects);
    if (cachedCatalogs) setCatalogs(cachedCatalogs);
    if (cachedTeamMembers) setTeamMembers(cachedTeamMembers);

    const loadFormData = async () => {
      if (!cachedProjects) setLoadingData(true);
      if (!cachedTeamMembers) setLoadingTeamMembers(true);
      setError(null);

      // 1. Fetch team members immediately via dedicated fast endpoint
      pmApi.getTeamMembers()
        .then((res: any) => {
          if (res && res.members) {
            cachedTeamMembers = res.members;
            cachedTeamNameLabel = res.team_name || "My Team";
            setTeamMembers(res.members);
            setTeamNameLabel(res.team_name || "My Team");
          }
        })
        .catch((e: any) => console.warn("Failed to fetch team members", e))
        .finally(() => setLoadingTeamMembers(false));

      // 2. Fetch lightweight projects list and catalogs in parallel
      try {
        const [projRes, catRes] = await Promise.allSettled([
          pmApi.getProjects({ per_page: 'all', all: true } as any),
          pmApi.getTaskCatalog({ is_active: true, all: true }),
        ]);

        if (projRes.status === "fulfilled") {
          const raw = projRes.value;
          const pList = Array.isArray(raw) ? raw : (raw as any)?.data || [];
          cachedProjects = Array.isArray(pList) ? pList : [];
          setProjects(cachedProjects);
        }

        if (catRes.status === "fulfilled") {
          const raw = catRes.value;
          const catList = Array.isArray(raw) ? raw : (raw as any)?.data || [];
          cachedCatalogs = Array.isArray(catList) ? catList : [];
          setCatalogs(cachedCatalogs);
        }
      } catch (err) {
        console.warn("Failed to load task creation form data", err);
      } finally {
        setLoadingData(false);
      }
    };

    loadFormData();
  }, [isOpen]);

  useEffect(() => {
    if (defaultProjectId) {
      setProjectId(defaultProjectId);
    }
  }, [defaultProjectId]);

  useEffect(() => {
    if (defaultAssigneeId) {
      setFormData((prev) => ({
        ...prev,
        assignee_ids: [defaultAssigneeId],
      }));
    }
  }, [defaultAssigneeId, isOpen]);

  const handleChange = (field: keyof StoreProjectTaskPayload, value: any) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  const handleCatalogSelect = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value;
    if (!val) {
      setFormData((prev) => ({ ...prev, catalog_task_id: null }));
      return;
    }

    const catId = Number(val);
    const selected = catalogs.find((c) => c.id === catId);
    if (selected) {
      setFormData((prev) => ({
        ...prev,
        catalog_task_id: catId,
        title: prev.title.trim() === "" ? selected.name : prev.title,
        description: prev.description ? prev.description : (selected.description || ""),
      }));
    }
  };



  const toggleAssignee = (userId: number) => {
    setFormData((prev) => {
      const current = prev.assignee_ids || [];
      if (current.includes(userId)) {
        return { ...prev, assignee_ids: current.filter((id) => id !== userId) };
      } else {
        return { ...prev, assignee_ids: [...current, userId] };
      }
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!projectId) {
      setError("Please select a target project.");
      return;
    }
    if (!formData.title.trim()) {
      setError("Task title/name is required.");
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const payload: StoreProjectTaskPayload = {
        title: formData.title.trim(),
        catalog_task_id: formData.catalog_task_id || null,
        description: formData.description || null,
        status: formData.status || "Yet to Start",
        priority: formData.priority || "Medium",
        start_date: formData.start_date || null,
        due_date: formData.due_date || null,
        include_saturday: formData.include_saturday,
        include_sunday: formData.include_sunday,
        allotted_days: formData.allotted_days ? Number(formData.allotted_days) : null,
        sprint: formData.sprint || null,
        sprint_link: formData.sprint_link || null,
        current_updates: formData.current_updates || null,
        assignee_ids: formData.assignee_ids,
        coordinator_id: formData.coordinator_id || null,
      };

      const res = await pmApi.createProjectTask(Number(projectId), payload);
      onSuccess(res.data);
      onClose();
    } catch (err: any) {
      const msg =
        err?.response?.data?.message ||
        err?.message ||
        "Failed to create task. Please check authorization and input.";
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <Portal>
      <div className="fixed inset-0 z-[99999] overflow-hidden font-sans" data-side-popup="true">
        <div
          onClick={onClose}
          className="fixed inset-0 bg-slate-950/70 backdrop-blur-xs transition-opacity animate-in fade-in duration-200"
        />
        <div className="fixed inset-y-0 right-0 max-w-2xl sm:max-w-3xl w-full bg-white dark:bg-slate-900 shadow-2xl flex flex-col justify-between border-l border-slate-200 dark:border-slate-800 z-[99999] animate-in slide-in-from-right duration-300" data-side-popup="true">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400">
              <Layers3D data-bare="" className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-slate-900 dark:text-white">Create Project Task</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Define a deliverable task with dual custom or predefined catalog templates
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Error alert */}
        {error && (
          <div className="mx-6 mt-4 p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-rose-700 dark:text-rose-300 flex items-start gap-2 text-xs">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 p-6 space-y-4 overflow-y-auto">
          {/* Project Selector */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center justify-between">
              <span>Target Project <span className="text-rose-500">*</span></span>
              {projects.length > 0 && (
                <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                  {projects.length} available projects
                </span>
              )}
            </label>
            <SearchableProjectSelect
              projects={projects}
              value={projectId}
              onChange={(val) => setProjectId(val)}
              disabled={!!defaultProjectId}
              required
              placeholder="Search and select target project..."
            />
          </div>

          {/* Predefined Template Dropdown (Optional Helper) */}
          <div className="p-3.5 rounded-xl bg-blue-50/60 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900/50 space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-blue-900 dark:text-blue-300">
              <span>Optional: Select Predefined Task Template</span>
            </div>
            <SelectCompat
              value={formData.catalog_task_id || ""}
              onChange={handleCatalogSelect}
              className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-blue-200 dark:border-blue-800 text-slate-900 dark:text-white text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
            >
              <option value="">Custom Task (No Catalog Template)</option>
              {catalogs.map((cat) => (
                <option key={cat.id} value={cat.id}>
                  [{cat.category || "General"}] {cat.name}
                </option>
              ))}
            </SelectCompat>
            <span className="text-xs text-blue-700/80 dark:text-blue-400 block">
              Selecting a template pre-fills task specifications while leaving the title independently editable.
            </span>
            {isTeamLead && (
              <button
                type="button"
                onClick={() => setShowTemplateModal(true)}
                className="text-xs font-semibold text-blue-700 dark:text-blue-300 hover:underline cursor-pointer"
              >
                + Create custom template for my team
              </button>
            )}
            <TaskCatalogModal
              isOpen={showTemplateModal}
              teamLeadMode
              onClose={() => setShowTemplateModal(false)}
              onSuccess={() => reloadCatalogs().catch(() => {})}
            />
          </div>

          {/* Task Title / Name */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Task Title / Name <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              value={formData.title}
              onChange={(e) => handleChange("title", e.target.value)}
              placeholder="e.g. Implement header responsive navigation"
              className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
            />
          </div>

          {/* Description */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Description & Specifications
            </label>
            <textarea
              rows={2}
              value={formData.description || ""}
              onChange={(e) => handleChange("description", e.target.value)}
              placeholder="Task scope, acceptance criteria, or technical details..."
              className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
            />
          </div>

          {/* 3-Column: Priority, Status & Allotted Days */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Priority
              </label>
              <TaskPrioritySelect value={formData.priority as string} onChange={(v) => handleChange("priority", v as TaskPriority)} priorities={TASK_PRIORITIES} showLabel className="w-full" />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Initial Status
              </label>
              <TaskStatusSelect value={formData.status as string} onChange={(v) => handleChange("status", v as TaskStatus)} statuses={TASK_STATUSES} className="w-full" />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Allotted Days
              </label>
              <input
                type="number"
                step="0.25"
                min="0"
                value={formData.allotted_days || ""}
                onChange={(e) =>
                  handleChange("allotted_days", e.target.value ? Number(e.target.value) : null)
                }
                placeholder="e.g. 2.5"
                className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
              />
            </div>
          </div>

          {/* 2-Column: Start Date & Due Date */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Start Date
              </label>
              <input
                type="date"
                value={formData.start_date || ""}
                onChange={(e) => handleChange("start_date", e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Due Date
              </label>
              <input
                type="date"
                value={formData.due_date || ""}
                onChange={(e) => handleChange("due_date", e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
              />
            </div>
          </div>

          {/* Assignees Selection (Team Lead restricted to own team members) */}
          <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Assignees ({formData.assignee_ids?.length || 0} selected)
              </label>
              <span className="text-xs font-medium text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/50 px-2 py-0.5 rounded-md border border-blue-200 dark:border-blue-800/60">
                {teamNameLabel} ({teamMembers.length} members)
              </span>
            </div>

            <div className="max-h-44 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 divide-y divide-slate-100 dark:divide-slate-800 bg-slate-50/50 dark:bg-slate-800/30">
              {loadingTeamMembers ? (
                <div className="p-4 text-center text-xs text-slate-400 flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-blue-500" />
                  <span>Loading team members…</span>
                </div>
              ) : teamMembers.length === 0 ? (
                <div className="p-4 text-center text-xs text-slate-400">
                  No team members found for {teamNameLabel}.
                </div>
              ) : (
                teamMembers.map((emp) => {
                  const isSelected = formData.assignee_ids?.includes(emp.id);
                  return (
                    <button
                      type="button"
                      key={emp.id}
                      onClick={() => toggleAssignee(emp.id)}
                      className={`w-full text-left px-3.5 py-2.5 flex items-center justify-between text-xs transition-colors cursor-pointer ${
                        isSelected
                          ? "bg-blue-500/10 text-blue-600 dark:text-blue-300 font-semibold"
                          : "hover:bg-slate-100/80 dark:hover:bg-slate-800/60 text-slate-700 dark:text-slate-300"
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <div
                          className={`w-6 h-6 rounded-full text-xs font-semibold flex items-center justify-center ${
                            isSelected
                              ? "bg-blue-600 text-white"
                              : "bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300"
                          }`}
                        >
                          {emp.first_name?.[0] || "?"}
                        </div>
                        <div>
                          <div className="font-semibold text-slate-900 dark:text-white">
                            {emp.first_name} {emp.last_name}
                            {emp.employee_code ? ` (${emp.employee_code})` : ""}
                          </div>
                          <div className="text-xs text-slate-400">
                            {emp.designation || emp.department || "Team Member"}
                          </div>
                        </div>
                      </div>

                      {isSelected ? (
                        <span className="text-xs font-semibold text-blue-600 dark:text-blue-400 bg-blue-500/10 px-2 py-0.5 rounded">
                          ✓ Assigned
                        </span>
                      ) : (
                        <span className="text-xs text-slate-400 hover:text-blue-500 font-medium">
                          + Assign
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Modal Footer */}
          <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              style={{ fontFamily: 'Inter, sans-serif', fontSize: "13px", lineHeight: "20px", fontWeight: 400 }}
              className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 !text-slate-800 dark:!text-slate-200 text-[13px] leading-[20px] font-normal transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !formData.title.trim() || !projectId}
              style={{ backgroundColor: "var(--portal-primary-color, #0F766E)", color: "rgb(255, 255, 255)", fontFamily: 'Inter, sans-serif', fontSize: "13px", lineHeight: "20px", fontWeight: 400 }}
              className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 !text-white text-[13px] leading-[20px] font-normal shadow-sm transition-colors disabled:opacity-50 cursor-pointer"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin !text-white" />
                  <span style={{ color: "rgb(255, 255, 255)", fontFamily: 'Inter, sans-serif', fontSize: "13px", lineHeight: "20px", fontWeight: 400 }} className="!text-white">Creating…</span>
                </>
              ) : (
                <span style={{ color: "rgb(255, 255, 255)", fontFamily: 'Inter, sans-serif', fontSize: "13px", lineHeight: "20px", fontWeight: 400 }} className="!text-white">Create Task</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
    </Portal>
  );
}
