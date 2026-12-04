<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Api\Pmo\BudgetWatchController;
use App\Http\Controllers\Controller;
use App\Models\Project;
use App\Models\ProjectTask;
use App\Models\ProjectTaskComment;
use App\Services\ProjectManagement\ProjectAuthorizationService;
use App\Support\Access;
use Carbon\Carbon;
use Illuminate\Http\Request;

/**
 * One-screen project dashboard: progress, stages, launch date, budget (person-days), risks, overdue and upcoming
 * tasks, average handle time per person and a recent-activity log. Read only; everything is derived from pm_tasks,
 * the PMO budget allocations and task comments.
 */
class ProjectDashboardController extends Controller
{
    /** Task statuses grouped into the four stages shown on the dashboard. */
    public const STAGES = [
        'Planning' => ['Yet to Start', 'Forecast'],
        'Development' => ['Being Developed', 'In Progress'],
        'Testing' => ['Ready for QA', 'Assigned to QA'],
        'Done' => ['Completed'],
    ];

    /** Left out of progress maths: not part of the live plan. */
    private const EXCLUDED = ['On Hold', 'Rejected', 'Cancelled'];

    public function __construct(private readonly ProjectAuthorizationService $auth) {}

    public function show(Request $request, Project $project)
    {
        $user = $request->user();
        if (! $this->auth->canViewProject($user, $project)) {
            return response()->json(['message' => 'Unauthorized.'], 403);
        }

        $today = Carbon::today();
        $tasks = ProjectTask::where('project_id', $project->id)
            ->with(['assignees:id,first_name,last_name'])
            ->get(['id', 'title', 'status', 'priority', 'start_date', 'due_date', 'actual_start_date', 'actual_completion_date', 'activity_percentage', 'days_taken', 'updated_at']);

        $planned = $tasks->reject(fn ($t) => in_array($t->status, self::EXCLUDED, true));
        $total = $planned->count();
        $done = $planned->where('status', 'Completed')->count();

        $names = fn ($t) => $t->assignees->map(fn ($u) => trim($u->first_name . ' ' . $u->last_name))->filter()->values()->all();
        $open = $planned->where('status', '!=', 'Completed')->filter(fn ($t) => $t->due_date);
        $daysLate = fn ($t) => (int) $t->due_date->diffInDays($today);

        // Stages: "passed" = tasks that have moved beyond the stage, so a stage with nothing left in it reads 100%.
        $order = array_keys(self::STAGES);
        $stages = [];
        foreach ($order as $i => $stage) {
            $inStage = $planned->whereIn('status', self::STAGES[$stage])->count();
            $beyond = $planned->filter(fn ($t) => $this->stageIndex($t->status, $order) > $i)->count();
            $percent = $total ? round(100 * ($stage === 'Done' ? $done : $beyond) / $total) : 0;
            $stages[] = ['name' => $stage, 'tasks' => $inStage, 'percent' => $percent, 'state' => $total === 0 ? 'Waiting' : ($percent >= 100 ? 'Completed' : ($inStage > 0 ? 'In progress' : 'Waiting'))];
        }

        $overdue = $open->filter(fn ($t) => $t->due_date->lt($today))->sortByDesc($daysLate)->values();
        $high = $overdue->whereIn('priority', ['High', 'Critical'])->count();
        $medium = $overdue->count() - $high;

        $budget = null;
        if (Access::can('pmo_budget_views', $user)) {
            $budget = app(BudgetWatchController::class)->forProject($project);
        }

        $end = $project->expected_end_date;

        return response()->json(['data' => [
            'progress' => ['percent' => $total ? round(100 * $done / $total) : 0, 'done' => $done, 'total' => $total, 'excluded' => $tasks->count() - $total],
            'stages' => $stages,
            'launch' => [
                'date' => $end?->toDateString(),
                'days_left' => $end ? (int) $today->diffInDays($end, false) : null,
                'is_live' => (bool) $project->is_live,
                'live_date' => $project->live_date?->toDateString(),
            ],
            'summary' => [
                'start_date' => $project->start_date?->toDateString(),
                'end_date' => $end?->toDateString(),
                'leader' => $project->coordinator ? trim($project->coordinator->first_name . ' ' . $project->coordinator->last_name) : null,
                'status' => $project->status,
                'team' => $project->team?->name,
            ],
            'budget' => $budget,
            'risks' => ['overdue_high' => $high, 'overdue_medium' => $medium, 'over_budget_percent' => $budget && $budget['used'] > $budget['budget'] ? round(100 * ($budget['used'] - $budget['budget']) / $budget['budget'], 1) : null],
            'overdue' => $overdue->take(6)->map(fn ($t) => ['id' => $t->id, 'title' => $t->title, 'due_date' => $t->due_date->toDateString(), 'days_late' => $daysLate($t), 'priority' => $t->priority, 'assignees' => $names($t)])->values(),
            'upcoming' => $open->filter(fn ($t) => $t->due_date->gte($today))->sortBy('due_date')->take(6)->map(fn ($t) => ['id' => $t->id, 'title' => $t->title, 'due_date' => $t->due_date->toDateString(), 'workload' => (float) $t->activity_percentage, 'assignees' => $names($t)])->values(),
            'handle_time' => $this->handleTime($planned),
            'log' => $this->log($project, $tasks),
        ]]);
    }

    private function stageIndex(string $status, array $order): int
    {
        foreach ($order as $i => $stage) {
            if (in_array($status, self::STAGES[$stage], true)) {
                return $i;
            }
        }

        return 0;
    }

    /** Average calendar days from actual start (or planned start) to completion, per person, for completed tasks. */
    private function handleTime($planned): array
    {
        $by = [];
        foreach ($planned->where('status', 'Completed') as $t) {
            $from = $t->actual_start_date ?? $t->start_date;
            $to = $t->actual_completion_date;
            if (! $from || ! $to || $to->lt($from)) {
                continue;
            }
            foreach ($t->assignees as $u) {
                $by[trim($u->first_name . ' ' . $u->last_name)][] = (int) $from->diffInDays($to) + 1;
            }
        }
        $rows = [];
        foreach ($by as $name => $days) {
            $rows[] = ['name' => $name, 'days' => round(array_sum($days) / count($days), 1), 'tasks' => count($days)];
        }
        usort($rows, fn ($a, $b) => $b['tasks'] <=> $a['tasks']);

        return array_slice($rows, 0, 8);
    }

    /** Latest comments and completed tasks, newest first. */
    private function log(Project $project, $tasks): array
    {
        $titles = $tasks->pluck('title', 'id');
        $items = ProjectTaskComment::whereIn('task_id', $tasks->pluck('id'))->with('user:id,first_name,last_name')->latest()->limit(8)->get()
            ->map(fn ($c) => ['type' => 'comment', 'at' => $c->created_at, 'who' => $c->user ? trim($c->user->first_name . ' ' . $c->user->last_name) : 'Someone', 'task_id' => $c->task_id, 'task' => $titles[$c->task_id] ?? 'a task', 'text' => mb_strimwidth((string) $c->comment, 0, 120, '…')]);
        $finished = $tasks->where('status', 'Completed')->sortByDesc('updated_at')->take(8)
            ->map(fn ($t) => ['type' => 'finished', 'at' => $t->updated_at, 'who' => $t->assignees->first() ? trim($t->assignees->first()->first_name . ' ' . $t->assignees->first()->last_name) : null, 'task_id' => $t->id, 'task' => $t->title, 'text' => null]);

        return $items->concat($finished)->sortByDesc('at')->take(10)->map(fn ($i) => ['at' => $i['at']?->toIso8601String()] + $i)->values()->all();
    }
}
