<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\CustomTeamPermission;
use App\Models\ProjectTask;
use App\Models\SystemSetting;
use App\Models\Team;
use App\Models\User;
use App\Services\WorkTimeStats;
use Carbon\Carbon;
use Illuminate\Http\Request;

/**
 * Employee progress report card for a period (week, month, quarter, year or any range).
 *
 * Who may generate: Super Admin and anyone granted `progress_report_any` (any employee);
 * a Team Lead only for members of the teams they lead.
 *
 * Scores are 0-100 and the overall score is the plain average of the scores that apply.
 * A score with nothing to judge (no tasks due, no Hubstaff account, no full office days) is
 * null and left out of the average, so it never pulls anyone down.
 */
class ProgressReportController extends Controller
{
    private const SETTING_KEY = 'hubstaff_min_activity';
    private const DEFAULT_MIN_ACTIVITY = 65;
    private const FLOOR_MINUTES = 480;

    public function __construct(private WorkTimeStats $stats)
    {
    }

    /** People the current user may generate a report for. */
    public function people(Request $request)
    {
        $query = $this->allowedPeople($request->user());
        if ($query === null) {
            return response()->json(['message' => 'You cannot generate progress reports.'], 403);
        }

        return response()->json([
            'people' => $query->with('team:id,name')->orderBy('first_name')
                ->get(['id', 'first_name', 'last_name', 'employee_code', 'designation', 'team_id'])
                ->map(fn ($u) => [
                    'id' => $u->id,
                    'name' => trim("{$u->first_name} {$u->last_name}"),
                    'employee_code' => $u->employee_code,
                    'designation' => $u->designation,
                    'team' => $u->team?->name,
                ]),
            'can_edit_thresholds' => $this->isSuperAdmin($request->user()),
        ]);
    }

    public function show(Request $request)
    {
        $data = $request->validate([
            'user_id' => 'required|integer',
            'start_date' => 'required|date',
            'end_date' => 'required|date|after_or_equal:start_date',
        ]);
        $start = Carbon::parse($data['start_date'])->toDateString();
        $end = Carbon::parse($data['end_date'])->toDateString();
        if (Carbon::parse($start)->diffInDays(Carbon::parse($end)) > 366) {
            return response()->json(['message' => 'Choose a range of at most one year.'], 422);
        }

        $query = $this->allowedPeople($request->user());
        $target = $query?->whereKey($data['user_id'])->with('team:id,name')->first();
        if (!$target) {
            return response()->json(['message' => 'You cannot generate a report for this employee.'], 403);
        }

        $today = Carbon::now('Asia/Kolkata')->toDateString();
        // Days before today are complete; today is still in progress.
        $lastFullDay = min($end, Carbon::parse($today)->subDay()->toDateString());

        $tasks = $this->taskFigures($target, $start, $end, $today);
        $days = $this->attendanceDays($target, $start, $end);
        $attendance = $this->attendanceFigures($days, $lastFullDay);
        $floor = $this->floorFigures($days, $lastFullDay);
        $threshold = $this->thresholdFor($target->team_id);
        $hubstaff = $this->hubstaffFigures($target, $days, $start, $lastFullDay, $threshold);
        $badges = $this->badgeFigures($target, $start, $end, $today, $hubstaff['has_hubstaff']);

        $scores = [
            'task_completion' => $tasks['completion_score'],
            'overdue' => $tasks['on_time_score'],
            'attendance' => $attendance['score'],
            'floor_time' => $floor['score'],
            'hubstaff' => $hubstaff['score'],
            'badges' => $badges['score'],
        ];
        $applied = array_filter($scores, fn ($v) => $v !== null);
        $overall = $applied ? round(array_sum($applied) / count($applied), 1) : null;

        return response()->json([
            'employee' => [
                'id' => $target->id,
                'name' => trim("{$target->first_name} {$target->last_name}"),
                'employee_code' => $target->employee_code,
                'designation' => $target->designation,
                'team' => $target->team?->name,
                'joining_date' => $target->joining_date,
            ],
            'period' => ['start_date' => $start, 'end_date' => $end],
            'generated_at' => Carbon::now('Asia/Kolkata')->toIso8601String(),
            'generated_by' => trim("{$request->user()->first_name} {$request->user()->last_name}"),
            'overall' => ['score' => $overall, 'rating' => $this->rating($overall)],
            'scores' => $scores,
            'tasks' => $tasks,
            'attendance' => $attendance,
            'floor_time' => $floor,
            'hubstaff' => $hubstaff,
            'badges' => $badges,
        ]);
    }

