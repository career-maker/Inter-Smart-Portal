<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Requests\AddProjectMemberRequest;
use App\Http\Requests\StoreProjectRequest;
use App\Http\Requests\UpdateProjectRequest;
use App\Models\Project;
use App\Services\ProjectManagement\ProjectAuthorizationService;
use App\Services\ProjectManagement\ProjectService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;

class ProjectController extends Controller
{
    public function __construct(
        private readonly ProjectAuthorizationService $auth,
        private readonly ProjectService $projects,
    ) {}

    /**
     * Scoped list: Employee sees projects they're a member of or
     * coordinate; Team Lead sees their own team's + coordinated;
     * Super Admin / `view all projects` holders see everything.
     */
    public function index(Request $request)
    {
        $user = $request->user();
        $query = Project::query()->with(['team:id,name', 'coordinator:id,first_name,last_name']);

        // All users (including Employees) have access to see all project names
        if ($request->boolean('my')) {
            $query->where(function ($q) use ($user) {
                $q->where('project_coordinator_id', $user->id)
                  ->orWhereHas('members', fn ($m) => $m->where('users.id', $user->id));
            });
        }

        if ($request->filled('status')) {
            $query->where('status', $request->string('status'));
        }
        if ($request->filled('team_id')) {
            $teamId = (int) $request->input('team_id');
            $query->where(function ($q) use ($teamId) {
                $q->where('team_id', $teamId)
                  ->orWhereHas('members', fn ($m) => $m->where('users.team_id', $teamId))
                  ->orWhereHas('coordinator', fn ($c) => $c->where('users.team_id', $teamId));
            });
        }
        if ($request->filled('search')) {
            $query->where('name', 'like', '%' . $request->string('search') . '%');
        }

        $perPage = $request->input('per_page', 20);
        $all = $request->boolean('all') || $perPage === 'all' || (int) $perPage === -1 || (int) $perPage === 0 || (int) $perPage > 500;

        if ($all) {
            $items = $query->select([
                'id',
                'name',
                'description',
                'category',
                'project_type',
                'team_id',
                'project_coordinator_id',
                'hubstaff_project_id',
                'status',
                'is_live',
                'live_date',
                'live_notes',
                'live_marked_by',
                'start_date',
                'expected_end_date',
                'created_at',
            ])->with([
                'team:id,name',
                'coordinator:id,first_name,last_name,email',
                'liveMarker:id,first_name,last_name',
            ])->withCount([
                'tasks',
                'tasks as completed_tasks_count' => fn ($q) => $q->where('status', 'Completed'),
                'tasks as active_tasks_count' => fn ($q) => $q->whereNotIn('status', ['Completed', 'Rejected', 'Cancelled', 'Forecast']),
            ])->orderBy('name', 'asc')->get();
            $this->flagCanMakeLive($user, $items);

            return response()->json([
                'data' => $items,
                'total' => $items->count(),
                'current_page' => 1,
                'last_page' => 1,
            ]);
        }

        $page = $query->with([
                'team:id,name',
                'coordinator:id,first_name,last_name,email',
                'liveMarker:id,first_name,last_name',
            ])->withCount([
                'tasks',
                'tasks as completed_tasks_count' => fn ($q) => $q->where('status', 'Completed'),
                'tasks as active_tasks_count' => fn ($q) => $q->whereNotIn('status', ['Completed', 'Rejected', 'Cancelled', 'Forecast']),
            ])->orderBy('created_at', 'desc')->paginate((int) $perPage);
        $this->flagCanMakeLive($user, $page->getCollection());

        return response()->json($page);
    }

    /** Same rule as markAsLive(), so the UI hides the button from people who would get a 403. */
    private function canMakeLive($user, Project $project): bool
    {
        return $this->auth->canManageProject($user, $project) || $user->hasRole('Super Admin') || $user->hasRole('Admin');
    }

    private function flagCanMakeLive($user, $projects): void
    {
        foreach ($projects as $p) {
            $p->setAttribute('can_make_live', $this->canMakeLive($user, $p));
            $p->setAttribute('can_manage', $this->auth->canManageProject($user, $p));
            $p->setAttribute('can_create_task', $this->auth->canCreateTask($user, $p));
        }
    }

