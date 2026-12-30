"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ChevronDown, ExternalLink, Search, X } from "lucide-react";
import { BookOpen3D, HelpCircle3D } from "@/components/ui/icons3d";
import { useAuthStore } from "@/store/auth";

type RoleKey = "Employee" | "Team Lead" | "Super Admin";

type Guide = {
  id: string;
  title: string;
  summary: string;
  where: { label: string; href: string };
  steps: string[];
  tips?: string[];
  roles: RoleKey[];
};

type Faq = { q: string; a: string; roles: RoleKey[] };

const ALL: RoleKey[] = ["Employee", "Team Lead", "Super Admin"];
const MANAGERS: RoleKey[] = ["Team Lead", "Super Admin"];

const GUIDES: Guide[] = [
  {
    id: "attendance",
    title: "Check in and check out",
    summary: "In the office you punch on the eSSL biometric device. On an approved WFH day you check in from the portal.",
    where: { label: "Attendance", href: "/attendance" },
    steps: [
      "In the office: punch in on the eSSL biometric device when you arrive and punch out when you leave. Your punches reach the portal automatically. Do not check in on the portal as well.",
      "Open Attendance to see your punch timeline, first in, last out, total break and worked time for the day.",
      "Work from home: first apply under Work From Home > WFH Requests and wait for approval.",
      "On the approved WFH day, open Attendance and use Check in when you start and Check out when you finish. The manual buttons work only on an approved WFH day.",
      "Missed a punch or something looks wrong? Tell your Team Lead so they can raise it with HR.",
    ],
    tips: [
      "Without an approved WFH request you cannot check in manually. Use the biometric device.",
      "A half-day WFH approval covers only the approved part of the day.",
    ],
    roles: ALL,
  },
  {
    id: "apply-leave",
    title: "Apply for leave",
    summary: "Casual leave, sick leave and half days.",
    where: { label: "Leaves > Apply Leave", href: "/leaves/apply" },
    steps: [
      "Open Leaves > Apply Leave.",
      "Pick the leave type, the dates and write a short reason.",
      "Submit. The request goes to your Team Lead first, then to the Super Admin.",
      "Follow it under Leaves > My Leaves. The status changes as each person decides.",
    ],
    tips: [
      "Casual leave must be applied at least 3 days in advance.",
      "Carry-forward casual leave is used first, then this year's balance.",
      "Super Admins do not apply for leave.",
    ],
    roles: ["Employee", "Team Lead"],
  },
  {
    id: "wfh",
    title: "Request work from home",
    summary: "Ask to work remotely for a day.",
    where: { label: "Work From Home > WFH Requests", href: "/wfh" },
    steps: [
      "Open Work From Home > WFH Requests.",
      "Create a new request with the date and a reason.",
      "Your Team Lead approves or rejects it. You get a notification either way.",
      "Once approved, you can check in and out from the Attendance page on that day. Without approval you must use the biometric device.",
    ],
    roles: ALL,
  },
  {
    id: "my-tasks",
    title: "Work on your tasks",
    summary: "See what is assigned to you and update progress.",
    where: { label: "Project Management > My Tasks", href: "/project-management/tasks/my" },
    steps: [
      "Open Project Management > My Tasks.",
      "Change a task's status from its status chip as you work (for example To Do, In Progress, Completed).",
      "Click a row to expand it. Write what you did in Updates. It saves when you click outside the box.",
      "Overdue, Completed and Forecast tasks have their own pages in the same menu.",
    ],
    tips: ["The latest update shows under the project name in the table. Hover it to read the full text."],
    roles: ALL,
  },
  {
    id: "ta",
    title: "Apply for travel allowance (TA)",
    summary: "Claim travel and other work expenses.",
    where: { label: "Travel Allowance > Apply for TA", href: "/ta/apply" },
    steps: [
      "Open Travel Allowance > Apply for TA.",
      "Enter the travel date and the reason, then add each expense line (travel, food, stay, other) with its amount.",
      "Attach your bill or receipt and submit.",
      "Track it under TA Status: Applied, Approved, Rejected, then Paid.",
    ],
    roles: ["Employee", "Team Lead"],
  },
  {
    id: "documents",
    title: "Request a document and read HR policies",
    summary: "Letters from HR and the company policy library.",
    where: { label: "HR Services > Request Documents", href: "/documents" },
    steps: [
      "Open HR Services > Request Documents, choose the document you need and submit the request.",
      "Open HR Services > HR Policies to read or download any policy.",
    ],
    roles: ALL,
  },
  {
    id: "profile",
    title: "Update your profile",
    summary: "Photo, contact details and personal information.",
    where: { label: "Profile", href: "/profile" },
    steps: [
      "Open your profile from the avatar at the top right.",
      "Change your photo or contact details. Some fields need approval.",
      "Changes that need approval are sent as a request. The Super Admin approves them under Profile Requests.",
    ],
    roles: ALL,
  },
  {
    id: "community",
    title: "Community, chat and announcements",
    summary: "Talk to colleagues and read company news.",
    where: { label: "Community / Chat", href: "/community" },
    steps: [
      "Community is the company feed. Post, react and comment.",
      "Chat is for direct messages with a colleague.",
      "Updates & Announcements under HR Services lists official notices.",
      "The bell icon shows your notifications.",
    ],
    roles: ALL,
  },
  {
    id: "issues",
    title: "Raise an issue",
    summary: "Report a problem or a concern.",
    where: { label: "My Account > Raise an Issue", href: "/issues" },
    steps: ["Open My Account > Raise an Issue.", "Describe the problem clearly and submit.", "Follow replies from the same page."],
    roles: ALL,
  },
  {
    id: "tl-leaves",
    title: "Approve leave and WFH for your team",
    summary: "First-level approval for your team members.",
    where: { label: "Leaves > Leave Approvals", href: "/leaves/approvals" },
    steps: [
      "Open Leaves > Leave Approvals. WFH requests are under Work From Home > WFH Approvals.",
      "Open a request, check the dates and the reason.",
      "Approve or reject. Add a note if you reject.",
      "An approved leave then goes to the Super Admin for the final decision.",
    ],
    roles: MANAGERS,
  },
  {
    id: "tl-tasks",
    title: "Manage your team's tasks",
    summary: "Create, assign, reorder and track tasks in the task table.",
    where: { label: "Project Management > All Tasks", href: "/project-management/tasks" },
    steps: [
      "Open All Tasks. It opens on Everyone: one table per person. Click a person's face in the side rail to see only theirs.",
      "Use Add Task to create a task: project, phase, dates, priority and assignees.",
      "In the table you can change status, priority and dates straight from the row.",
      "Pencil next to the name edits the task name and sub phase. Use the copy icon to duplicate and the bin icon to delete.",
      "Drag a row by its handle to reorder. The order is remembered on this browser.",
      "Cancelled tasks leave Active and show in the Rejected / Cancelled tab.",
      "The palette icon in the ACTIONS header colours that table's header.",
    ],
    tips: ["Sorting a column switches off drag reorder. Clear the sort to reorder again."],
    roles: MANAGERS,
  },
  {
    id: "tl-progress",
    title: "Review progress and Hubstaff time",
    summary: "See how the team is doing.",
    where: { label: "People & Teams > Progress Reports", href: "/progress-report" },
    steps: [
      "Open People & Teams > Progress Reports for team progress.",
      "Open Project Management > Hubstaff for tracked hours and activity per person and day.",
      "Pick a date range at the top to compare days.",
    ],
    roles: MANAGERS,
  },
  {
    id: "sa-employees",
    title: "Add and manage employees",
    summary: "Create accounts, set roles and teams.",
    where: { label: "People & Teams > Employees", href: "/employees" },
    steps: [
      "Open People & Teams > Employees and press Add Employee.",
      "Fill the personal and job details, choose the department and role, and save.",
      "To edit, open the employee and change the details. To stop access, set the status to Disabled, Resigned or Terminated.",
      "Departments are created under People & Teams > Departments. Create the department first.",
    ],
    roles: ["Super Admin"],
  },
  {
    id: "sa-leaves",
    title: "Final leave approval and leave balances",
    summary: "Approve leave after the Team Lead and fix balances.",
    where: { label: "Leaves > Leave Approvals", href: "/leaves/approvals" },
    steps: [
      "Open Leaves > Leave Approvals to see requests the Team Lead has passed on.",
      "Approve or reject. You can also override a decision on a request.",
      "Leaves > Leave Balances lists every employee's balance. Edit a balance and add a remark. Each change is saved in the audit log.",
      "Leaves > Leave Policy Management holds the leave rules. 12 casual and 12 sick days are given on 1 January.",
    ],
    roles: ["Super Admin"],
  },
  {
    id: "sa-ta",
    title: "Approve and pay travel allowance",
    summary: "Review TA claims and mark them paid.",
    where: { label: "Travel Allowance > Manage TA Requests", href: "/ta/management" },
    steps: [
      "Open Travel Allowance > Manage TA Requests.",
      "Filter by Applied, Approved, Paid, Unpaid or Rejected.",
      "Open a claim, check the expense lines and bill, then Approve or Reject with a note.",
      "After payment, mark the claim Paid.",
    ],
    tips: ["HR also receives an email with Approve and Reject links for every new claim."],
    roles: ["Super Admin"],
  },
  {
    id: "sa-customize",
    title: "Customize the portal",
    summary: "Colours, logo, menu order and permissions.",
    where: { label: "Add-ons > All Add-ons Directory", href: "/addons" },
    steps: [
      "Open Add-ons. Portal Customization sets logo and colours.",
      "Side Menu Arrangement changes the order of menu items per role.",
      "Team & Role Permissions switches extra features on for people or teams.",
      "Email & SMTP Management sets the mail account the portal sends from.",
    ],
    roles: ["Super Admin"],
  },
  {
    id: "sa-people-content",
    title: "Announcements, holidays, policies and awards",
    summary: "Publish company content.",
    where: { label: "HR Services > Updates & Announcements", href: "/announcements" },
    steps: [
      "Announcements: post a notice from Updates & Announcements.",
      "Holidays: add them under Leaves > Holiday Calendar.",
      "Policies: upload a file under HR Services > HR Policies.",
      "Awards: use People & Teams > Manage Awards, Star Awards and Flash Ticker.",
    ],
    roles: ["Super Admin"],
  },
  {
    id: "sa-audit",
    title: "Audit logs, reports and profile requests",
    summary: "Check what changed and who changed it.",
    where: { label: "Audit Logs", href: "/audit-logs" },
    steps: [
      "Audit Logs lists changes made across the portal.",
      "Reports gives exports and summaries.",
      "Profile Requests lists employee profile changes waiting for your approval.",
    ],
    roles: ["Super Admin"],
  },
];

