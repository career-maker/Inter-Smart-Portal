<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Attendance;
use App\Models\Holiday;
use App\Models\LeaveRequest;
use App\Models\User;
use App\Models\WfhRequest;
use App\Models\WorkingDaysOverride;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

/** The eSSL "Daily Attendance Report (Detailed Summary Report)", one block per employee. Super Admin only. */
class DailyAttendanceReportController extends Controller
{
    // The office general shift as eSSL prints it. ponytail: one shift for everyone, make it a setting if a second shift appears.
    private const SHIFT = 'GS';
    private const SHIFT_IN = '09:30';
    private const SHIFT_OUT = '18:30';
    // eSSL leaves punches more than an hour after the shift out of the calculation (they are still listed).
    private const LAST_COUNTED = '19:30:00';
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
        $today = Carbon::today('Asia/Kolkata')->toDateString();
        $covering = fn ($rows, string $day) => $rows?->first(fn ($r) => Carbon::parse($r->start_date)->toDateString() <= $day
            && Carbon::parse($r->end_date)->toDateString() >= $day);

        $report = $users->map(function (User $u) use ($from, $to, $today, $punches, $leaves, $wfh, $attendance, $holidays, $overrides, $covering) {
            $rows = [];
            $sum = ['minutes' => 0, 'present' => 0, 'leaves' => 0, 'holiday' => 0, 'absent' => 0, 'weekly_off' => 0];
            for ($d = Carbon::parse($from); $d->toDateString() <= $to; $d->addDay()) {
                $day = $d->toDateString();
                $isHoliday = isset($holidays[$day]) && ! isset($overrides[$day]);
                $isWeeklyOff = $d->isWeekend() && ! isset($overrides[$day]);
                $working = ! $isHoliday && ! $isWeeklyOff;
                $list = $punches[$u->id][$day] ?? [];
                $calc = self::calculate($list, $working);
                $leave = $working ? $covering($leaves->get($u->id), $day) : null;
                $half = $leave && str_contains((string) $leave->duration_type, 'Half') ? 0.5 : 1;

                if ($list) {
                    $note = $calc['out'] === '' ? '  (No OutPunch)' : ($calc['in'] === '' ? '  (No InPunch)' : '');
                    $status = ($isHoliday ? 'Holiday ' : ($isWeeklyOff ? 'WeeklyOff ' : '')) . 'Present' . $note;
                    if ($leave) {
                        $status .= $half === 0.5 ? ' (Half day leave)' : ' (On leave)';
                        $sum['leaves'] += $half;
                    }
                    $sum['present'] += $leave && $half === 0.5 ? 0.5 : 1;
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
                } elseif ($day > $today) {
                    $status = '';
                } else {
                    $status = 'Absent';
                    $sum['absent']++;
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

    /**
     * eSSL's own duration rule, worked out from its printed report (22 Dec 2026, code 263: 4:38). It differs from
     * BiometricTimelineService on purpose: after the first session a repeated IN restarts the session (the missed
     * OUT is not paid), and a repeated OUT extends it.
     *
     * @param  array<int, array{0:string,1:string}>  $punches  [H:i:s, in|out] in time order
     */
    public static function calculate(array $punches, bool $working = true): array
    {
        $sec = function (string $t): int {
            [$h, $m, $s] = array_map('intval', explode(':', $t . ':0:0'));

            return $h * 3600 + $m * 60 + $s;
        };
        $firstIn = $start = $lastOut = null;
        $total = 0;
        $lastDirection = null;
        foreach ($punches as [$time, $direction]) {
            $t = $sec($time);
            if ($direction === 'in') {
                $firstIn ??= $time;
            }
            if ($t > $sec(self::LAST_COUNTED)) {
                continue;
            }
            if ($direction === 'in') {
                if ($start === null || $lastOut !== null) {
                    $start = $t;
                }
            } elseif ($start !== null) {
                $total += $t - ($lastDirection === 'out' ? $sec($lastOut) : $start);
                $lastOut = $time;
            }
            $lastDirection = $direction;
        }
        $lateSeconds = $firstIn && $sec($firstIn) > $sec(self::LATE_AFTER) ? $sec($firstIn) - $sec(self::SHIFT_IN) : 0;
        $earlySeconds = $lastOut ? max(0, $sec(self::SHIFT_OUT) - $sec($lastOut)) : 0;

        return [
            'in' => $firstIn ?? '',
            'out' => $lastDirection === 'out' && $lastOut ? $lastOut : '',
            'minutes' => intdiv($total, 60),
            'late' => $working ? intdiv($lateSeconds, 60) : 0,
            'early' => $working ? intdiv($earlySeconds, 60) : 0,
        ];
    }
}