    public function store(StoreProjectRequest $request)
    {
        $user = $request->user();

        if (!$this->auth->canManageProject($user)) {
            return response()->json(['message' => 'Unauthorized to create projects.'], 403);
        }

        $data = $request->validated();

        // A Team Lead (non-Super-Admin) may only create projects owned by
        // their own team — defaults to it if not supplied, rejects any
        // attempt to set a different team via the request.
        // Exception: project_create custom permission holders may set any team.
        $hasProjectCreatePermission = \App\Models\CustomTeamPermission::userHasPermission($user, 'project_create');
        if (!$user->hasRole('Super Admin') && !$hasProjectCreatePermission) {
            if (isset($data['team_id']) && $data['team_id'] !== $user->team_id) {
                return response()->json(['message' => 'You may only create projects for your own team.'], 403);
            }
            $data['team_id'] = $data['team_id'] ?? $user->team_id;
        }

        $project = $this->projects->createProject($data, $user, $request);

        return response()->json(['message' => 'Project created successfully.', 'data' => $project], 201);
    }

    public function show(Request $request, Project $project)
    {
        $user = $request->user();

        if (!$this->auth->canViewProject($user, $project)) {
            return response()->json(['message' => 'Unauthorized.'], 403);
        }

        $project->load(['team:id,name', 'coordinator:id,first_name,last_name,email', 'creator:id,first_name,last_name']);
        $this->flagCanMakeLive($user, [$project]);

        return response()->json(['data' => $project]);
    }

    public function update(UpdateProjectRequest $request, Project $project)
    {
        $user = $request->user();

        if (!$this->auth->canManageProject($user, $project)) {
            return response()->json(['message' => 'Unauthorized to edit this project.'], 403);
        }

        $project = $this->projects->updateProject($project, $request->validated(), $user, $request);

        return response()->json(['message' => 'Project updated successfully.', 'data' => $project]);
    }

    /** Archive (soft delete) — never a hard delete, preserves the PM audit trail. */
    public function destroy(Request $request, Project $project)
    {
        $user = $request->user();

        if (!$this->auth->canManageProject($user, $project)) {
            return response()->json(['message' => 'Unauthorized to archive this project.'], 403);
        }

        $this->projects->archiveProject($project, $user, $request);

        return response()->json(['message' => 'Project archived successfully.']);
    }

    public function members(Request $request, Project $project)
    {
        $user = $request->user();

        if (!$this->auth->canViewProject($user, $project)) {
            return response()->json(['message' => 'Unauthorized.'], 403);
        }

        return response()->json([
            'data' => $project->members()->select('users.id', 'first_name', 'last_name', 'employee_code')->get(),
        ]);
    }

    public function addMember(AddProjectMemberRequest $request, Project $project)
    {
        $user = $request->user();

        if (!$this->auth->canManageProjectMembers($user, $project)) {
            return response()->json(['message' => 'Unauthorized to manage members of this project.'], 403);
        }

        $data = $request->validated();
        $member = $this->projects->addMember($project, (int) $data['user_id'], $data['project_role'] ?? 'Member', $user, $request);

        return response()->json(['message' => 'Member added successfully.', 'data' => $member], 201);
    }

    public function removeMember(Request $request, Project $project, int $userId)
    {
        $user = $request->user();

        if (!$this->auth->canManageProjectMembers($user, $project)) {
            return response()->json(['message' => 'Unauthorized to manage members of this project.'], 403);
        }

        $this->projects->removeMember($project, $userId, $user, $request);

        return response()->json(['message' => 'Member removed successfully.']);
    }

    /**
     * Assign or change the project's coordinator. Server-side department
     * eligibility check happens inside ProjectService::updateProject() /
     * assertCoordinatorEligible() — never trusted from the client, and
     * never implemented as a role or permission grant.
     */
    public function setCoordinator(Request $request, Project $project)
    {
        $user = $request->user();

        if (!$this->auth->canManageProject($user, $project)) {
            return response()->json(['message' => 'Unauthorized to set this project\'s coordinator.'], 403);
        }

        $request->validate([
            'project_coordinator_id' => ['nullable', 'integer', 'exists:users,id'],
        ]);

        $project = $this->projects->updateProject($project, [
            'project_coordinator_id' => $request->input('project_coordinator_id'),
        ], $user, $request);

        return response()->json(['message' => 'Project coordinator updated successfully.', 'data' => $project]);
    }

