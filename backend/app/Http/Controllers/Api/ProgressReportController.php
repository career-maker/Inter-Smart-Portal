<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\CustomTeamPermission;
use App\Models\ProjectTask;
use App\Models\ProjectUserHubstaffLink;
use App\Models\SystemSetting;
use App\Models\Team;
use App\Models\User;
use App\Services\ProjectManagement\HubstaffService;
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

    public function __construct(private HubstaffService $hubstaff)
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

        $scores = [
            'task_completion' => $tasks['completion_score'],
            'overdue' => $tasks['on_time_score'],
            'attendance' => $attendance['score'],
            'floor_time' => $floor['score'],
            'hubstaff' => $hubstaff['score'],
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
        $ledTeamIds = Team::where('team_lead_id', $user->id)->pluck('id');
        if ($ledTeamIds->isEmpty()) {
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
        $sub = Request::create('/reports/attendance-summary', 'GET', [
            'start_date' => $start, 'end_date' => $end, 'user_id' => $target->id,
        ]);
        // As the employee themself: the summary then returns exactly their row.
        $sub->setUserResolver(fn () => $target);
        $res = app(ReportController::class)->attendanceSummary($sub)->getData(true);

        return $res['data'][0]['daily_status'] ?? [];
    }

    private function attendanceFigures(array $days, string $lastFullDay): array
    {
        $c = ['present' => 0, 'wfh' => 0, 'half_day' => 0, 'leave' => 0, 'absent' => 0, 'late' => 0];
        $lateDates = [];
        foreach ($days as $d) {
            if ($d['date'] > $lastFullDay) {
                continue;
            }
            match ($d['status']) {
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

    /** The person's Hubstaff user id: explicit link first, then the same email or full name in Hubstaff. */
    private function hubstaffIdFor(User $target): ?string
    {
        $linked = ProjectUserHubstaffLink::where('user_id', $target->id)->value('hubstaff_user_id');
        if ($linked) {
            return (string) $linked;
        }
        $email = strtolower(trim((string) $target->email));
        $name = strtolower(trim("{$target->first_name} {$target->last_name}"));
        foreach ($this->hubstaff->getMembersWithUsers()['users'] ?? [] as $m) {
            if (empty($m['hubstaff_user_id'])) {
                continue;
            }
            if (($email && strtolower(trim($m['email'] ?? '')) === $email) || ($name && strtolower(trim($m['name'] ?? '')) === $name)) {
                return (string) $m['hubstaff_user_id'];
            }
        }

        return null;
    }

    /** Present days (office or WFH) judged against the team's minimum activity; a present day with no tracking is a miss. */
    private function hubstaffFigures(User $target, array $days, string $start, string $lastFullDay, int $threshold): array
    {
        $base = ['has_hubstaff' => false, 'min_activity' => $threshold, 'days_judged' => 0, 'days_met' => 0, 'days_below' => 0, 'days_untracked' => 0, 'below_days' => [], 'average_activity' => null, 'score' => null, 'note' => null];
        $hsId = $this->hubstaffIdFor($target);
        if (!$hsId) {
            $base['note'] = 'No Hubstaff account: not counted in the overall score.';

            return $base;
        }
        $base['has_hubstaff'] = true;
        if ($lastFullDay < $start) {
            return $base;
        }

        // Fetched month by month so each call stays small and is cached on its own.
        // ponytail: the Hubstaff API returns every user's rows; a user filter would cut this if annual reports get slow.
        $perDay = [];
        $cursor = Carbon::parse($start)->startOfDay();
        $stop = Carbon::parse($lastFullDay);
        while ($cursor->lte($stop)) {
            $chunkEnd = $cursor->copy()->endOfMonth()->min($stop);
            $res = $this->hubstaff->getDailyActivities($cursor->toDateString(), $chunkEnd->toDateString());
            if (($res['configured'] ?? true) === false) {
                $base['note'] = 'Hubstaff is not reachable right now: not counted in the overall score.';

                return $base;
            }
            foreach ($res['activities'] ?? [] as $act) {
                if ((string) ($act['user_id'] ?? '') !== $hsId) {
                    continue;
                }
                // Same date fallbacks as the Hubstaff analytics: daily rows carry `date`, raw slots only a start time.
                $stamp = $act['starts_at'] ?? $act['time_slot'] ?? null;
                $date = !empty($act['date']) ? substr((string) $act['date'], 0, 10)
                    : ($stamp ? Carbon::parse($stamp)->setTimezone('Asia/Kolkata')->toDateString() : null);
                if (!$date) {
                    continue;
                }
                [$sec, $pct] = $this->activityOf($act);
                $perDay[$date]['sec'] = ($perDay[$date]['sec'] ?? 0) + $sec;
                $perDay[$date]['weighted'] = ($perDay[$date]['weighted'] ?? 0) + $pct * $sec;
            }
            $cursor = $chunkEnd->copy()->addDay()->startOfDay();
        }

        $totalSec = 0;
        $totalWeighted = 0;
        foreach ($days as $d) {
            if ($d['date'] > $lastFullDay || !in_array($d['status'], ['P', 'W'], true)) {
                continue;
            }
            $base['days_judged']++;
            $sec = $perDay[$d['date']]['sec'] ?? 0;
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

    /** Tracked seconds and activity percent of one Hubstaff row (same normalisation as the Hubstaff daily report). */
    private function activityOf(array $act): array
    {
        $tracked = (int) ($act['tracked'] ?? 0) + (int) ($act['manual'] ?? 0);
        if ($tracked === 0) {
            $tracked = (int) ($act['input_tracked'] ?? $act['billable'] ?? 0);
        }
        $raw = (float) ($act['activity'] ?? 0);
        $overall = (float) ($act['overall'] ?? 0);
        if ($raw > 0) {
            $pct = $raw > 100 ? $raw / 100 : ($raw <= 1 ? $raw * 100 : $raw);
        } elseif ($tracked > 0 && $overall > 0) {
            $pct = $overall > $tracked ? 100.0 : ($overall / $tracked) * 100;
        } else {
            $pct = 0.0;
        }

        return [$tracked, $pct];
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
