<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Attendance;
use App\Models\Holiday;
use App\Models\LeaveRequest;
use App\Models\User;
use App\Models\WfhRequest;
use App\Models\WorkingDaysOverride;
use App\Services\BiometricTimelineService;
use App\Services\ClientMeetingService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/** The eSSL "Daily Attendance Report (Detailed Summary Report)" layout with the portal's hours, one block per employee. Super Admin only. */
class DailyAttendanceReportController extends Controller
{
    // The office general shift as eSSL prints it. ponytail: one shift for everyone, make it a setting if a second shift appears.
    private const SHIFT = 'GS';
    private const SHIFT_IN = '09:30';
    private const SHIFT_OUT = '18:30';
    // eSSL's own grace, not the portal's late limit (09:30 on live): it printed LateBy 00:00 for 09:35:02. The exact end is assumed.
    private const LATE_AFTER = '09:40';

    public function index(Request $request): JsonResponse
    {
        $data = $request->validate([
            'start_date' => 'required|date_format:Y-m-d',
            'end_date' => 'required|date_format:Y-m-d|after_or_equal:start_date',
        ]);
        [$from, $to] = [$data['start_date'], $data['end_date']];
        if (Carbon::parse($from)->diffInDays(Carbon::parse($to)) > 30) {
            return response()->json(['message' => 'Choose a range of at most 31 days.'], 422);
        }

        $users = User::where('status', 'Active')->with(['team', 'roles'])->get()
            ->reject(fn ($u) => $u->hasRole('Super Admin'));
        $ids = $users->pluck('id');
        $codeToId = $users->filter(fn ($u) => $u->employee_code)->pluck('id', 'employee_code');

        $punches = [];
        DB::table('biometric_events')
            ->whereBetween('local_punch_time', ["$from 00:00:00", "$to 23:59:59"])
            ->orderBy('local_punch_time')->orderBy('id')
            ->get(['user_id', 'employee_code', 'direction', 'local_punch_time'])
            ->each(function ($e) use (&$punches, $codeToId) {
                if ($uid = $e->user_id ?: ($codeToId[$e->employee_code] ?? null)) {
                    [$day, $time] = explode(' ', substr($e->local_punch_time, 0, 19));
                    $punches[$uid][$day][] = [$time, $e->direction];
                }
            });

        $inRange = fn ($q) => $q->whereIn('user_id', $ids)->where('status', 'Approved')
            ->whereDate('start_date', '<=', $to)->whereDate('end_date', '>=', $from);
        $leaves = $inRange(LeaveRequest::with('leaveType'))->get()->groupBy('user_id');
        $wfh = $inRange(WfhRequest::query())->get()->groupBy('user_id');
        $attendance = Attendance::whereIn('user_id', $ids)->whereBetween('date', [$from, $to])->get()
            ->keyBy(fn ($a) => $a->user_id . '|' . Carbon::parse($a->date)->toDateString());

        $days = fn ($model) => $model::pluck('date')->map(fn ($d) => Carbon::parse($d)->toDateString())->flip();
        $holidays = $days(Holiday::class)->forget('2026-09-04'); // a working day, as in ReportController::attendanceSummary
        $overrides = $days(WorkingDaysOverride::class);
        $covering = fn ($rows, string $day) => $rows?->first(fn ($r) => Carbon::parse($r->start_date)->toDateString() <= $day
            && Carbon::parse($r->end_date)->toDateString() >= $day);

        $rules = app(\App\Services\UnapprovedLeaveService::class);
        $arrivals = $rules->arrivals($users, $from, $to);
        $exempt = $rules->exemptIds();
        $meetings = ClientMeetingService::windows($ids->all(), $from, $to);
        $extra = $meetings ? app(ClientMeetingService::class)->minutes($ids->all(), $from, $to) : [];
        $now = Carbon::now('Asia/Kolkata');

        $report = $users->map(function (User $u) use ($from, $to, $punches, $leaves, $wfh, $attendance, $holidays, $overrides, $covering, $rules, $arrivals, $exempt, $now, $meetings, $extra) {
            $rows = [];
            $sum = ['minutes' => 0, 'present' => 0, 'leaves' => 0, 'holiday' => 0, 'absent' => 0, 'weekly_off' => 0];
            for ($d = Carbon::parse($from); $d->toDateString() <= $to; $d->addDay()) {
                $day = $d->toDateString();
                $isHoliday = isset($holidays[$day]) && ! isset($overrides[$day]);
                $isWeeklyOff = $d->isWeekend() && ! isset($overrides[$day]);
                $working = ! $isHoliday && ! $isWeeklyOff;
                $list = $punches[$u->id][$day] ?? [];
                $calc = self::calculate($list, $working, $day);
                $leave = $working ? $covering($leaves->get($u->id), $day) : null;
                // Without approval the arrival rules decide; an automatic entry in the leave history is the same thing.
                $joined = ! $u->joining_date || Carbon::parse($u->joining_date)->toDateString() <= $day;
                $lop = null;
                if ($leave?->is_auto) {
                    $lop = str_contains((string) $leave->duration_type, 'Half') ? 'half' : 'full';
                    $leave = null;
                } elseif ($working && ! $leave && $joined && ! isset($exempt[$u->id]) && ! $covering($wfh->get($u->id), $day)) {
                    $lop = $rules::verdict($arrivals[$u->id][$day] ?? null, $day, $now);
                }
                $half = $leave && str_contains((string) $leave->duration_type, 'Half') ? 0.5 : 1;

                if ($list) {
                    $note = $calc['out'] === '' ? '  (No OutPunch)' : ($calc['in'] === '' ? '  (No InPunch)' : '');
                    $status = ($isHoliday ? 'Holiday ' : ($isWeeklyOff ? 'WeeklyOff ' : '')) . 'Present' . $note;
                    if ($leave) {
                        $status .= $half === 0.5 ? ' (Half day leave)' : ' (On leave)';
                        $sum['leaves'] += $half;
                    }
                    if ($lop) {
                        $status .= $lop === 'half' ? ' (Half day LOP)' : ' (Full day LOP)';
                        $sum['absent'] += $lop === 'half' ? 0.5 : 1;
                    }
                    $sum['present'] += $lop === 'full' ? 0 : ($lop === 'half' || ($leave && $half === 0.5) ? 0.5 : 1);
                } elseif ($isHoliday) {
                    $status = 'Holiday';
                    $sum['holiday']++;
                } elseif ($isWeeklyOff) {
                    $status = 'WeeklyOff';
                    $sum['weekly_off']++;
                } elseif ($leave) {
                    $status = 'On Leave (' . ($leave->is_unpaid ? 'LOP' : ($leave->leaveType?->name ?? 'Leave')) . ')';
                    $sum['leaves'] += $half;
                    $sum['absent'] += 1 - $half;
                } elseif ($covering($wfh->get($u->id), $day)) {
                    // Home days have no door punches, so the hours come from the portal clock-in.
                    $a = $attendance->get($u->id . '|' . $day);
                    $time = fn ($t) => $t ? Carbon::parse($t)->setTimezone('Asia/Kolkata')->format('H:i:s') : '';
                    $calc = ['in' => $time($a?->check_in_time), 'out' => $time($a?->check_out_time),
                        'minutes' => (int) ($a?->total_working_minutes ?? 0), 'late' => 0, 'early' => 0];
                    $status = 'Work From Home';
                    $sum['present']++;
                } elseif (in_array($lop, ['full', 'half'], true)) {
                    $status = $lop === 'half' ? 'Half Day Leave (LOP)' : 'On Leave (LOP)';
                    $sum['absent'] += $lop === 'half' ? 0.5 : 1; // days without approval, printed as "LOP Days"
                } else {
                    $status = '';
                }

                if ($met = $meetings[$u->id][$day] ?? null) {
                    $calc = self::withMeetings($calc, $met, $extra[$u->id][$day] ?? 0);
                    if ($status === '' && $met[0]['start']->lte($now)) {
                        $status = 'Present';
                        $sum['present']++;
                    }
                    $status = trim("$status (Client meeting)");
                }

                $sum['minutes'] += $calc['minutes'];
                $rows[] = $calc + [
                    'date' => $d->format('d-M-Y'), 'shift' => self::SHIFT,
                    's_in' => self::SHIFT_IN, 's_out' => self::SHIFT_OUT, 'status' => $status,
                    'punches' => implode('', array_map(
                        fn ($p) => substr($p[0], 0, 5) . ':' . $p[1] . ($p[1] === 'in' ? '(ISE),' : '(ISO),'), $list)),
                ];
            }

            return [
                'id' => $u->id, 'code' => (string) $u->employee_code,
                'name' => mb_strtoupper(trim("$u->first_name $u->last_name")),
                'department' => $u->team?->name ?? 'Default', 'rows' => $rows, 'totals' => $sum,
            ];
        })->sortBy([['department', 'asc'], fn ($a, $b) => strnatcmp($a['code'], $b['code'])])->values();

        return response()->json([
            'data' => $report,
            'printed_on' => Carbon::now('Asia/Kolkata')->format('M d Y H:i'),
            'range' => Carbon::parse($from)->format('M d Y') . '  To  ' . Carbon::parse($to)->format('M d Y'),
        ]);
    }