    /**
     * Mark a project as Made Live.
     * Completes project lifecycle while preserving post-launch/after-live task creation.
     */
    public function markAsLive(Request $request, Project $project)
    {
        $user = $request->user();

        if (!$this->canMakeLive($user, $project)) {
            return response()->json(['message' => 'Unauthorized to mark this project as Made Live.'], 403);
        }

        $request->validate([
            'live_date' => ['nullable', 'date'],
            'live_notes' => ['nullable', 'string'],
        ]);

        $project->is_live = true;
        $project->live_date = $request->input('live_date', now()->toDateString());
        $project->live_notes = $request->input('live_notes');
        $project->live_marked_by = $user->id;
        $project->status = 'Completed';
        $project->save();

        $project->load(['team:id,name', 'coordinator:id,first_name,last_name', 'liveMarker:id,first_name,last_name']);

        return response()->json([
            'message' => "Project '{$project->name}' marked as Made Live successfully.",
            'data' => $project,
        ]);
    }

    /**
     * Complete 360-degree status details of a project for the Project Status Drawer.
     */
    public function statusDetails(Request $request, Project $project)
    {
        $user = $request->user();

        if (!$this->auth->canViewProject($user, $project)) {
            return response()->json(['message' => 'Unauthorized.'], 403);
        }

        $project->load([
            'team:id,name',
            'coordinator:id,first_name,last_name,email,employee_code,designation',
            'creator:id,first_name,last_name',
            'liveMarker:id,first_name,last_name',
            'tasks' => fn($q) => $q->with([
                'subPhase:id,name',
                'assignees:id,first_name,last_name,employee_code,designation,team_id',
                'coordinator:id,first_name,last_name',
            ])->orderBy('due_date', 'asc'),
            'members:users.id,first_name,last_name,email,employee_code,designation,team_id',
        ]);

        // Hubstaff activity integration for this specific project
        $hubstaffProjectData = null;
        $hubstaffMembersList = [];

        try {
            /** @var \App\Services\ProjectManagement\HubstaffService $hsService */
            $hsService = app(\App\Services\ProjectManagement\HubstaffService::class);

            // If project does not have hubstaff_project_id, attempt to match with Hubstaff projects
            if (empty($project->hubstaff_project_id)) {
                $hsProjectsRes = $hsService->getProjects();
                $hsProjects = $hsProjectsRes['projects'] ?? [];
                $cleanPName = strtolower(trim(preg_replace('/[^a-zA-Z0-9]/', '', $project->name)));

                foreach ($hsProjects as $hp) {
                    $cleanHpName = strtolower(trim(preg_replace('/[^a-zA-Z0-9]/', '', $hp['name'] ?? '')));
                    if ($cleanPName === $cleanHpName || (strlen($cleanPName) > 3 && str_contains($cleanHpName, $cleanPName)) || (strlen($cleanHpName) > 3 && str_contains($cleanPName, $cleanHpName))) {
                        $project->hubstaff_project_id = (string) $hp['id'];
                        $project->save();
                        break;
                    }
                }
            }

            if (!empty($project->hubstaff_project_id)) {
                $hubstaffProjectId = (string) $project->hubstaff_project_id;
                // Look back up to 90 days for project activity
                $startDate = now()->subDays(90)->toDateString();
                $endDate = now()->toDateString();
                $hsAct = $hsService->getDailyActivities($startDate, $endDate, false);
                $rawActivities = $hsAct['activities'] ?? [];

                $projectTrackedSeconds = 0;
                $projectActivitySum = 0;
                $projectActivitySeconds = 0;
                $memberTracked = [];

                // 1. Explicit user links in pm_user_hubstaff_links
                $userLinks = \App\Models\ProjectUserHubstaffLink::with([
                    'user:id,first_name,last_name,email,employee_code,designation,team_id,profile_photo_path',
                    'user.team:id,name'
                ])->get()->keyBy('hubstaff_user_id');

                // 2. Discovered members directory from Hubstaff
                $discoveredMembers = $hsService->getMembersWithUsers()['users'] ?? [];
                $discoveredMap = collect($discoveredMembers)->keyBy('hubstaff_user_id');

                // 3. Portal users by email and full name
                $allActiveUsers = \App\Models\User::where('status', 'Active')
                    ->with('team:id,name')
                    ->select('id', 'first_name', 'last_name', 'email', 'employee_code', 'designation', 'team_id', 'profile_photo_path')
                    ->get();
                $userByEmailMap = $allActiveUsers->keyBy(fn($u) => strtolower(trim($u->email)));
                $userByNameMap = $allActiveUsers->keyBy(fn($u) => strtolower(trim("{$u->first_name} {$u->last_name}")));

                foreach ($rawActivities as $act) {
                    if ((string) ($act['project_id'] ?? '') === $hubstaffProjectId) {
                        // Activity applies to keyboard/mouse-tracked time only, as in Hubstaff.
                        [$sec, $actPct, $basis] = \App\Services\WorkTimeStats::activityOf($act);

                        $projectTrackedSeconds += $sec;
                        $projectActivitySum += ($actPct * $basis);
                        $projectActivitySeconds += $basis;

                        $hsUid = (string) ($act['user_id'] ?? '');
                        if (!isset($memberTracked[$hsUid])) {
                            $matchedUser = $userLinks->get($hsUid)?->user;
                            $discInfo = $discoveredMap->get($hsUid);

                            if (!$matchedUser && $discInfo) {
                                $dEmail = strtolower(trim($discInfo['email'] ?? ''));
                                if (!empty($dEmail) && $userByEmailMap->has($dEmail)) {
                                    $matchedUser = $userByEmailMap->get($dEmail);
                                } else {
                                    $dName = strtolower(trim($discInfo['name'] ?? ''));
                                    if (!empty($dName) && $userByNameMap->has($dName)) {
                                        $matchedUser = $userByNameMap->get($dName);
                                    }
                                }
                            }

                            $displayName = $matchedUser
                                ? "{$matchedUser->first_name} {$matchedUser->last_name}"
                                : ($discInfo['name'] ?? "Hubstaff User #{$hsUid}");

                            $designation = $matchedUser?->designation ?? ($matchedUser ? 'Team Member' : 'Hubstaff Member');
                            $employeeCode = $matchedUser?->employee_code ?? null;
                            $teamName = $matchedUser?->team?->name ?? null;

                            $memberTracked[$hsUid] = [
                                'hubstaff_user_id' => $hsUid,
                                'user_id' => $matchedUser?->id,
                                'name' => $displayName,
                                'email' => $matchedUser?->email ?? ($discInfo['email'] ?? null),
                                'employee_code' => $employeeCode,
                                'designation' => $designation,
                                'team_name' => $teamName,
                                'is_linked' => $matchedUser !== null,
                                'profile_photo_path' => $matchedUser?->profile_photo_path ?? null,
                                'tracked_seconds' => 0,
                                'activity_weighted_sum' => 0,
                                'activity_seconds' => 0,
                            ];
                        }
                        $memberTracked[$hsUid]['tracked_seconds'] += $sec;
                        $memberTracked[$hsUid]['activity_weighted_sum'] += ($actPct * $basis);
                        $memberTracked[$hsUid]['activity_seconds'] += $basis;
                    }
                }

                $membersFormatted = [];
                foreach ($memberTracked as $m) {
                    $mSec = $m['tracked_seconds'];
                    $avgPct = $m['activity_seconds'] > 0 ? (int) round($m['activity_weighted_sum'] / $m['activity_seconds']) : 0;
                    $fmt = floor($mSec / 3600) . 'h ' . str_pad((string) floor(($mSec % 3600) / 60), 2, '0', STR_PAD_LEFT) . 'm';
                    $membersFormatted[] = [
                        'hubstaff_user_id' => $m['hubstaff_user_id'],
                        'user_id' => $m['user_id'],
                        'name' => $m['name'],
                        'email' => $m['email'],
                        'employee_code' => $m['employee_code'],
                        'designation' => $m['designation'],
                        'team_name' => $m['team_name'],
                        'is_linked' => $m['is_linked'],
                        'profile_photo_path' => $m['profile_photo_path'],
                        'tracked_seconds' => $mSec,
                        'tracked_formatted' => $fmt,
                        'activity_percentage' => $avgPct,
                    ];
                }
                usort($membersFormatted, fn($a, $b) => $b['tracked_seconds'] <=> $a['tracked_seconds']);

                $hubstaffProjectData = [
                    'hubstaff_project_id' => $hubstaffProjectId,
                    'total_tracked_seconds' => $projectTrackedSeconds,
                    'total_tracked_formatted' => floor($projectTrackedSeconds / 3600) . 'h ' . str_pad((string) floor(($projectTrackedSeconds % 3600) / 60), 2, '0', STR_PAD_LEFT) . 'm',
                    'avg_activity_percentage' => $projectActivitySeconds > 0 ? (int) round($projectActivitySum / $projectActivitySeconds) : 0,
                    'members' => $membersFormatted,
                ];
                $hubstaffMembersList = $membersFormatted;
            }
        } catch (\Throwable $e) {
            \Illuminate\Support\Facades\Log::warning('Hubstaff status details fetch exception', ['error' => $e->getMessage()]);
        }

        // Subphase analytics
        $subPhasesList = \App\Models\ProjectSubPhase::availableForTeam($project->team_id)
            ->orderBy('display_order', 'asc')
            ->get();

        $taskSubPhaseIds = $project->tasks->pluck('sub_phase_id')->filter()->unique();
        $missingIds = $taskSubPhaseIds->diff($subPhasesList->pluck('id'));
        if ($missingIds->isNotEmpty()) {
            $extraSubPhases = \App\Models\ProjectSubPhase::whereIn('id', $missingIds)->orderBy('display_order', 'asc')->get();
            $subPhasesList = $subPhasesList->concat($extraSubPhases);
        }

        $subPhasesAnalytics = [];
        foreach ($subPhasesList as $sp) {
            $phaseTasks = $project->tasks->where('sub_phase_id', $sp->id);
            $total = $phaseTasks->count();
            $completed = $phaseTasks->where('status', 'Completed')->count();
            $inProgress = $phaseTasks->whereIn('status', ['In Progress', 'Being Developed', 'Ready for QA', 'Assigned to QA'])->count();
            $forecast = $phaseTasks->where('status', 'Forecast')->count();

            if ($total > 0 || $sp->team_id === $project->team_id) {
                $subPhasesAnalytics[] = [
                    'id' => $sp->id,
                    'name' => $sp->name,
                    'order' => $sp->display_order,
                    'status' => $total > 0 && $completed === $total ? 'Completed' : ($inProgress > 0 ? 'In Progress' : 'Pending'),
                    'total_tasks' => $total,
                    'completed_tasks' => $completed,
                    'in_progress_tasks' => $inProgress,
                    'forecast_tasks' => $forecast,
                    'progress_percentage' => $total > 0 ? (int) round(($completed / $total) * 100) : 0,
                ];
            }
        }

        // Tasks with deviations & after-live tasks
        $deviations = [];
        $afterLiveTasks = [];
        $liveDate = $project->live_date ? \Carbon\Carbon::parse($project->live_date)->startOfDay() : null;

        foreach ($project->tasks as $t) {
            if ($t->deviation && abs((float) $t->deviation) > 0) {
                $deviations[] = [
                    'id' => $t->id,
                    'title' => $t->title,
                    'status' => $t->status,
                    'allotted_days' => $t->allotted_days,
                    'time_taken' => $t->time_taken,
                    'days_taken' => $t->days_taken,
                    'deviation' => $t->deviation,
                    'deviation_reason' => $t->deviation_reason,
                    'sub_phase_name' => $t->subPhase?->name ?? 'General',
                ];
            }

            if ($liveDate && $t->created_at && \Carbon\Carbon::parse($t->created_at)->gte($liveDate)) {
                $afterLiveTasks[] = $t;
            }
        }

        $totalMembersCount = count($hubstaffMembersList) > 0 ? count($hubstaffMembersList) : $project->members->count();

        $this->flagCanMakeLive($user, [$project]);

        return response()->json([
            'data' => [
                'project' => $project,
                'sub_phases_analytics' => $subPhasesAnalytics,
                'hubstaff_analytics' => $hubstaffProjectData,
                'deviations' => $deviations,
                'after_live_tasks' => $afterLiveTasks,
                'stats' => [
                    'total_tasks' => $project->tasks->count(),
                    'completed_tasks' => $project->tasks->where('status', 'Completed')->count(),
                    'active_tasks' => $project->tasks->whereNotIn('status', ['Completed', 'Rejected', 'Cancelled', 'Forecast'])->count(),
                    'forecast_tasks' => $project->tasks->where('status', 'Forecast')->count(),
                    'overdue_tasks' => $project->tasks->filter(fn($t) => $t->due_date && $t->due_date < now()->toDateString() && !in_array($t->status, ['Completed', 'Rejected', 'Cancelled']))->count(),
                    'total_members' => $totalMembersCount,
                ]
            ]
        ]);
    }
}