    /** Hubstaff minimum activity per team (Super Admin). */
    public function thresholds(Request $request)
    {
        if (!$this->isSuperAdmin($request->user())) {
            return response()->json(['message' => 'Super Admin only.'], 403);
        }
        $saved = $this->savedThresholds();

        return response()->json([
            'default' => $saved['default'],
            'teams' => Team::orderBy('name')->get(['id', 'name'])->map(fn ($t) => [
                'id' => $t->id,
                'name' => $t->name,
                'min_activity' => $saved['teams'][(string) $t->id] ?? null,
            ]),
        ]);
    }

    public function saveThresholds(Request $request)
    {
        if (!$this->isSuperAdmin($request->user())) {
            return response()->json(['message' => 'Super Admin only.'], 403);
        }
        $data = $request->validate([
            'default' => 'required|integer|min:0|max:100',
            'teams' => 'array',
            'teams.*.id' => 'required|integer|exists:teams,id',
            'teams.*.min_activity' => 'nullable|integer|min:0|max:100',
        ]);
        $teams = [];
        foreach ($data['teams'] ?? [] as $row) {
            if ($row['min_activity'] !== null) {
                $teams[(string) $row['id']] = (int) $row['min_activity'];
            }
        }
        SystemSetting::updateOrCreate(['key' => self::SETTING_KEY], [
            'value' => json_encode(['default' => (int) $data['default'], 'teams' => $teams]),
        ]);

        return response()->json(['message' => 'Hubstaff minimum activity saved.']);
    }

    // ── Access ──────────────────────────────────────────────────────────────

    private function isSuperAdmin(User $user): bool
    {
        return $user->hasRole('Super Admin') || strtolower($user->role ?? '') === 'super admin';
    }

    /** Query of people the user may report on, or null when they may not use the report at all. */
    private function allowedPeople(User $user)
    {
        $query = User::where('status', 'Active');
        if ($this->isSuperAdmin($user) || CustomTeamPermission::userHasPermission($user, 'progress_report_any')) {
            return $query;
        }
        $ledTeamIds = $user->watchedTeamIds();
        if (!$ledTeamIds) {
            return null;
        }

        return $query->whereIn('team_id', $ledTeamIds)->where('id', '!=', $user->id);
    }

    // ── Tasks ───────────────────────────────────────────────────────────────

    /** Tasks due in the period: how many were finished, and how many were finished late or are still open past due. */
    private function taskFigures(User $target, string $start, string $end, string $today): array
    {
        $tasks = ProjectTask::whereHas('taskAssignees', fn ($q) => $q->where('user_id', $target->id))
            ->whereNotIn('status', ['Rejected', 'Forecast'])
            ->whereDate('due_date', '>=', $start)
            ->whereDate('due_date', '<=', $end)
            ->get(['id', 'status', 'due_date', 'actual_completion_date', 'updated_at']);

        $completed = 0;
        $completedLate = 0;
        $openOverdue = 0;
        $open = 0;
        foreach ($tasks as $t) {
            $due = Carbon::parse($t->due_date)->toDateString();
            if ($t->status === 'Completed') {
                $completed++;
                $doneAt = $t->actual_completion_date ?: $t->updated_at;
                if ($doneAt && Carbon::parse($doneAt)->setTimezone('Asia/Kolkata')->toDateString() > $due) {
                    $completedLate++;
                }
            } elseif ($due < $today) {
                $openOverdue++;
            } else {
                $open++;
            }
        }
        $total = $tasks->count();
        // Tasks still open and not yet due are not judged for completion.
        $judged = $total - $open;

        return [
            'total_due' => $total,
            'completed' => $completed,
            'completed_on_time' => $completed - $completedLate,
            'completed_with_overdue' => $completedLate,
            'open_overdue' => $openOverdue,
            'open_not_yet_due' => $open,
            'completion_score' => $judged > 0 ? round(100 * $completed / $judged, 1) : null,
            'on_time_score' => $judged > 0 ? round(100 * ($judged - $completedLate - $openOverdue) / $judged, 1) : null,
        ];
    }

