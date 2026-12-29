<?php

namespace App\Services;

use App\Models\Attendance;
use App\Models\Holiday;
use App\Models\LeaveRequest;
use App\Models\WorkingDaysOverride;
use Carbon\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Cache;

/**
 * Mandatory hours, the same for Hubstaff time and ESSL floor time: 8 hours for every working day
 * (Monday to Friday). A holiday takes its day off, an extra working day adds one, and a person's own
 * approved leave takes off 8 hours (half day: 4).
 */
class WorkTargetService
{
    public const DAY_SECONDS = 8 * 3600;
    private const ACTIVE_DAYS = 45;

    public function __construct(private WorkTimeStats $stats, private BiometricTimelineService $timeline)
    {
    }

    /** Mandatory seconds per person and day: [user_id => ['Y-m-d' => int]]. */
    public function requiredPerDay(Collection $users, string $start, string $end): array
    {
        $dates = fn ($query) => $query->whereDate('date', '>=', $start)->whereDate('date', '<=', $end)->pluck('date')
            ->mapWithKeys(fn ($d) => [Carbon::parse($d)->toDateString() => true]);
        $holidays = $dates(Holiday::query())->forget('2026-09-04'); // a working day, as in ReportController
        $extra = $dates(WorkingDaysOverride::query());

        $base = [];
        for ($d = Carbon::parse($start); $d->toDateString() <= $end; $d->addDay()) {
            $key = $d->toDateString();
            $working = $extra->has($key) || (!$d->isWeekend() && !$holidays->has($key));
            $base[$key] = $working ? self::DAY_SECONDS : 0;
        }

        $required = [];
        foreach ($users as $user) {
            $joined = $user->joining_date ? Carbon::parse($user->joining_date)->toDateString() : null;
            $required[$user->id] = $joined && $joined > $start
                ? array_combine(array_keys($base), array_map(fn ($day, $sec) => $day < $joined ? 0 : $sec, array_keys($base), $base))
                : $base;
        }

        // duration_type (Full / Half-...) comes from the leave type's name
        $leaves = LeaveRequest::with('leaveType')->whereIn('user_id', $users->pluck('id'))
            ->where('status', 'Approved')->where('is_auto', false) // an automatic LOP day does not lower the target
            ->whereDate('start_date', '<=', $end)
            ->whereDate('end_date', '>=', $start)
            ->whereDoesntHave('leaveType', fn ($q) => $q->where('name', 'like', '%WFH%')->orWhere('name', 'like', '%Work From Home%'))
            ->get();
        foreach ($leaves as $leave) {
            $off = str_contains((string) $leave->duration_type, 'Half') ? self::DAY_SECONDS / 2 : self::DAY_SECONDS;
            $last = min(Carbon::parse($leave->end_date)->toDateString(), $end);
            for ($d = Carbon::parse($leave->start_date)->max(Carbon::parse($start)); $d->toDateString() <= $last; $d->addDay()) {
                $key = $d->toDateString();
                $required[$leave->user_id][$key] = max(0, $required[$leave->user_id][$key] - $off);
            }
        }

        return $required;
    }

