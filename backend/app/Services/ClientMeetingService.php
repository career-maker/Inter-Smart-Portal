<?php

namespace App\Services;

use App\Models\Attendance;
use App\Models\BiometricEvent;
use App\Models\ClientMeeting;
use App\Models\LeaveRequest;
use Carbon\Carbon;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;

/**
 * Approved client meetings as working time. The punch machine's own figures are never changed: every screen adds what
 * minutes() returns, so an approval or a cancellation takes effect at once and time inside the office is not counted twice.
 */
class ClientMeetingService
{
    public function __construct(private BiometricTimelineService $timeline) {}

    /** Approved meetings: [user_id => ['Y-m-d' => [['start' => Carbon, 'end' => Carbon], ...]]], in time order, in IST. */
    public static function windows(array $userIds, string $from, string $to): array
    {
        $out = [];
        ClientMeeting::where('status', 'Approved')->whereIn('user_id', $userIds)
            ->whereDate('date', '>=', $from)->whereDate('date', '<=', $to)->orderBy('start_time')->get()
            ->each(function ($m) use (&$out) {
                $day = $m->date->toDateString();
                $out[$m->user_id][$day][] = [
                    'start' => Carbon::parse("$day $m->start_time", 'Asia/Kolkata'),
                    'end' => Carbon::parse("$day " . ($m->end_time ?? UnapprovedLeaveService::DAY_END), 'Asia/Kolkata'),
                ];
            });

        return $out;
    }

    /** What is left of $spans after taking $cuts out of them. */
    public static function subtract(array $spans, array $cuts): array
    {
        foreach ($cuts as $cut) {
            $left = [];
            foreach ($spans as $s) {
                if ($cut['end']->lte($s['start']) || $cut['start']->gte($s['end'])) {
                    $left[] = $s;
                    continue;
                }
                if ($cut['start']->gt($s['start'])) {
                    $left[] = ['start' => $s['start'], 'end' => $cut['start']];
                }
                if ($cut['end']->lt($s['end'])) {
                    $left[] = ['start' => $cut['end'], 'end' => $s['end']];
                }
            }
            $spans = $left;
        }

        return $spans;
    }

    public static function length(array $spans): int
    {
        return (int) floor(array_sum(array_map(fn ($s) => $s['start']->diffInSeconds($s['end']), $spans)) / 60);
    }

    /** Meeting time so far that the attendance records do not already contain, in the shape of windows(). */
    public function spans(array $userIds, string $from, string $to): array
    {
        $windows = self::windows($userIds, $from, $to);
        if (!$windows) {
            return [];
        }
        $now = Carbon::now('Asia/Kolkata');
        $punches = BiometricEvent::whereIn('user_id', array_keys($windows))
            ->whereBetween('local_punch_time', ["$from 00:00:00", "$to 23:59:59"])->orderBy('local_punch_time')->get()
            ->groupBy(fn ($e) => $e->user_id . '|' . Carbon::parse($e->local_punch_time)->toDateString());
        $manual = Attendance::with('breaks')->whereIn('user_id', array_keys($windows))->whereBetween('date', [$from, $to])
            ->whereIn('source', ['manual', 'wfh_manual'])->whereNotNull('check_in_time')->get()
            ->keyBy(fn ($a) => $a->user_id . '|' . $a->date->toDateString());

        $out = [];
        foreach ($windows as $uid => $days) {
            foreach ($days as $day => $spans) {
                $worked = [];
                if ($events = $punches->get("$uid|$day")) {
                    $worked = $this->timeline->interpretTimeline($this->timeline->buildTimeline($events)['timeline'], $day)['working_sessions'];
                }
                if ($a = $manual->get("$uid|$day")) {
                    $end = $a->check_out_time ?? ($day === $now->toDateString() ? $now : null);
                    if ($end) {
                        $breaks = $a->breaks->filter(fn ($b) => $b->break_start)
                            ->map(fn ($b) => ['start' => Carbon::parse($b->break_start), 'end' => Carbon::parse($b->break_end ?? $end)])->all();
                        $worked = array_merge($worked, self::subtract([['start' => $a->check_in_time, 'end' => $end]], $breaks));
                    }
                }
                // Still inside: counted up to now today; on an earlier day the open session counted for nothing.
                if ($day === $now->toDateString()) {
                    $worked = array_map(fn ($s) => ['start' => $s['start'], 'end' => $s['end'] ?? $now], $worked);
                }
                $worked = array_filter($worked, fn ($s) => $s['end'] !== null);
                $worked[] = ['start' => $now, 'end' => Carbon::parse('9999-01-01')]; // what is still to come does not count yet
                if ($left = self::subtract($spans, $worked)) {
                    $out[$uid][$day] = $left;
                }
            }
        }

        return $out;
    }

    /** [user_id => ['Y-m-d' => minutes to add to the floor time]] */
    public function minutes(array $userIds, string $from, string $to): array
    {
        return array_map(fn ($days) => array_map(self::length(...), $days), $this->spans($userIds, $from, $to));
    }

    /** People whose approved meeting of today has started: present, also without a punch. */
    public static function startedToday(): array
    {
        $now = Carbon::now('Asia/Kolkata');

        return ClientMeeting::where('status', 'Approved')->whereDate('date', $now->toDateString())
            ->where('start_time', '<=', $now->format('H:i:s'))->distinct()->pluck('user_id')->all();
    }

    /** After an approval or a cancelled approval: judge a past day again. An entry a Super Admin set by hand stays. */
    public static function rejudge(int $userId, string $day): void
    {
        if ($day < UnapprovedLeaveService::START || $day >= Carbon::today('Asia/Kolkata')->toDateString()) {
            return;
        }
        DB::transaction(function () use ($userId, $day) {
            LeaveRequest::where('user_id', $userId)->where('is_auto', true)->where('status', 'Approved')
                ->whereDate('start_date', $day)->whereColumn('unpaid_reason', 'reason')->delete();
            Artisan::call('leave:auto-lop', ['--date' => $day, '--user' => $userId]);
        });
    }
}