    // ── Attendance (reuses the attendance summary so the figures match the attendance pages) ──

    private function attendanceDays(User $target, string $start, string $end): array
    {
        return $this->stats->attendanceDays($target, $start, $end);
    }

    private function attendanceFigures(array $days, string $lastFullDay): array
    {
        $c = ['present' => 0, 'wfh' => 0, 'half_day' => 0, 'leave' => 0, 'absent' => 0, 'late' => 0];
        $lateDates = [];
        foreach ($days as $d) {
            if ($d['date'] > $lastFullDay) {
                continue;
            }
            // Leave without approval counts against the person ('absent'), approved leave does not.
            match ($d['status'] === 'L' && !empty($d['unapproved']) ? 'A' : $d['status']) {
                'P' => $c['present']++,
                'W' => $c['wfh']++,
                'H' => $c['half_day']++,
                'L' => $c['leave']++,
                'A' => $c['absent']++,
                default => null,
            };
            if (!empty($d['is_late'])) {
                $c['late']++;
                $lateDates[] = $d['date'];
            }
        }
        // Approved leave is not counted against the person; only unexplained absence is.
        $expected = $c['present'] + $c['wfh'] + $c['half_day'] + $c['absent'];

        return $c + [
            'working_days' => $expected + $c['leave'],
            'late_dates' => $lateDates,
            'score' => $expected > 0 ? round(100 * ($expected - $c['absent']) / $expected, 1) : null,
        ];
    }

    /** Full office days (present, not WFH, not half day) judged against 8 hours of floor time. */
    private function floorFigures(array $days, string $lastFullDay): array
    {
        $judged = 0;
        $short = [];
        $minutes = 0;
        foreach ($days as $d) {
            if ($d['date'] > $lastFullDay || $d['status'] !== 'P' || $d['total_working_minutes'] === null) {
                continue;
            }
            $judged++;
            $m = (int) $d['total_working_minutes'];
            $minutes += $m;
            if ($m < self::FLOOR_MINUTES) {
                $short[] = ['date' => $d['date'], 'minutes' => $m];
            }
        }

        return [
            'days_judged' => $judged,
            'days_met' => $judged - count($short),
            'days_short' => count($short),
            'short_days' => $short,
            'average_minutes' => $judged ? (int) round($minutes / $judged) : null,
            'score' => $judged ? round(100 * ($judged - count($short)) / $judged, 1) : null,
        ];
    }

    // ── Hubstaff ────────────────────────────────────────────────────────────

    private function savedThresholds(): array
    {
        $raw = json_decode((string) SystemSetting::where('key', self::SETTING_KEY)->value('value'), true) ?: [];

        return [
            'default' => (int) ($raw['default'] ?? self::DEFAULT_MIN_ACTIVITY),
            'teams' => (array) ($raw['teams'] ?? []),
        ];
    }

    private function thresholdFor(?int $teamId): int
    {
        $saved = $this->savedThresholds();

        return (int) ($saved['teams'][(string) $teamId] ?? $saved['default']);
    }