const FAQS: Faq[] = [
  { q: "I forgot my password. What do I do?", a: "On the login page choose Forgot password, enter your email and follow the link sent to you. If no mail arrives, ask the Super Admin to reset it.", roles: ALL },
  { q: "How do I mark attendance?", a: "In the office, punch on the eSSL biometric device. On a day your WFH request is approved, check in and check out yourself on the Attendance page. Manual check-in is not available without an approved WFH.", roles: ALL },
  { q: "The Check in button is not working. Why?", a: "Manual check-in works only on a day with an approved WFH request. In the office, use the biometric device.", roles: ["Employee", "Team Lead"] },
  { q: "Why can't I see the Apply Leave menu?", a: "Super Admins do not apply for leave. Employees and Team Leads see it under Leaves.", roles: ALL },
  { q: "Why was my casual leave rejected as too late?", a: "Casual leave must be applied at least 3 days before the first day.", roles: ["Employee", "Team Lead"] },
  { q: "Which balance is used first, carry-forward or this year's?", a: "Carry-forward casual leave is used first. Unused carry-forward expires on 31 December of the year it was carried into. Sick leave does not carry forward.", roles: ALL },
  { q: "Who approves my leave?", a: "Your Team Lead first, then the Super Admin. You can see both decisions on the request.", roles: ["Employee", "Team Lead"] },
  { q: "My task is not in My Tasks.", a: "Tasks show only when you are one of its assignees. Ask your Team Lead to add you on the task.", roles: ["Employee"] },
  { q: "What does a Cancelled task mean?", a: "It was stopped on purpose. It leaves the Active list and appears in the Rejected / Cancelled tab. It does not count as overdue.", roles: ALL },
  { q: "Why can't I drag task rows?", a: "Dragging is switched off while a column sort is active. Clear the sort. Rows can be moved only inside one person's table.", roles: MANAGERS },
  { q: "Does the row order or header colour follow me to another computer?", a: "No. Both are saved in the browser you used, not on the server.", roles: MANAGERS },
  { q: "How do I copy a task?", a: "Click the copy icon in the row. A task with several assignees makes one copy for each. The copy gets the default status and no actual dates.", roles: MANAGERS },
  { q: "Where do I see tracked hours?", a: "Project Management > Hubstaff. Pick the date range at the top.", roles: MANAGERS },
  { q: "When is a TA claim paid?", a: "After the Super Admin approves it and marks it Paid. Check TA Status for the current state.", roles: ["Employee", "Team Lead"] },
  { q: "How do I change someone's leave balance?", a: "Leaves > Leave Balances, edit the value and add a remark. The change is recorded in the audit log.", roles: ["Super Admin"] },
  { q: "How do I give a person access to a feature?", a: "Add-ons > Team & Role Permissions.", roles: ["Super Admin"] },
  { q: "How do I change the menu order?", a: "Add-ons > Side Menu Arrangement. Pick the role and arrange the items.", roles: ["Super Admin"] },
  { q: "Where do I install the app?", a: "Open App Downloads in the side menu for the Windows and Android apps.", roles: ALL },
  { q: "Something is broken. Who do I tell?", a: "Use My Account > Raise an Issue and describe what you did and what you saw.", roles: ALL },
];

