<?php

namespace App\Services;

use App\Models\Holiday;
use App\Models\LeaveRequest;
use App\Models\User;
use App\Models\WfhRequest;
use App\Models\WorkingDaysOverride;
use Carbon\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Owner's rules of 29 Dec 2026 for a working day without approved leave or WFH, by the arrival time (IST):
 * nobody is judged before 9:30; no punch = full day LOP; up to 11:00 = late coming at most; after 11:00 = half day LOP;
 * after 15:00 = full day LOP. "Absent" is not used anywhere: every screen asks this class.
 */
class UnapprovedLeaveService
{
    /** Arrival times are judged from this day on; earlier days keep the Present / Late they always had. */
    public const START = '2026-12-29';
    public const DAY_START = '09:30';
    public const HALF_AFTER = '11:00';
    public const FULL_AFTER = '15:00';
    /** Leaving before the end of the shift, or before 13:30 with an afternoon leave, is an early departure. */
    public const DAY_END = '18:30';
    public const MORNING_END = '13:30';
    public const HALF_DAY_MINUTES = 240;

    /**
     * @param  ?string  $arrival  H:i[:s]; null = no punch at all, '' = punched but the arrival punch is missing (never deducted)
     * @return 'full'|'half'|'waiting'|null
     */
    public static function verdict(?string $arrival, string $date, Carbon $now): ?string
    {
        $now = $now->copy()->setTimezone('Asia/Kolkata');
        $today = $now->toDateString();
        if ($arrival === null) {
            return $date > $today ? null : ($date === $today && $now->format('H:i') < self::DAY_START ? 'waiting' : 'full');
        }
        if ($arrival === '' || $date < self::START) {
            return null;
        }
        $at = substr($arrival, 0, 5);

        return $at > self::FULL_AFTER ? 'full' : ($at > self::HALF_AFTER ? 'half' : null);
    }

    /**
     * Owner's rules of 30 Dec 2026 for people who worked in the office that day.
     * Judged once the shift is over, so a break today is not taken for a departure.
     *
     * @param  ?string  $out  H:i[:s] of the last punch when it is an OUT, otherwise null
     * @param  bool  $afternoonOff  afternoon leave (or afternoon WFH): the office day ends at 13:30
     * @param  ?int  $halfDayMinutes  floor time to check against 4 hours, only for an afternoon leave
     * @return array{early: bool, short: bool}
     */
    public static function departure(?string $out, string $date, Carbon $now, bool $afternoonOff = false, ?int $halfDayMinutes = null): array
    {
        $now = $now->copy()->setTimezone('Asia/Kolkata');
        $end = $afternoonOff ? self::MORNING_END : self::DAY_END;
        if (!$out || $date < self::START || $now->lt(Carbon::parse("$date $end", 'Asia/Kolkata'))) {
            return ['early' => false, 'short' => false];
        }

        return ['early' => substr($out, 0, 5) < $end, 'short' => $halfDayMinutes !== null && $halfDayMinutes < self::HALF_DAY_MINUTES];
    }