    /** Present days (office or WFH) judged against the team's minimum activity; a present day with no tracking is a miss. */
    private function hubstaffFigures(User $target, array $days, string $start, string $lastFullDay, int $threshold): array
    {
        $base = ['has_hubstaff' => false, 'min_activity' => $threshold, 'days_judged' => 0, 'days_met' => 0, 'days_below' => 0, 'days_untracked' => 0, 'below_days' => [], 'average_activity' => null, 'score' => null, 'note' => null];
        $hsId = $this->stats->hubstaffIdFor($target);
        if (!$hsId) {
            $base['note'] = 'No Hubstaff account: not counted in the overall score.';

            return $base;
        }
        $base['has_hubstaff'] = true;
        if ($lastFullDay < $start) {
            return $base;
        }

        $all = $this->stats->hubstaffPerDay($start, $lastFullDay);
        if ($all === null) {
            $base['note'] = 'Hubstaff is not reachable right now: not counted in the overall score.';

            return $base;
        }
        $perDay = $all[$hsId] ?? [];

        $totalSec = 0;
        $totalWeighted = 0;
        foreach ($days as $d) {
            if ($d['date'] > $lastFullDay || !in_array($d['status'], ['P', 'W'], true)) {
                continue;
            }
            $base['days_judged']++;
            // Activity is averaged over keyboard/mouse-tracked time only, as Hubstaff does.
            $sec = $perDay[$d['date']]['basis'] ?? 0;
            if ($sec <= 0) {
                $base['days_untracked']++;
                $base['below_days'][] = ['date' => $d['date'], 'activity' => null];
                continue;
            }
            $pct = round($perDay[$d['date']]['weighted'] / $sec, 1);
            $totalSec += $sec;
            $totalWeighted += $pct * $sec;
            if ($pct >= $threshold) {
                $base['days_met']++;
            } else {
                $base['days_below']++;
                $base['below_days'][] = ['date' => $d['date'], 'activity' => $pct];
            }
        }
        $base['average_activity'] = $totalSec ? round($totalWeighted / $totalSec, 1) : null;
        $base['score'] = $base['days_judged'] ? round(100 * $base['days_met'] / $base['days_judged'], 1) : null;

        return $base;
    }

    /**
     * Badges earned against badges that could have been earned: two per finished week (Mon-Fri) and two per
     * finished month lying wholly inside the range. Every badge needs Hubstaff, so without it there is no score.
     */
    private function badgeFigures(User $target, string $start, string $end, string $today, bool $hasHubstaff): array
    {
        $earned = \App\Models\EmployeeBadge::where('user_id', $target->id)
            ->whereDate('period_start', '>=', $start)->whereDate('period_end', '<=', $end)
            ->orderBy('period_start')->get(['badge', 'period_start', 'period_end']);
        $possible = 0;
        foreach (['week', 'month'] as $period) {
            [$ps, $pe] = \App\Services\BadgeService::periodBounds($period, Carbon::parse($start));
            if ($ps->toDateString() < $start) {
                $ps = $period === 'week' ? $ps->addWeek() : $ps->addMonthNoOverflow();
            }
            while (true) {
                [$ps, $pe] = \App\Services\BadgeService::periodBounds($period, $ps);
                if ($pe->toDateString() > $end || $pe->toDateString() >= $today) {
                    break;
                }
                $possible += 2;
                $ps = $period === 'week' ? $ps->copy()->addWeek() : $pe->copy()->addDay();
            }
        }
        $count = $earned->count();

        return [
            'earned' => $earned->map(fn ($b) => [
                'badge' => $b->badge,
                'name' => \App\Models\EmployeeBadge::BADGES[$b->badge]['name'] ?? $b->badge,
                'icon' => \App\Models\EmployeeBadge::BADGES[$b->badge]['icon'] ?? '',
                'period_start' => $b->period_start->toDateString(),
                'period_end' => $b->period_end->toDateString(),
            ])->values(),
            'count' => $count,
            'possible' => $possible,
            'score' => $hasHubstaff && $possible > 0 ? round(min(100, 100 * $count / $possible), 1) : null,
            'note' => !$hasHubstaff ? 'No Hubstaff account: badges need Hubstaff, so they are not counted.'
                : ($possible === 0 ? 'No full week or month in this range: not counted.' : null),
        ];
    }

    private function rating(?float $score): ?string
    {
        return match (true) {
            $score === null => null,
            $score >= 90 => 'Outstanding',
            $score >= 75 => 'Good',
            $score >= 60 => 'Satisfactory',
            default => 'Needs improvement',
        };
    }
}