    /** The hours of an approved client meeting; LateBy and EarlyGoingBy reckon with it like the arrival and departure rules. */
    private static function withMeetings(array $calc, array $meetings, int $extra): array
    {
        $day = $meetings[0]['start']->toDateString();
        $end = collect($meetings)->max('end');
        $short = (int) floor(max(0, $end->diffInSeconds(Carbon::parse("$day " . self::SHIFT_OUT, 'Asia/Kolkata'), false)) / 60);
        $start = $meetings[0]['start'];
        $late = $start->format('H:i') > self::LATE_AFTER
            ? (int) Carbon::parse("$day " . self::SHIFT_IN, 'Asia/Kolkata')->diffInMinutes($start) : 0;

        return ['minutes' => $calc['minutes'] + $extra, 'late' => min($calc['late'], $late), 'early' => min($calc['early'], $short)] + $calc;
    }

    /**
     * Hours by the portal's own rule (BiometricTimelineService, as in Attendance Management): the first of repeated INs
     * and the last of repeated OUTs count. The owner chose this over eSSL's figure on 28 Dec 2026: for code 263 on
     * 22 Dec eSSL printed 4:38 because it drops the time before a repeated IN and everything after 19:30.
     *
     * @param  array<int, array{0:string,1:string}>  $punches  [H:i:s, in|out] in time order
     */
    public static function calculate(array $punches, bool $working = true, string $day = '2026-01-01'): array
    {
        $service = app(BiometricTimelineService::class);
        $timeline = $service->buildTimeline(collect($punches)->map(fn ($p, $i) => (object) [
            'id' => $i, 'direction' => $p[1], 'utc_punch_time' => null, 'local_punch_time' => "$day $p[0]",
        ]))['timeline'];
        $sum = $service->interpretTimeline($timeline, $day);
        $at = fn (string $time) => Carbon::parse("$day $time", 'Asia/Kolkata');
        $in = $sum['first_in']?->copy()->setTimezone('Asia/Kolkata');
        $lastOut = $sum['last_out']?->copy()->setTimezone('Asia/Kolkata');
        $open = $sum['current_sequence_state'] === 'inside';

        $minutes = (int) $sum['total_working_minutes'];
        $now = Carbon::now('Asia/Kolkata');
        if ($open && $day === $now->toDateString()) {
            $minutes += (int) floor(max(0, end($sum['working_sessions'])['start']->diffInSeconds($now, false)) / 60);
        }
        $between = fn ($from, $to) => (int) floor(max(0, $from->diffInSeconds($to, false)) / 60);

        return [
            'in' => $in?->format('H:i:s') ?? '',
            'out' => ! $open && $lastOut ? $lastOut->format('H:i:s') : '',
            'minutes' => $minutes,
            'late' => $working && $in?->gt($at(self::LATE_AFTER)) ? $between($at(self::SHIFT_IN), $in) : 0,
            'early' => $working && $lastOut && ! $open ? $between($lastOut, $at(self::SHIFT_OUT)) : 0,
        ];
    }
}
