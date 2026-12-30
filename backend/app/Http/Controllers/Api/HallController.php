<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\User;
use App\Models\Holiday;
use App\Models\LeaveRequest;
use App\Models\WfhRequest;
use App\Models\WorkingDaysOverride;
use Carbon\Carbon;
use Illuminate\Http\Request;

class HallController extends Controller
{
    /**
     * Display a listing of the hall (all employees' today status).
     */
    public function index(Request $request)
    {
        return response()->json($this->payload());
    }

    /** Today's status of everyone; the Community page uses it too, so both always show the same people. */
    public function payload(): array
    {
        $today = Carbon::today('Asia/Kolkata');

        // Same answer for every viewer, so build it once per 30 seconds instead of once per request (audit H-05: this page is the heaviest one).
        return \Illuminate\Support\Facades\Cache::remember('hall:payload:' . $today->toDateString(), 30, fn () => $this->buildPayload($today));
    }

    private function buildPayload(Carbon $today): array
    {
        $todayStr = $today->toDateString();

        // Check if today is a holiday (company holiday or weekend not marked as working day)
        $isWeekend = $today->isWeekend();
        $isWorkingOverride = WorkingDaysOverride::whereDate('date', $todayStr)->exists();
        $holiday = Holiday::where('date', $todayStr)->first();

        $isHolidayToday = ($holiday || ($isWeekend && !$isWorkingOverride));
        $holidayName = $holiday ? $holiday->name : ($isWeekend && !$isWorkingOverride ? $today->format('l') : null);

        // Get all active employees
        $employees = User::where('status', 'Active')
            ->with(['team:id,name', 'roles:id,name'])
            ->get();

        // Get all approved leave requests covering today
        $leaveRequests = LeaveRequest::where('status', 'Approved')
            ->where('start_date', '<=', $todayStr)
            ->where('end_date', '>=', $todayStr)
            ->with('leaveType:id,name')
            ->get()
            ->keyBy('user_id');

        // Get all approved WFH requests covering today
        $wfhRequests = WfhRequest::where('status', 'Approved')
            ->where('wfh_date', $todayStr)
            ->get()
            ->keyBy('user_id');

        // Same "present" rule as the dashboard Team Status card: an attendance
        // row with a check-in, or a raw biometric IN punch if the cron has not
        // processed attendance yet.
        $checkedIn = \App\Models\Attendance::where('date', $todayStr)
            ->whereNotNull('check_in_time')
            ->pluck('user_id')->merge(\App\Services\ClientMeetingService::startedToday())->flip();
        $punchedIn = \App\Models\BiometricEvent::whereDate('local_punch_time', $todayStr)
            ->where('direction', 'in')
            ->whereNotNull('user_id')
            ->pluck('user_id')->flip();

        $unapproved = app(\App\Services\UnapprovedLeaveService::class)->forDate($todayStr);

        $hallData = [];
        $summary = [
            'total' => $employees->count(),
            'working' => 0,
            'on_leave' => 0,
            'wfh' => 0,
            'half_day' => 0,
            'holiday' => 0,
            'not_checked_in' => 0,
        ];

        foreach ($employees as $emp) {
            $status = $isHolidayToday ? 'Holiday' : 'Working';

            if ($wfhRequests->has($emp->id)) {
                $req = $wfhRequests->get($emp->id);
                if (in_array($req->duration_type, ['Half-Morning', 'Half-Afternoon'])) {
                    $status = 'Half Day WFH';
                } else {
                    $status = 'WFH';
                }
            } elseif ($leaveRequests->has($emp->id)) {
                $req = $leaveRequests->get($emp->id);
                if (in_array($req->duration_type, ['Half-Morning', 'Half-Afternoon'])) {
                    $status = 'Half Day Leave';
                } else {
                    $status = $req->leaveType->name ?? 'Leave';
                }
            }

            // Working day without approval: LOP leave by the arrival rules; before 9:30 simply not checked in yet.
            if ($status === 'Working' && isset($unapproved[$emp->id])) {
                $status = $unapproved[$emp->id] === 'half' ? 'Half Day Leave' : 'Leave (LOP)';
            } elseif ($status === 'Working' && !$checkedIn->has($emp->id) && !$punchedIn->has($emp->id)) {
                $status = 'Not Checked In';
            }

            // Update summary
            if ($status === 'Holiday') {
                $summary['holiday']++;
            } elseif (str_contains($status, 'Half Day')) {
                $summary['half_day']++;
            } elseif ($status === 'WFH') {
                $summary['wfh']++;
            } elseif ($status === 'Not Checked In') {
                $summary['not_checked_in']++;
            } elseif ($status !== 'Working') {
                $summary['on_leave']++;
            } else {
                $summary['working']++;
            }

            $hallData[] = [
                'id' => $emp->id,
                'first_name' => $emp->first_name,
                'last_name' => $emp->last_name,
                'employee_code' => $emp->employee_code,
                'designation' => $emp->designation,
                'team' => $emp->team->name ?? 'Unassigned',
                'status' => $status,
            ];
        }

        return [
            'summary' => $summary,
            'employees' => $hallData,
            'date' => $todayStr,
            'is_holiday' => $isHolidayToday ? true : false,
            'holiday_name' => $holidayName,
        ];
    }
}