    /** First arrival per person and day: [user_id => ['Y-m-d' => 'H:i:s' | '']]; no entry = no punch. */
    public function arrivals(Collection $users, string $from, string $to): array
    {
        $ids = $users->pluck('id')->all();
        $codeToId = $users->filter(fn ($u) => $u->employee_code)->pluck('id', 'employee_code')->all();
        $out = [];
        DB::table('biometric_events')
            ->selectRaw("user_id, employee_code, DATE(local_punch_time) as day, MIN(local_punch_time) as first_punch, MIN(CASE WHEN direction = 'in' THEN local_punch_time END) as first_in")
            ->whereBetween('local_punch_time', ["$from 00:00:00", "$to 23:59:59"])
            ->where(fn ($q) => $q->whereIn('user_id', $ids)->orWhereIn('employee_code', array_map('strval', array_keys($codeToId))))
            ->groupBy('user_id', 'employee_code', DB::raw('DATE(local_punch_time)'))
            ->get()
            ->each(function ($r) use (&$out, $codeToId) {
                if (!$uid = $r->user_id ?: ($codeToId[$r->employee_code] ?? null)) {
                    return;
                }
                $time = $r->first_in === $r->first_punch ? substr($r->first_punch, 11, 8) : '';
                $known = $out[$uid][$r->day] ?? null;
                $out[$uid][$r->day] = $known === null ? $time : min($known, $time);
            });

        // Portal clock-ins count when there is no punch, or when the entry was made by hand and is earlier.
        DB::table('attendances')->whereIn('user_id', $ids)->whereBetween('date', [$from, $to])->whereNotNull('check_in_time')
            ->get(['user_id', 'date', 'check_in_time', 'source'])
            ->each(function ($a) use (&$out) {
                $day = substr($a->date, 0, 10);
                $time = Carbon::parse($a->check_in_time, 'UTC')->setTimezone('Asia/Kolkata')->format('H:i:s');
                $known = $out[$a->user_id][$day] ?? null;
                if ($known === null || (in_array($a->source, ['manual', 'wfh_manual'], true) && ($known === '' || $time < $known))) {
                    $out[$a->user_id][$day] = $time;
                }
            });

        // An approved client meeting counts as arriving when it starts. Today one that starts later, after 11:00, says nothing yet.
        $now = Carbon::now('Asia/Kolkata');
        foreach (ClientMeetingService::windows($ids, $from, min($to, $now->toDateString())) as $uid => $days) {
            foreach ($days as $day => $spans) {
                $start = $spans[0]['start'];
                if ($start->lte($now) || $start->format('H:i') <= self::HALF_AFTER) {
                    $out[$uid][$day] = min($out[$uid][$day] ?? '24', $start->format('H:i:s'));
                }
            }
        }

        // A Super Admin removed the automatic LOP of that day: '' is never deducted, so no screen or later run brings it back.
        LeaveRequest::whereIn('user_id', $ids)->where('is_auto', true)->where('status', 'Cancelled')
            ->whereBetween('start_date', [$from, $to])->get(['user_id', 'start_date'])
            ->each(function ($l) use (&$out) {
                $out[$l->user_id][substr((string) $l->start_date, 0, 10)] = '';
            });

        return $out;
    }

    /** [user_id => true] for people these rules never apply to: Super Admins and those exempted in the leave policy. */
    public function exemptIds(): array
    {
        return User::where(fn ($q) => $q->whereHas('roles', fn ($r) => $r->where('name', 'Super Admin'))
            ->orWhereHas('employeeLeavePolicy', fn ($p) => $p->where('auto_leave_exempt', true)))
            ->pluck('id')->mapWithKeys(fn ($id) => [$id => true])->all();
    }

    public static function isWorkingDay(string $date): bool
    {
        return WorkingDaysOverride::whereDate('date', $date)->exists()
            || (!Carbon::parse($date)->isWeekend() && ($date === '2026-09-04' || !Holiday::whereDate('date', $date)->exists()));
    }

    /**
     * Everyone the rules touch on one day: [user_id => 'full' | 'half']. Approved leave or WFH covers a person
     * (an automatic entry counts as already covered); a request still waiting for approval does not.
     */
    public function forDate(string $date, ?array $onlyIds = null): array
    {
        if (!self::isWorkingDay($date)) {
            return [];
        }
        $covered = fn ($model) => $model::where('status', 'Approved')->whereDate('start_date', '<=', $date)
            ->where(fn ($q) => $q->whereDate('end_date', '>=', $date)->orWhere(fn ($r) => $r->whereNull('end_date')->whereDate('start_date', $date)))
            ->pluck('user_id')->all();
        $skip = $this->exemptIds() + array_fill_keys(array_merge($covered(LeaveRequest::class), $covered(WfhRequest::class)), true);
        $users = User::where('status', 'Active')
            ->when($onlyIds !== null, fn ($q) => $q->whereIn('id', $onlyIds))
            ->where(fn ($q) => $q->whereNull('joining_date')->orWhereDate('joining_date', '<=', $date))
            ->get(['id', 'employee_code'])->reject(fn ($u) => isset($skip[$u->id]));
        $arrivals = $this->arrivals($users, $date, $date);
        $now = Carbon::now('Asia/Kolkata');

        return $users->mapWithKeys(fn ($u) => [$u->id => self::verdict($arrivals[$u->id][$date] ?? null, $date, $now)])
            ->filter(fn ($v) => in_array($v, ['full', 'half'], true))->all();
    }

    /** An approved leave or WFH replaces the automatic LOP of the same days. Automatic entries never touched a balance. */
    public static function clearAutomatic(int $userId, $start, $end): void
    {
        LeaveRequest::where('user_id', $userId)->where('is_auto', true)
            ->whereDate('start_date', '>=', Carbon::parse($start)->toDateString())
            ->whereDate('start_date', '<=', Carbon::parse($end ?: $start)->toDateString())
            ->delete();
    }
}