function roleOf(role?: string): RoleKey {
  const r = (role || "").toLowerCase();
  if (r === "super admin" || r === "admin") return "Super Admin";
  if (r.includes("lead")) return "Team Lead";
  return "Employee";
}

const ROLE_LABEL: Record<RoleKey, string> = { Employee: "Users", "Team Lead": "Team Lead", "Super Admin": "Super Admin" };

export default function HelpPage() {
  const user = useAuthStore((s) => s.user);
  const mine = roleOf((user as { role?: string } | null)?.role);
  const [picked, setPicked] = useState<RoleKey | null>(null);
  const canSwitch = mine === "Super Admin";
  const role = canSwitch ? picked ?? mine : mine;
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const q = query.trim().toLowerCase();

  const guides = useMemo(
    () =>
      GUIDES.filter((g) => g.roles.includes(role)).filter(
        (g) => !q || [g.title, g.summary, g.where.label, ...g.steps, ...(g.tips || [])].join(" ").toLowerCase().includes(q),
      ),
    [role, q],
  );
  const faqs = useMemo(
    () => FAQS.filter((f) => f.roles.includes(role)).filter((f) => !q || `${f.q} ${f.a}`.toLowerCase().includes(q)),
    [role, q],
  );

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 md:p-6">
      <header className="space-y-1">
        <h1 className="flex items-center gap-2 text-xl font-semibold text-slate-900 dark:text-slate-100">
          <BookOpen3D className="h-5 w-5 text-amber-400" aria-hidden="true" /> How to use the portal
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Step-by-step guides and answers for your role. Search for any word, for example &ldquo;leave&rdquo;, &ldquo;task&rdquo; or &ldquo;TA&rdquo;.
        </p>
      </header>

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search guides and questions"
          aria-label="Search the help guides"
          className="h-11 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-9 text-sm text-slate-900 outline-none focus:border-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        />
        {query && (
          <button type="button" onClick={() => setQuery("")} aria-label="Clear search" className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {canSwitch && (
      <div role="tablist" aria-label="Choose a role" className="flex flex-wrap gap-2">
        {(["Employee", "Team Lead", "Super Admin"] as RoleKey[]).map((r) => (
          <button
            key={r}
            type="button"
            role="tab"
            aria-selected={role === r}
            onClick={() => setPicked(r)}
            className={`h-9 rounded-full border px-4 text-sm font-medium ${
              role === r
                ? "border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900"
                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            }`}
          >
            {ROLE_LABEL[r]}
            {r === mine && <span className="ml-1.5 text-[10px] font-normal opacity-70">(you)</span>}
          </button>
        ))}
      </div>
      )}

      <section aria-labelledby="guides-h" className="space-y-3">
        <h2 id="guides-h" className="text-base font-semibold text-slate-900 dark:text-slate-100">
          Workflows for {ROLE_LABEL[role]} <span className="text-sm font-normal text-slate-500">({guides.length})</span>
        </h2>
        {guides.length === 0 && <p className="rounded-xl border border-dashed border-slate-300 p-4 text-sm text-slate-600 dark:border-slate-700 dark:text-slate-400">No guide matches &ldquo;{query}&rdquo;. Try a shorter word, or check the other role tabs.</p>}
        {guides.map((g) => {
          const isOpen = open === g.id || (!!q && guides.length <= 3);
          return (
            <article key={g.id} className="rounded-xl border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900">
              <button
                type="button"
                onClick={() => setOpen(isOpen && open === g.id ? null : g.id)}
                aria-expanded={isOpen}
                aria-controls={`guide-${g.id}`}
                className="flex w-full items-center justify-between gap-3 p-4 text-left"
              >
                <span>
                  <span className="block text-sm font-semibold text-slate-900 dark:text-slate-100">{g.title}</span>
                  <span className="block text-xs text-slate-600 dark:text-slate-400">{g.summary}</span>
                </span>
                <ChevronDown className={`h-4 w-4 shrink-0 text-slate-500 transition-transform ${isOpen ? "rotate-180" : ""}`} aria-hidden="true" />
              </button>
              {isOpen && (
                <div id={`guide-${g.id}`} className="space-y-3 border-t border-slate-100 p-4 pt-3 dark:border-slate-800">
                  <ol className="list-decimal space-y-1.5 pl-5 text-sm text-slate-800 dark:text-slate-200">
                    {g.steps.map((s, i) => <li key={i}>{s}</li>)}
                  </ol>
                  {g.tips && (
                    <ul className="space-y-1 rounded-lg bg-amber-50 p-3 text-xs text-amber-900 dark:bg-amber-900/30 dark:text-amber-100">
                      {g.tips.map((t, i) => <li key={i}>Tip: {t}</li>)}
                    </ul>
                  )}
                  <Link href={g.where.href} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-100 dark:hover:bg-slate-800">
                    Open {g.where.label} <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </Link>
                </div>
              )}
            </article>
          );
        })}
      </section>

      <section aria-labelledby="faq-h" className="space-y-3">
        <h2 id="faq-h" className="flex items-center gap-2 text-base font-semibold text-slate-900 dark:text-slate-100">
          <HelpCircle3D className="h-4 w-4" aria-hidden="true" /> Frequently asked questions <span className="text-sm font-normal text-slate-500">({faqs.length})</span>
        </h2>
        {faqs.length === 0 && <p className="text-sm text-slate-600 dark:text-slate-400">No question matches your search.</p>}
        {faqs.map((f) => (
          <details key={f.q} className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900" open={!!q && faqs.length <= 3}>
            <summary className="cursor-pointer text-sm font-medium text-slate-900 dark:text-slate-100">{f.q}</summary>
            <p className="mt-2 text-sm text-slate-700 dark:text-slate-300">{f.a}</p>
          </details>
        ))}
      </section>

      <p className="text-xs text-slate-500">Still stuck? Open My Account &gt; Raise an Issue and describe what you tried.</p>
    </div>
  );
}