    /**
     * Hours done against the mandatory hours for the day, week (Monday to Sunday) and month around $date.
     * The averages are per finished day with any time in it (today is left out until it is over).
     * Someone whose Hubstaff account has had no time for ACTIVE_DAYS counts as not using Hubstaff, like someone without an account.
     * `due_seconds` is what should be done by the end of yesterday; tracked_seconds is null when there is no Hubstaff figure.
     */
    public function forUsers(Collection $users, string $date): array
    {
        $day = Carbon::parse($date);
        $periods = [
            'day' => [$date, $date],
            'week' => [$day->copy()->startOfWeek(Carbon::MONDAY)->toDateString(), $day->copy()->endOfWeek(Carbon::SUNDAY)->toDateString()],
            'month' => [$day->copy()->startOfMonth()->toDateString(), $day->copy()->endOfMonth()->toDateString()],
        ];
        $start = min($periods['week'][0], $periods['month'][0]);
        $end = max($periods['week'][1], $periods['month'][1]);
        $today = Carbon::today('Asia/Kolkata')->toDateString();

        $required = $this->requiredPerDay($users, $start, $end);
        $floor = $this->floorPerDay($users->pluck('id')->all(), $start, $end, $today);
        $tracked = $this->trackedPerDay($start, $end, $today);
        $active = $tracked === null ? null : $this->activeHubstaffIds($today);
        $yesterday = Carbon::parse($today)->subDay()->toDateString();

        return $users->map(function ($user) use ($periods, $required, $floor, $tracked, $active, $yesterday) {
            $hubstaffId = $tracked === null ? null : $this->stats->hubstaffIdFor($user);
            if ($hubstaffId !== null && $active !== null && !isset($active[$hubstaffId]) && !array_sum(array_column($tracked[$hubstaffId] ?? [], 'sec'))) {
                $hubstaffId = null;
            }
            $mine = $hubstaffId === null ? null : array_map(fn ($d) => $d['sec'], $tracked[$hubstaffId] ?? []);

            $out = [];
            foreach ($periods as $name => [$from, $to]) {
                $sum = fn (array $days, string $until) => (int) array_sum(array_filter($days, fn ($d) => $d >= $from && $d <= $until, ARRAY_FILTER_USE_KEY));
                $average = function (array $days) use ($from, $to, $yesterday) {
                    $worked = array_filter($days, fn ($sec, $d) => $sec > 0 && $d >= $from && $d <= min($to, $yesterday), ARRAY_FILTER_USE_BOTH);

                    return $worked ? ['seconds' => (int) round(array_sum($worked) / count($worked)), 'days' => count($worked)] : null;
                };
                $out[$name] = [
                    'start' => $from,
                    'end' => $to,
                    'required_seconds' => $sum($required[$user->id], $to),
                    'due_seconds' => $sum($required[$user->id], min($to, $yesterday)),
                    'tracked_seconds' => $mine === null ? null : $sum($mine, $to),
                    'floor_seconds' => $sum($floor[$user->id] ?? [], $to),
                    'tracked_average' => $mine === null ? null : $average($mine),
                    'floor_average' => $average($floor[$user->id] ?? []),
                ];
            }

            return ['user_id' => $user->id, 'hubstaff_linked' => $tracked === null ? null : $hubstaffId !== null, 'periods' => $out];
        })->all();
    }

    /**
     * Hubstaff time of the whole company, shared by everyone's page load. Older than 10 minutes: served as it is
     * and refreshed after the response. Null when Hubstaff has no answer.
     */
    private function trackedPerDay(string $start, string $end, string $today): ?array
    {
        if ($start > $today) {
            return [];
        }
        $key = "hubstaff_per_day_{$start}_{$end}"; // the whole period, so the first visit of a new day is not a cold start
        $load = fn () => ['days' => $this->stats->hubstaffPerDay($start, min($end, $today)) ?: null];
        $read = fn () => Cache::flexible($key, [600, 4 * 86400], $load)['days'];
        if (Cache::has($key)) {
            return $read();
        }

        // Nothing stored yet: one request asks Hubstaff, the others do not wait for it.
        return Cache::lock("{$key}_fill", 60)->get($read) ?: null;
    }

    /** Hubstaff ids with any time in the last ACTIVE_DAYS, as keys. Null while that is not known. */
    private function activeHubstaffIds(string $today): ?array
    {
        $load = function () use ($today) {
            $days = $this->stats->hubstaffPerDay(Carbon::parse($today)->subDays(self::ACTIVE_DAYS)->toDateString(), $today);

            return ['ids' => $days ? array_fill_keys(array_keys(array_filter($days, fn ($d) => array_sum(array_column($d, 'sec')) > 0)), true) : null];
        };
        $read = fn () => Cache::flexible('hubstaff_active_ids', [6 * 3600, 4 * 86400], $load)['ids'];
        if (Cache::has('hubstaff_active_ids')) {
            return $read();
        }

        return Cache::lock('hubstaff_active_ids_fill', 60)->get($read) ?: null;
    }

    /** Floor seconds per person and day: [user_id => ['Y-m-d' => int]]. */
    private function floorPerDay(array $userIds, string $start, string $end, string $today): array
    {
        $out = [];
        $rows = Attendance::with('breaks')->whereIn('user_id', $userIds)->whereBetween('date', [$start, $end])->get();
        foreach ($rows as $row) {
            $date = Carbon::parse($row->date)->toDateString();
            $minutes = (int) $row->total_working_minutes;
            if ($date === $today) {
                // Stored minutes stay 0 until the person leaves, so today's open session is counted live.
                $live = $this->timeline->liveWorkingMinutes((int) $row->user_id, $date);
                if ($live === null && $row->check_in_time && !$row->check_out_time) { // clocked in by hand (WFH)
                    $live = (int) max(0, Carbon::parse($row->check_in_time)->diffInMinutes(now()) - $row->breaks->sum('total_break_minutes'));
                }
                $minutes = $live ?? $minutes;
            }
            $out[$row->user_id][$date] = $minutes * 60;
        }
        foreach (app(ClientMeetingService::class)->minutes($userIds, $start, $end) as $uid => $days) {
            foreach ($days as $date => $minutes) {
                $out[$uid][$date] = ($out[$uid][$date] ?? 0) + $minutes * 60;
            }
        }

        return $out;
    }
}
