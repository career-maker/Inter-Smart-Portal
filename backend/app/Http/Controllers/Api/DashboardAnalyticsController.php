<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Attendance;
use App\Models\BiometricEvent;
use App\Models\Holiday;
use App\Models\LeaveRequest;
use App\Models\User;
use App\Models\WorkingDaysOverride;
use Carbon\Carbon;
use Illuminate\Support\Facades\Cache;

/**
 * Figures for the four Analytics Bento cards on the Super Admin dashboard: people present per working day, first and last
 * punch by hour, days present by department, and approved leave days by month. Averages and weeks end yesterday, because
 * today is still filling up.
 */
class DashboardAnalyticsController extends Controller
{
    public function __invoke()
    {
        $today = Carbon::today('Asia/Kolkata');

        return response()->json(Cache::remember('dashboard-analytics:' . $today->toDateString(), 600, fn () => $this->build($today)));
    }

    private function build(Carbon $today): array
    {
        $ago = fn (int $days) => $today->copy()->subDays($days)->toDateString();
        $todayStr = $today->toDateString();

        // [date][user id] => [first punch hour, last punch hour or null]
        $present = [];
        BiometricEvent::whereNotNull('user_id')
            ->whereBetween('local_punch_time', [$ago(60) . ' 00:00:00', $todayStr . ' 23:59:59'])
            ->selectRaw('user_id, DATE(local_punch_time) as punch_date, MIN(local_punch_time) as first_punch, MAX(local_punch_time) as last_punch')
            ->groupByRaw('user_id, DATE(local_punch_time)')
            ->toBase()->get()
            ->each(function ($r) use (&$present) {
                $present[$r->punch_date][$r->user_id] = [
                    (int) substr($r->first_punch, 11, 2),
                    $r->last_punch > $r->first_punch ? (int) substr($r->last_punch, 11, 2) : null,
                ];
            });
        // Portal check-ins without a door punch count as present, as they do on the dashboard's own figure.
        Attendance::whereBetween('date', [$ago(60), $todayStr])->whereNotNull('check_in_time')
            ->toBase()->get(['user_id', 'date'])
            ->each(function ($r) use (&$present) {
                $present[substr($r->date, 0, 10)][$r->user_id] ??= [null, null];
            });
        // So do approved client meetings.
        \App\Models\ClientMeeting::where('status', 'Approved')->whereBetween('date', [$ago(60), $ago(1)])
            ->get(['user_id', 'date'])->each(function ($m) use (&$present) {
                $present[$m->date->toDateString()][$m->user_id] ??= [null, null];
            });
        foreach (\App\Services\ClientMeetingService::startedToday() as $id) {
            $present[$todayStr][$id] ??= [null, null];
        }

        $dates = fn ($rows) => $rows->map(fn ($d) => Carbon::parse($d)->toDateString())->flip();
        $holidays = $dates(Holiday::whereBetween('date', [$ago(60), $todayStr])->pluck('date'));
        $overrides = $dates(WorkingDaysOverride::whereBetween('date', [$ago(60), $todayStr])->pluck('date'));
        $isWorking = fn (string $d) => ! $holidays->has($d) && (! Carbon::parse($d)->isWeekend() || $overrides->has($d));

        // Working days from $from to $to days ago, oldest first
        $series = function (int $from, int $to) use ($ago, $isWorking, $present) {
            $out = [];
            for ($i = $from; $i >= $to; $i--) {
                if ($isWorking($ago($i))) {
                    $out[] = ['date' => $ago($i), 'value' => count($present[$ago($i)] ?? [])];
                }
            }

            return $out;
        };
        $average = fn (array $rows) => $rows ? array_sum(array_column($rows, 'value')) / count($rows) : 0;
        $month = $series(30, 1);

        $weeks = [];
        for ($w = 0; $w < 4; $w++) {
            $in = $out = array_fill(0, 24, 0);
            for ($i = $w * 7 + 1; $i <= $w * 7 + 7; $i++) {
                foreach ($present[$ago($i)] ?? [] as [$first, $last]) {
                    if ($first !== null) {
                        $in[$first]++;
                    }
                    if ($last !== null) {
                        $out[$last]++;
                    }
                }
            }
            $weeks[] = ['in' => $in, 'out' => $out];
        }

        // Person-days present from $from to $to days ago, by department
        $users = User::with('team:id,name')->get(['id', 'team_id', 'status']);
        $teamOf = $users->mapWithKeys(fn ($u) => [$u->id => $u->team->name ?? 'No department']);
        $headcount = $users->where('status', 'Active')->countBy(fn ($u) => $teamOf[$u->id]);
        $byTeam = function (int $from, int $to) use ($ago, $present, $teamOf) {
            $sum = [];
            for ($i = $from; $i >= $to; $i--) {
                foreach (array_keys($present[$ago($i)] ?? []) as $userId) {
                    $team = $teamOf[$userId] ?? 'No department';
                    $sum[$team] = ($sum[$team] ?? 0) + 1;
                }
            }

            return $sum;
        };
        $day = $byTeam(0, 0);
        $week = $byTeam(7, 1);
        $thirty = $byTeam(30, 1);
        $lastWorking = 1;
        while ($lastWorking < 30 && ! $isWorking($ago($lastWorking))) {
            $lastWorking++;
        }
        $teams = collect($thirty + $week + $day)->keys()->map(function ($name) use ($day, $week, $thirty, $headcount, $month) {
            $possible = ($headcount[$name] ?? 0) * count($month);

            return [
                'name' => $name,
                'people' => $headcount[$name] ?? 0,
                'rate' => $possible ? min(100, (int) round(($thirty[$name] ?? 0) / $possible * 100)) : 0,
                'values' => [$day[$name] ?? 0, $week[$name] ?? 0, $thirty[$name] ?? 0],
            ];
        })->sortByDesc(fn ($t) => $t['values'][2])->values();

        // Approved leave days by the month the leave starts in; WFH types are not leave
        $years = [];
        foreach ([$today->year, $today->year - 1] as $year) {
            $months = array_fill(0, 12, 0.0);
            $casual = $sick = 0.0;
            $leaves = LeaveRequest::with('leaveType:id,name')->where('status', 'Approved')
                ->whereBetween('start_date', ["$year-01-01", "$year-12-31"])
                ->get(['id', 'leave_type_id', 'start_date', 'days', 'actual_leave_days']);
            foreach ($leaves as $leave) {
                $type = strtolower($leave->leaveType->name ?? '');
                if (str_contains($type, 'wfh') || str_contains($type, 'work from home')) {
                    continue;
                }
                $days = (float) ($leave->actual_leave_days ?? $leave->days ?? 0);
                $months[Carbon::parse($leave->start_date)->month - 1] += $days;
                $casual += str_contains($type, 'casual') ? $days : 0;
                $sick += str_contains($type, 'sick') ? $days : 0;
            }
            if ($year === $today->year || array_sum($months) > 0) {
                $years[] = ['year' => $year, 'months' => $months, 'casual' => $casual, 'sick' => $sick];
            }
        }

        return [
            'daily' => ['average' => round($average($month), 1), 'previous' => round($average($series(60, 31)), 1), 'series' => $month],
            'weeks' => $weeks,
            'departments' => [
                'periods' => [
                    ['total' => array_sum($day), 'previous' => array_sum($byTeam($lastWorking, $lastWorking))],
                    ['total' => array_sum($week), 'previous' => array_sum($byTeam(14, 8))],
                    ['total' => array_sum($thirty), 'previous' => array_sum($byTeam(60, 31))],
                ],
                'teams' => $teams,
            ],
            'leave_years' => $years,
            'month' => $today->month,
        ];
    }
}
