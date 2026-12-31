<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Concerns\ScopesToActorTeams;
use App\Http\Controllers\Controller;
use Illuminate\Http\Request;
use Illuminate\Http\JsonResponse;
use App\Models\User;
use App\Models\LeaveRequest;
use App\Models\LeaveBalance;
use App\Models\WfhRequest;
use App\Models\BiometricEvent;
use App\Models\Holiday;
use App\Models\WorkingDaysOverride;
use App\Models\LeavePolicySetting;
use App\Services\BiometricTimelineService;
use App\Services\ClientMeetingService;
use Carbon\Carbon;
use Illuminate\Support\Facades\DB;

class ReportController extends Controller
{
    use ScopesToActorTeams;

    /** Personal fields only HR/Admin may export (H-03). */
    private const PERSONAL_FIELDS = ['gender', 'dob', 'age', 'marital_status', 'spouse_name', 'spouse_occupation', 'children_ages', 'blood_group', 'personal_email', 'alternate_contact_name', 'alternate_contact_number', 'current_address', 'permanent_address'];

    public function __construct(
        private readonly BiometricTimelineService $timeline
    ) {}
    public function employees(Request $request): JsonResponse
    {
        try {
            // Load all active users for employee report (don't filter by joining_date)
            $query = User::with(['team.teamLead', 'roles', 'leaveBalance'])->where('status', 'Active');
            $this->scopeUsersToActor($query, $request->user());

            if ($request->filled('user_id') && $request->user_id !== 'all') {
                $userId = intval($request->user_id);
                \Log::info('Employee report for single user', ['user_id' => $userId]);
                $query->where('id', $userId);
            } else {
                \Log::info('Employee report for all users');
            }

            if ($request->filled('status')) {
                $query->where('status', $request->status);
            }
            if ($request->filled('team_id')) {
                $query->where('team_id', intval($request->team_id));
            }

            $currentYear = Carbon::now()->year;
            $currentMonth = Carbon::now()->month;
            $employees = $query->orderBy('first_name')->get();

        \Log::info('Employees loaded for report', [
            'count' => $employees->count(),
            'first_employee' => $employees->first()?->first_name ?? 'none'
        ]);

        // Batch load all leave and WFH data for better performance
        $employeeIds = $employees->pluck('id')->toArray();

        // Aggregate leave counts per employee (avoids N+1 queries)
        $leaveStats = LeaveRequest::whereIn('user_id', $employeeIds)
            ->where('status', 'Approved')
            ->get()
            ->groupBy('user_id')
            ->map(fn($requests) => [
                'year' => $requests->filter(fn($r) => $r->start_date && Carbon::parse($r->start_date)->year == $currentYear)->sum('actual_leave_days'),
                'month' => $requests->filter(fn($r) => $r->start_date && Carbon::parse($r->start_date)->year == $currentYear && Carbon::parse($r->start_date)->month == $currentMonth)->sum('actual_leave_days'),
            ]);

        $leaveCountStats = LeaveRequest::whereIn('user_id', $employeeIds)
            ->get()
            ->groupBy('user_id')
            ->map(fn($requests) => [
                'pending' => $requests->where('status', 'Pending')->count(),
                'approved' => $requests->where('status', 'Approved')->count(),
                'rejected' => $requests->where('status', 'Rejected')->count(),
                'lop' => $requests->where('status', 'Approved')->sum('lop_days'),
            ]);

        // Aggregate WFH counts per employee
        $wfhStats = WfhRequest::whereIn('user_id', $employeeIds)
            ->where('status', 'Approved')
            ->get()
            ->groupBy('user_id')
            ->map(fn($requests) => [
                'month' => $requests->filter(fn($r) => $r->start_date && Carbon::parse($r->start_date)->year == $currentYear && Carbon::parse($r->start_date)->month == $currentMonth)->count(),
                'year' => $requests->filter(fn($r) => $r->start_date && Carbon::parse($r->start_date)->year == $currentYear)->count(),
            ]);

        $employees = $employees->map(function (User $emp) use ($currentYear, $currentMonth, $leaveStats, $leaveCountStats, $wfhStats) {
            $balance = $emp->leaveBalance;
            $probationEnd = $emp->probationEndDate();
            $isInProbation = $emp->isInProbation();

            // Service duration
            $joining = $emp->joining_date ? Carbon::parse($emp->joining_date) : null;
            $serviceDays = $joining ? $joining->diffInDays(Carbon::today('Asia/Kolkata')) : 0;
            $serviceYears = $joining ? $joining->diffInYears(Carbon::today('Asia/Kolkata')) : 0;

            // DOB / Age
            $age = $emp->dob ? Carbon::parse($emp->dob)->age : null;

            // Use pre-aggregated data instead of individual queries
            $leavesTakenThisYear = $leaveStats[$emp->id]['year'] ?? 0;
            $leavesTakenThisMonth = $leaveStats[$emp->id]['month'] ?? 0;
            $pendingLeaves = $leaveCountStats[$emp->id]['pending'] ?? 0;
            $approvedLeaves = $leaveCountStats[$emp->id]['approved'] ?? 0;
            $rejectedLeaves = $leaveCountStats[$emp->id]['rejected'] ?? 0;
            $lopCount = $leaveCountStats[$emp->id]['lop'] ?? 0;
            $wfhThisMonth = $wfhStats[$emp->id]['month'] ?? 0;
            $wfhThisYear = $wfhStats[$emp->id]['year'] ?? 0;

            $clCarryForward = $balance ? ($balance->cl_carry_forward ?? 0) : 0;
            $clBalance      = $balance ? ($balance->casual_leave_balance ?? 0) : 0;
            $slBalance      = $balance ? ($balance->sick_leave_balance ?? 0) : 0;

            return [
                'id'                      => $emp->id,
                'employee_code'           => $emp->employee_code,
                'first_name'              => $emp->first_name,
                'last_name'               => $emp->last_name,
                'full_name'               => "{$emp->first_name} {$emp->last_name}",
                'gender'                  => $emp->gender,
                'dob'                     => $emp->dob,
                'age'                     => $age,
                'marital_status'          => $emp->marital_status,
                'blood_group'             => $emp->blood_group,
                'team'                    => $emp->team?->name,
                'team_lead'               => $emp->team?->teamLead ? "{$emp->team->teamLead->first_name} {$emp->team->teamLead->last_name}" : null,
                'designation'             => $emp->designation,
                'joining_date'            => $emp->joining_date,
                'probation_end_date'      => $probationEnd,
                'is_in_probation'         => $isInProbation,
                'service_days'            => $serviceDays,
                'service_years'           => $serviceYears,
                'email'                   => $emp->email,
                'personal_email'          => $emp->personal_email,
                'contact_number'          => $emp->contact_number,
                'official_number'         => $emp->official_number,
                'alternate_contact_name'  => $emp->alternate_contact_name,
                'alternate_contact_number'=> $emp->alternate_contact_number,
                'spouse_name'             => $emp->spouse_name,
                'spouse_occupation'       => $emp->spouse_occupation,
                'children_ages'           => $emp->children_ages,
                'current_address'         => $emp->current_address,
                'permanent_address'       => $emp->permanent_address,
                'status'                  => $emp->status,
                'role'                    => $emp->roles && $emp->roles->count() > 0 ? $emp->roles->pluck('name')->first() : null,
                // Leave info
                'casual_leave_balance'    => $clBalance,
                'sick_leave_balance'      => $slBalance,
                'cl_carry_forward'        => $clCarryForward,
                'total_cl_available'      => $clBalance + $clCarryForward,
                'total_sl_available'      => $slBalance,
                'leaves_taken_this_month' => $leavesTakenThisMonth,
                'leaves_taken_this_year'  => $leavesTakenThisYear,
                'pending_leaves'          => $pendingLeaves,
                'approved_leaves'         => $approvedLeaves,
                'rejected_leaves'         => $rejectedLeaves,
                'lop_count'               => $lopCount,
                'wfh_this_month'          => $wfhThisMonth,
                'wfh_this_year'           => $wfhThisYear,
            ];
        });

            if (! $this->seesWholeCompany($request->user())) {
                $employees = $employees->map(fn ($row) => \Illuminate\Support\Arr::except($row, self::PERSONAL_FIELDS));
            }

            return response()->json(['status' => 'success', 'data' => $employees]);
        } catch (\Exception $e) {
            \Log::error('Error generating employee report', ['error' => $e->getMessage(), 'trace' => $e->getTraceAsString()]);
            return response()->json(['message' => 'Error generating employee report: ' . $e->getMessage()], 500);
        }
    }

    public function leaves(Request $request): JsonResponse
    {
        $query = LeaveRequest::with(['user.team', 'leaveType', 'approver'])
            ->orderBy('created_at', 'desc');
        if (! $this->seesWholeCompany($request->user())) {
            $query->whereHas('user', fn ($u) => $this->scopeUsersToActor($u, $request->user()));
        }

        if ($request->filled('user_id') && $request->user_id !== 'all') {
            $query->where('user_id', $request->user_id);
        }
        if ($request->filled('start_date')) {
            $query->where('start_date', '>=', $request->start_date);
        }
        if ($request->filled('end_date')) {
            $query->where('end_date', '<=', $request->end_date);
        }
        if ($request->filled('status')) {
            $query->where('status', $request->status);
        }

        $leaves = $query->get()->map(function (LeaveRequest $req) {
            return [
                'id'                   => $req->id,
                'employee_code'        => $req->user?->employee_code,
                'employee_name'        => "{$req->user?->first_name} {$req->user?->last_name}",
                'team'                 => $req->user?->team?->name,
                'leave_type'           => $req->leaveType?->name,
                'start_date'           => $req->start_date,
                'end_date'             => $req->end_date,
                'requested_days'       => $req->actual_leave_days - ($req->sandwich_leave_days ?? 0),
                'sandwich_days'        => $req->sandwich_leave_days ?? 0,
                'total_days'           => $req->actual_leave_days,
                'is_unpaid'            => $req->is_unpaid,
                'paid_status'          => $req->is_unpaid ? 'Unpaid (LOP)' : 'Paid',
                'status'               => $req->status,
                'tl_status'            => $req->tl_status,
                'admin_status'         => $req->admin_status,
                'reason'               => $req->reason,
                'applied_date'         => $req->created_at?->toDateString(),
                'approved_by'          => $req->approver ? "{$req->approver->first_name} {$req->approver->last_name}" : null,
                'approval_date'        => $req->updated_at?->toDateString(),
                'remarks'              => $req->remarks,
            ];
        });

        return response()->json(['status' => 'success', 'data' => $leaves]);
    }

    public function leaveBalances(Request $request): JsonResponse
    {
        try {
            $query = User::with(['team', 'leaveBalance'])
                ->where('status', 'Active');
            $this->scopeUsersToActor($query, $request->user());

            if ($request->filled('user_id') && $request->user_id !== 'all') {
                $userId = intval($request->user_id);
                $query->where('id', $userId);
            }
            if ($request->filled('status')) {
                $query->where('status', $request->status);
            }

            $currentYear = Carbon::now()->year;
            $employees = $query->orderBy('first_name')->get();
            $employeeIds = $employees->pluck('id')->toArray();

            \Log::info('Leave balance report', [
                'employee_count' => $employees->count(),
                'currentYear' => $currentYear
            ]);

            // Batch-load leave requests with leave types
            $allLeaves = LeaveRequest::whereIn('user_id', $employeeIds)
                ->where('status', 'Approved')
                ->whereYear('start_date', $currentYear)
                ->with('leaveType')
                ->get()
                ->groupBy('user_id');

            // Batch-load WFH requests
            $allWfh = WfhRequest::whereIn('user_id', $employeeIds)
                ->where('status', 'Approved')
                ->whereYear('start_date', $currentYear)
                ->get()
                ->groupBy('user_id');

            $data = $employees->map(function (User $emp) use ($currentYear, $allLeaves, $allWfh) {
                $balance = $emp->leaveBalance;
                $cl      = $balance?->casual_leave_balance ?? 0;
                $sl      = $balance?->sick_leave_balance ?? 0;
                $cf      = $balance?->cl_carry_forward ?? 0;

                // Use pre-loaded data instead of individual queries
                $leaves = $allLeaves[$emp->id] ?? collect();
                $wfhs = $allWfh[$emp->id] ?? collect();

                $clUsed = $leaves->filter(fn($l) => !$l->is_unpaid && $l->leaveType?->name && str_contains($l->leaveType->name, 'Casual'))
                    ->sum('actual_leave_days');

                $slUsed = $leaves->filter(fn($l) => !$l->is_unpaid && $l->leaveType?->name && str_contains($l->leaveType->name, 'Sick'))
                    ->sum('actual_leave_days');

                $lop = $leaves->sum('lop_days');
                $wfh = $wfhs->count();

                return [
                    'id'               => $emp->id,
                    'employee_code'    => $emp->employee_code,
                    'full_name'        => "{$emp->first_name} {$emp->last_name}",
                    'team'             => $emp->team?->name,
                    'designation'      => $emp->designation,
                    'status'           => $emp->status,
                    'cl_balance'       => $cl,
                    'sl_balance'       => $sl,
                    'cl_carry_forward' => $cf,
                    'total_cl'         => $cl + $cf,
                    'total_sl'         => $sl,
                    'cl_used'          => $clUsed,
                    'sl_used'          => $slUsed,
                    'lop_count'        => $lop,
                    'wfh_count'        => $wfh,
                    'is_in_probation'  => $emp->isInProbation(),
                    'probation_end_date' => $emp->probationEndDate(),
                ];
            });

            return response()->json(['status' => 'success', 'data' => $data]);
        } catch (\Exception $e) {
            \Log::error('Leave balance report error', ['error' => $e->getMessage()]);
            return response()->json(['message' => 'Error generating leave balance report: ' . $e->getMessage()], 500);
        }
    }

    public function allEmployeesForFilter(Request $request): JsonResponse
    {
        $employeesQuery = User::select('id', 'first_name', 'last_name', 'employee_code')
            ->where('status', 'Active');
        $actor = $request->user();
        $this->scopeUsersToActor($employeesQuery, $actor);
        if (!$this->seesWholeCompany($actor) && !$actor->hasRole('Team Lead')) {
            $watched = $actor->watchedTeamIds();
            abort_unless($watched, 403, 'You may only view your own data.');
            $employeesQuery->where(fn ($q) => $q->where('id', $actor->id)->orWhereIn('team_id', $watched));
        }
        $employees = $employeesQuery
            ->orderBy('first_name')
            ->get()
            ->map(fn($e) => ['id' => $e->id, 'name' => "{$e->first_name} {$e->last_name}", 'code' => $e->employee_code]);

        return response()->json(['data' => $employees]);
    }

    /**
     * Attendance Summary Report - Shows daily attendance with leave status for a given week
     * Returns data for all employees with their daily status and calculated late arrivals
     */
    public function attendanceSummary(Request $request): JsonResponse
    {
        // Increase execution time & memory limits to handle multi-month reports smoothly
        @ini_set('max_execution_time', '300');
        @set_time_limit(300);
        @ini_set('memory_limit', '512M');

        try {
            $startDate = $request->input('start_date');
            $endDate = $request->input('end_date');

            if (!$startDate || !$endDate) {
                return response()->json(['message' => 'start_date and end_date required'], 422);
            }

            $start = Carbon::parse($startDate)->startOfDay();
            $end = Carbon::parse($endDate)->endOfDay();

            // Now open to every employee: keep their requests small on the shared host.
            if (!$this->seesWholeCompany($request->user()) && ($end->lt($start) || $start->diffInDays($end) > 366)) {
                return response()->json(['message' => 'Choose a range of at most one year.'], 422);
            }

            \Log::info('Attendance summary requested', ['start' => $startDate, 'end' => $endDate]);

            // Get active employees, optionally filtered by user_id
            $query = User::where('status', 'Active')
                ->with(['team', 'leaveBalance'])
                ->orderBy('first_name');
            $actor = $request->user();
            $this->scopeUsersToActor($query, $actor);
            // Plain employees see their own attendance row, secondary leads also their teams.
            if (!$this->seesWholeCompany($actor) && !$actor->hasRole('Team Lead')) {
                $query->where(fn ($q) => $q->where('id', $actor->id)->orWhereIn('team_id', $actor->watchedTeamIds()));
            }

            if ($request->filled('user_id')) {
                $query->where('id', $request->input('user_id'));
            }

            $employees = $query->get();
            $employeeIds = $employees->pluck('id')->toArray();
            $employeeCodes = $employees->pluck('employee_code')->filter()->values()->toArray();
            $codeToId = $employees->pluck('id', 'employee_code')->toArray();

            // 1. Batch load Leaves (eager load leaveType to prevent N+1 queries)
            $allLeaves = LeaveRequest::with('leaveType')
                ->whereIn('user_id', $employeeIds)
                ->where('status', 'Approved')
                ->where(function($q) use ($startDate, $endDate) {
                    $q->whereBetween('start_date', [$startDate, $endDate])
                      ->orWhere(function($q2) use ($startDate, $endDate) {
                          $q2->whereDate('end_date', '>=', $startDate)
                             ->whereDate('start_date', '<=', $endDate);
                      });
                })
                ->get();

            // 2. Batch load WFH
            $allWfh = WfhRequest::whereIn('user_id', $employeeIds)
                ->where('status', 'Approved')
                ->whereDate('end_date', '>=', $startDate)
                ->whereDate('start_date', '<=', $endDate)
                ->get();

            // 3. Batch load Attendance
            $allAttendance = \App\Models\Attendance::whereIn('user_id', $employeeIds)
                ->whereBetween('date', [$startDate, $endDate])
                ->get();

            // 4. Batch load Biometric Aggregates via fast indexed SQL GROUP BY
            $biometricAggregates = DB::table('biometric_events')
                ->selectRaw('COALESCE(user_id, 0) as user_id, employee_code, DATE(local_punch_time) as punch_date, MIN(local_punch_time) as first_punch, MAX(local_punch_time) as last_punch, MAX(CASE WHEN direction = \'out\' THEN local_punch_time END) as last_out, COUNT(*) as punch_count')
                ->where(function ($q) use ($employeeIds, $employeeCodes) {
                    $q->whereIn('user_id', $employeeIds);
                    if (!empty($employeeCodes)) {
                        $q->orWhereIn('employee_code', $employeeCodes);
                    }
                })
                ->whereBetween('local_punch_time', [$start, $end])
                ->groupBy('user_id', 'employee_code', DB::raw('DATE(local_punch_time)'))
                ->get();

            // Single employee detailed timeline mode if exactly 1 employee is requested
            $singleEmpEventsByDate = [];
            if ($employees->count() === 1) {
                $singleEmp = $employees->first();
                $rawEvents = BiometricEvent::where(function($q) use ($singleEmp) {
                    $q->where('user_id', $singleEmp->id);
                    if ($singleEmp->employee_code) {
                        $q->orWhere('employee_code', $singleEmp->employee_code);
                    }
                })
                ->whereBetween('local_punch_time', [$start, $end])
                ->orderBy('local_punch_time', 'asc')
                ->get();

                foreach ($rawEvents as $ev) {
                    $pDate = is_string($ev->local_punch_time)
                        ? substr($ev->local_punch_time, 0, 10)
                        : $ev->local_punch_time?->format('Y-m-d');
                    if ($pDate) {
                        $singleEmpEventsByDate[$pDate][] = $ev;
                    }
                }
            }

            // Group leaves and WFH by user for quick user-level summary
            $leavesByUser = $allLeaves->groupBy('user_id');
            $wfhByUser = $allWfh->groupBy('user_id');

            // Pre-index collections into O(1) hash maps by [$user_id][$dateStr]
            $leavesMap = [];
            foreach ($allLeaves as $l) {
                $lStart = Carbon::parse($l->start_date)->startOfDay();
                $lEnd = Carbon::parse($l->end_date)->startOfDay();
                $curL = $lStart->copy();
                while ($curL->lte($lEnd)) {
                    $leavesMap[$l->user_id][$curL->toDateString()] = $l;
                    $curL->addDay();
                }
            }

            $wfhMap = [];
            foreach ($allWfh as $w) {
                $wStart = Carbon::parse($w->start_date)->startOfDay();
                $wEnd = Carbon::parse($w->end_date)->startOfDay();
                $curW = $wStart->copy();
                while ($curW->lte($wEnd)) {
                    $wfhMap[$w->user_id][$curW->toDateString()] = $w;
                    $curW->addDay();
                }
            }

            $attendanceMap = [];
            foreach ($allAttendance as $a) {
                $aDateKey = is_string($a->date) ? substr($a->date, 0, 10) : $a->date->format('Y-m-d');
                $attendanceMap[$a->user_id][$aDateKey] = $a;
            }

            $biometricMap = [];
            foreach ($biometricAggregates as $row) {
                $uid = $row->user_id ? (int)$row->user_id : ($codeToId[$row->employee_code] ?? null);
                if (!$uid) continue;
                $dateKey = $row->punch_date;
                if (!isset($biometricMap[$uid][$dateKey])) {
                    $biometricMap[$uid][$dateKey] = (object)[
                        'first_punch' => $row->first_punch,
                        'last_punch'  => $row->last_punch,
                        'last_out'    => $row->last_out,
                        'punch_count' => (int)$row->punch_count,
                    ];
                } else {
                    $existing = $biometricMap[$uid][$dateKey];
                    if ($row->first_punch < $existing->first_punch) {
                        $existing->first_punch = $row->first_punch;
                    }
                    if ($row->last_punch > $existing->last_punch) {
                        $existing->last_punch = $row->last_punch;
                    }
                    $existing->last_out = max($existing->last_out, $row->last_out);
                    $existing->punch_count += (int)$row->punch_count;
                }
            }

            // Working days without approved leave or WFH are judged by the arrival time
            $rules = app(\App\Services\UnapprovedLeaveService::class);
            $arrivals = $rules->arrivals($employees, $start->toDateString(), $end->toDateString());
            $exemptIds = $rules->exemptIds();
            $meetingWindows = ClientMeetingService::windows($employeeIds, $start->toDateString(), $end->toDateString());
            $meetingMinutes = $meetingWindows ? app(ClientMeetingService::class)->minutes($employeeIds, $start->toDateString(), $end->toDateString()) : [];
            $nowIst = Carbon::now('Asia/Kolkata');

            // Load configured late threshold time (default 09:40) and calendar rules
            $policySetting = LeavePolicySetting::current();
            $lateThresholdConfig = $policySetting->late_threshold_time ?: '09:40';
            $lateThresholdTimeStr = (strlen($lateThresholdConfig) === 5) ? ($lateThresholdConfig . ':00') : $lateThresholdConfig;

            $holidays = Holiday::where('date', '!=', '2026-09-04')
                ->pluck('date')
                ->map(fn($d) => Carbon::parse($d)->format('Y-m-d'))
                ->toArray();
            $workingOverrides = WorkingDaysOverride::pluck('date')
                ->map(fn($d) => Carbon::parse($d)->format('Y-m-d'))
                ->toArray();

            $holidaysMap = array_flip($holidays);
            $workingOverridesMap = array_flip($workingOverrides);

            // Pre-calculate all dates and calendar working day status once
            $dateList = [];
            $totalWorkingDaysInRange = 0;
            $cursor = $start->copy();
            while ($cursor->lte($end)) {
                $ds = $cursor->format('Y-m-d');
                $isWork = isset($workingOverridesMap[$ds]) || (!$cursor->isWeekend() && !isset($holidaysMap[$ds]));
                if ($isWork) {
                    $totalWorkingDaysInRange++;
                }
                $dateList[] = [
                    'date' => $ds,
                    'day_name' => $cursor->format('D'),
                    'is_working' => $isWork,
                ];
                $cursor->addDay();
            }

            $report = [];
            $summaryStats = [
                'total_absent' => 0,
                'total_wfh' => 0,
                'total_half_day' => 0,
                'total_late' => 0,
                'total_present' => 0,
            ];

            foreach ($employees as $emp) {
                $empLeaves = $leavesByUser->get($emp->id, collect());
                $clCount = 0;
                $slCount = 0;
                $lopCount = 0;
                $wfhCount = 0;

                foreach ($empLeaves as $leave) {
                    $isHalfDay = $leave->duration_type && strpos($leave->duration_type, 'Half') !== false;
                    $leaveValue = $isHalfDay ? 0.5 : 1;

                    if ($leave->is_unpaid) {
                        $lopCount += $leaveValue;
                    } elseif ($leave->leaveType && str_contains($leave->leaveType->name ?? '', 'Casual')) {
                        $clCount += $leaveValue;
                    } elseif ($leave->leaveType && str_contains($leave->leaveType->name ?? '', 'Sick')) {
                        $slCount += $leaveValue;
                    }
                }

                $empWfh = $wfhByUser->get($emp->id, collect());
                foreach ($empWfh as $wfh) {
                    $isHalfDay = $wfh->duration_type && strpos($wfh->duration_type, 'Half') !== false;
                    $wfhCount += $isHalfDay ? 0.5 : 1;
                }

                $empData = [
                    'id' => $emp->id,
                    'employee_code' => $emp->employee_code,
                    'first_name' => $emp->first_name,
                    'last_name' => $emp->last_name,
                    'phone' => $emp->contact_number ?: ($emp->phone ?: $emp->alternate_contact_number),
                    'contact_number' => $emp->contact_number,
                    'designation' => $emp->designation,
                    'team' => ['name' => $emp->team?->name],
                    'profile_photo_path' => $emp->profile_photo_path,
                    'cl_count' => round($clCount, 1),
                    'sl_count' => round($slCount, 1),
                    'lop_count' => round($lopCount, 1),
                    'wfh_count' => round($wfhCount, 1),
                    'leave_balance' => [
                        'sick_leave_balance' => $emp->leaveBalance?->sick_leave_balance ?? 0,
                        'casual_leave_balance' => ($emp->leaveBalance?->casual_leave_balance ?? 0) + ($emp->leaveBalance?->cl_carry_forward ?? 0),
                    ],
                    'daily_status' => [],
                ];

                $dayStats = ['absent' => 0, 'wfh' => 0, 'half_day' => 0, 'late' => 0, 'present' => 0, 'present_count' => 0, 'late_count' => 0, 'holidays' => 0];
                $esslDaysCount = 0;
                $wfhDayTotal = 0;
                $clDays = $slDays = $lopDays = 0; // leave DAYS on working days in range (a request can span many days)
                $todayStr = Carbon::today('Asia/Kolkata')->toDateString();

                foreach ($dateList as $dInfo) {
                    $dateStr = $dInfo['date'];
                    $isWorking = $dInfo['is_working'];

                    $leave = $leavesMap[$emp->id][$dateStr] ?? null;
                    $wfh = $wfhMap[$emp->id][$dateStr] ?? null;
                    $attendance = $attendanceMap[$emp->id][$dateStr] ?? null;

                    $dayStatus = $this->calculateDayStatus($emp->id, $dateStr, $leave, $wfh, $attendance, $lateThresholdTimeStr, $isWorking);

                    if ($leave && $isWorking) {
                        $lv = ($leave->duration_type && strpos($leave->duration_type, 'Half') !== false) ? 0.5 : 1;
                        if ($leave->is_unpaid) $lopDays += $lv;
                        elseif ($leave->leaveType && str_contains($leave->leaveType->name ?? '', 'Casual')) $clDays += $lv;
                        elseif ($leave->leaveType && str_contains($leave->leaveType->name ?? '', 'Sick')) $slDays += $lv;
                    }

                    $hasEssl = false;
                    $checkInTime = null;
                    $checkOutTime = null;
                    $totalWorkingMinutes = null;

                    if ($employees->count() === 1 && !empty($singleEmpEventsByDate[$dateStr])) {
                        // Detailed timeline processing for single employee view
                        $hasEssl = true;
                        $esslDaysCount++;
                        $dayEvents = collect($singleEmpEventsByDate[$dateStr]);
                        $build = $this->timeline->buildTimeline($dayEvents, false);
                        if ($build['ok']) {
                            $interp = $this->timeline->interpretTimeline($build['timeline'], $dateStr);
                            if ($interp['first_in']) {
                                $checkInTime = $interp['first_in']->setTimezone('Asia/Kolkata')->toIso8601String();
                            }
                            if ($interp['last_out']) {
                                $checkOutTime = $interp['last_out']->setTimezone('Asia/Kolkata')->toIso8601String();
                            }
                            if (isset($interp['total_working_minutes'])) {
                                $totalWorkingMinutes = $interp['total_working_minutes'];
                            }
                        }
                    } else {
                        // High-speed O(1) processing for all-employees summary
                        $bio = $biometricMap[$emp->id][$dateStr] ?? null;
                        if ($bio) {
                            $hasEssl = true;
                            $esslDaysCount++;
                            $checkInTime = Carbon::parse($bio->first_punch, 'Asia/Kolkata')->toIso8601String();
                            if ($bio->punch_count > 1 || $bio->last_punch > $bio->first_punch) {
                                $checkOutTime = Carbon::parse($bio->last_punch, 'Asia/Kolkata')->toIso8601String();
                            }
                        }
                        if ($attendance && isset($attendance->total_working_minutes)) {
                            $totalWorkingMinutes = $attendance->total_working_minutes;
                        } elseif ($checkInTime && $checkOutTime) {
                            $totalWorkingMinutes = (int) max(0, Carbon::parse($checkInTime)->diffInMinutes(Carbon::parse($checkOutTime)));
                        }
                    }

                    // Approved client meeting: its time is working time, and somebody who went straight there is present
                    $meetings = $meetingWindows[$emp->id][$dateStr] ?? [];
                    $spanOnly = $totalWorkingMinutes !== null && $hasEssl && $employees->count() > 1 && !isset($attendance?->total_working_minutes); // first to last punch: the gap is in it already
                    if (!$spanOnly && $extra = $meetingMinutes[$emp->id][$dateStr] ?? 0) {
                        $totalWorkingMinutes = (int) ($totalWorkingMinutes ?? $attendance?->total_working_minutes) + $extra;
                    }
                    $atMeeting = $meetings && $meetings[0]['start']->lte($nowIst);
                    if ($atMeeting && $dayStatus['status'] === 'A') {
                        $dayStatus['status'] = 'P';
                    }

                    // Biometric check-in found on a day without an attendance row: present
                    if ($checkInTime && in_array($dayStatus['status'], ['A', 'OFF'])) {
                        $dayStatus['status'] = 'P';
                    }

                    // No approval for this day: unpaid leave by the arrival rules. 'U' = upcoming and 'N' = not checked in
                    // (before 9:30, not yet joined, or a person the rules do not apply to) are not counted.
                    $unapproved = (bool) $leave?->is_auto;
                    $joined = $emp->joining_date ? Carbon::parse($emp->joining_date)->toDateString() : null;
                    $judged = $isWorking && !isset($exemptIds[$emp->id]) && !($joined && $joined > $dateStr);
                    $verdict = $judged && in_array($dayStatus['status'], ['A', 'P'], true)
                        ? $rules::verdict($arrivals[$emp->id][$dateStr] ?? null, $dateStr, $nowIst) : null;
                    if (in_array($verdict, ['full', 'half'], true)) {
                        $dayStatus = ['status' => $verdict === 'full' ? 'L' : 'H', 'leave_type' => 'LOP', 'is_late' => false];
                        $unapproved = true;
                    } elseif ($dayStatus['status'] === 'A') {
                        $dayStatus['status'] = $dateStr > $todayStr ? 'U' : 'N';
                    }
                    if ($unapproved) {
                        $dayStatus['is_late'] = false;
                    }

                    // Accurate check-in/check-out timestamps (biometric timeline first, fallback to stored attendance)
                    $effectiveCheckIn = $checkInTime ?: ($attendance?->check_in_time ? Carbon::parse($attendance->check_in_time, 'UTC')->setTimezone('Asia/Kolkata')->toIso8601String() : null);
                    $effectiveCheckOut = $checkOutTime ?: ($attendance?->check_out_time ? Carbon::parse($attendance->check_out_time, 'UTC')->setTimezone('Asia/Kolkata')->toIso8601String() : null);

                    // Check late arrival on working days or weekdays (Mon-Fri) for present employees not on WFH
                    $isWeekday = !in_array($dInfo['day_name'], ['Sat', 'Sun']);
                    $arrivedAt = $effectiveCheckIn ? Carbon::parse($effectiveCheckIn)->setTimezone('Asia/Kolkata') : null;
                    if ($atMeeting && (!$arrivedAt || $meetings[0]['start']->lt($arrivedAt))) {
                        $arrivedAt = $meetings[0]['start'];
                    }
                    if ($arrivedAt && $dayStatus['status'] === 'P' && !$wfh && ($isWorking || $isWeekday)) {
                        $parsedCheckIn = $arrivedAt;
                        if ($leave && $leave->duration_type && strpos($leave->duration_type, 'Half-Morning') !== false) {
                            $afternoonThreshold = Carbon::parse($dateStr . ' 14:30:00', 'Asia/Kolkata');
                            $dayStatus['is_late'] = $parsedCheckIn->greaterThan($afternoonThreshold);
                        } else {
                            $lateThreshold = Carbon::parse($dateStr . ' ' . $lateThresholdTimeStr, 'Asia/Kolkata');
                            $dayStatus['is_late'] = $parsedCheckIn->greaterThan($lateThreshold);
                        }
                    } else {
                        if (!$isWorking || $wfh || !$isWeekday) {
                            $dayStatus['is_late'] = false;
                        }
                    }

                    // Whole minutes between the late limit of the day (14:30 after a morning leave) and the arrival
                    $lateMinutes = null;
                    if ($dayStatus['is_late'] && $arrivedAt) {
                        $morningOff = $leave && str_contains((string) $leave->duration_type, 'Half-Morning');
                        $limit = Carbon::parse($dateStr . ' ' . ($morningOff ? '14:30' : substr($lateThresholdTimeStr, 0, 5)), 'Asia/Kolkata');
                        $lateMinutes = max(0, (int) $limit->diffInMinutes($arrivedAt->copy()->startOfMinute(), false));
                    }

                    // Early departure and, with an afternoon leave, less than 4 hours in the office
                    $departure = ['early' => false, 'short' => false];
                    $afternoonLeave = $leave && $leave->duration_type === 'Half-Afternoon';
                    $afternoonWfh = $wfh && $wfh->duration_type === 'Half-Afternoon';
                    $inOffice = in_array($dayStatus['status'], ['P', 'H'], true) || ($dayStatus['status'] === 'W' && $wfh && str_contains((string) $wfh->duration_type, 'Half'));
                    if ($isWorking && $inOffice && !isset($exemptIds[$emp->id])) {
                        $bio = $biometricMap[$emp->id][$dateStr] ?? null;
                        $out = $bio ? ($bio->last_out === $bio->last_punch ? substr($bio->last_out, 11, 8) : null)
                            : ($effectiveCheckOut ? Carbon::parse($effectiveCheckOut)->setTimezone('Asia/Kolkata')->format('H:i:s') : null);
                        // The day ends with the meeting when that is later than the last punch, or when there is no punch
                        if ($meetings && ($out || !$bio)) {
                            $out = max((string) $out, max(array_map(fn ($m) => $m['end']->format('H:i:s'), $meetings)));
                        }
                        $departure = $rules::departure($out, $dateStr, $nowIst, $afternoonLeave || $afternoonWfh,
                            $afternoonLeave ? (int) ($totalWorkingMinutes ?? $attendance?->total_working_minutes) : null);
                    }

                    $empData['daily_status'][] = [
                        'early_departure' => $departure['early'],
                        'short_hours' => $departure['short'],
                        'client_meetings' => array_map(fn ($m) => ['from' => $m['start']->format('H:i'), 'to' => $m['end']->format('H:i')], $meetings),
                        'date' => $dateStr,
                        'day_name' => $dInfo['day_name'],
                        'status' => $dayStatus['status'],
                        'leave_type' => $dayStatus['leave_type'] ?? null,
                        'is_late' => $dayStatus['is_late'],
                        'late_arrival' => $lateMinutes === null ? null : $arrivedAt->format('H:i'),
                        'late_minutes' => $lateMinutes,
                        'unapproved' => $unapproved, // LOP because nothing was approved, not a leave somebody granted
                        'has_essl' => $hasEssl,
                        'essl_first_in' => $checkInTime,
                        'essl_last_out' => $checkOutTime,
                        'check_in' => $effectiveCheckIn,
                        'check_out' => $effectiveCheckOut,
                        'total_working_minutes' => $totalWorkingMinutes ?? $attendance?->total_working_minutes,
                        'is_working_day' => (bool) $isWorking,
                        // approved WFH that day (Full / Half-Morning / Half-Afternoon), also when half-day leave decides the status
                        'wfh_type' => $wfh ? ($wfh->duration_type ?: 'Full') : null,
                        // the times above were clocked by hand in the portal (biometric times win when the day has both)
                        'is_manual' => !$hasEssl && in_array($attendance?->source, ['manual', 'wfh_manual'], true),
                    ];

                    // Update daily stats
                    // 'absent' = LOP days that are not in the leave history (the recorded ones are in lop_count)
                    if ($unapproved && !$leave) $dayStats['absent'] += $dayStatus['status'] === 'H' ? 0.5 : 1;
                    if ($dayStatus['status'] === 'OFF') $dayStats['holidays']++;
                    elseif ($dayStatus['status'] === 'W') {
                        $dayStats['wfh']++;
                        // wfh_count = WFH days in range (a request can span many days)
                        $wfhDayTotal += ($wfh && $wfh->duration_type && strpos($wfh->duration_type, 'Half') !== false) ? 0.5 : 1;
                    }
                    elseif ($dayStatus['status'] === 'H') $dayStats['half_day']++;
                    elseif ($dayStatus['status'] === 'P') {
                        $dayStats['present']++;
                        $dayStats['present_count']++;
                        if ($dayStatus['is_late']) {
                            $dayStats['late']++;
                            $dayStats['late_count']++;
                        }
                    }
                }

                $empData['working_days'] = $totalWorkingDaysInRange;
                $empData['essl_days_count'] = $esslDaysCount;
                $empData['summary'] = $dayStats;
                $empData['wfh_count'] = round($wfhDayTotal, 1);
                $clCount = $clDays; $slCount = $slDays; $lopCount = $lopDays;
                $empData['cl_count'] = round($clCount, 1);
                $empData['sl_count'] = round($slCount, 1);
                $empData['lop_count'] = round($lopCount, 1);
                $empData['p_count'] = $dayStats['present_count'];
                $empData['l_count'] = $dayStats['late_count'];
                $empData['total_leaves'] = round($clCount + $slCount + $lopCount, 1);
                $report[] = $empData;

                // Update summary stats
                $summaryStats['total_absent'] += $dayStats['absent'];
                $summaryStats['total_wfh'] += $dayStats['wfh'];
                $summaryStats['total_half_day'] += $dayStats['half_day'];
                $summaryStats['total_late'] += $dayStats['late'];
                $summaryStats['total_present'] += $dayStats['present'];
            }

            return response()->json([
                'status' => 'success',
                'period' => ['start_date' => $startDate, 'end_date' => $endDate],
                'late_limit' => substr($lateThresholdTimeStr, 0, 5),
                'summary' => $summaryStats,
                'data' => $report,
            ]);
        } catch (\Carbon\Exceptions\InvalidFormatException $e) {
            \Log::error('Invalid date format in attendance summary', ['error' => $e->getMessage()]);
            return response()->json(['message' => 'Invalid date format. Use YYYY-MM-DD.'], 422);
        } catch (\Exception $e) {
            \Log::error('Error generating attendance summary', ['error' => $e->getMessage(), 'trace' => $e->getTraceAsString()]);
            return response()->json(['message' => 'Error generating attendance summary: ' . $e->getMessage()], 500);
        }
    }

    /**
     * Calculate day status for an employee
     * Returns: 'P' = Present, 'A' = no attendance (attendanceSummary turns it into LOP leave), 'L' = Leave, 'W' = WFH, 'H' = Half Day
     * is_late: true if employee is marked as late
     *
     * Late logic:
     * - Normal day or Half-day Afternoon: first punch-in after 9:45 AM = Late
     * - Half-day Morning: first punch-in after 2:30 PM = Late
     * - WFH: no late marking
     */
    private function calculateDayStatus($userId, $dateStr, $leave, $wfh, $attendance, $lateThresholdTimeStr = '09:40:00', $isWorking = true): array
    {
        $isLate = false;
        $leaveType = null;

        // If on leave
        if ($leave) {
            $isHalfDay = $leave->duration_type && strpos($leave->duration_type, 'Half') !== false;
            $isMorningHalf = $leave->duration_type && strpos($leave->duration_type, 'Half-Morning') !== false;

            // Generate leave type abbreviation
            if ($leave->leaveType) {
                $typeName = $leave->leaveType->name ?? '';

                if (str_contains($typeName, 'Casual')) {
                    $leaveType = $isHalfDay ? ($isMorningHalf ? 'CLHM' : 'CLHE') : 'CL';
                } elseif (str_contains($typeName, 'Sick')) {
                    $leaveType = $isHalfDay ? ($isMorningHalf ? 'SLHM' : 'SLHE') : 'SL';
                } else {
                    $leaveType = $isHalfDay ? 'HLF' : 'LV';
                }
            }

            // Check if it's an LOP (unpaid leave)
            if ($leave->is_unpaid) {
                $leaveType = 'LOP';
            }

            // For half-day leave (morning), check if employee checked in after 2:30 PM
            // Otherwise (full day leave, half-day afternoon), no late marking for leave days
            if ($isHalfDay && $isMorningHalf && $attendance && $attendance->check_in_time && $isWorking) {
                $checkInTime = Carbon::parse($attendance->check_in_time)->setTimezone('Asia/Kolkata');
                $afternoonThreshold = Carbon::parse($dateStr . ' 14:30:00', 'Asia/Kolkata');

                if ($checkInTime->greaterThan($afternoonThreshold)) {
                    $isLate = true;
                }
            }

            return [
                'status' => $isHalfDay ? 'H' : 'L',
                'leave_type' => $leaveType,
                'is_late' => $isLate,
            ];
        }

        // If on WFH, mark as 'W' (no late marking for WFH)
        if ($wfh) {
            return [
                'status' => 'W',
                'leave_type' => 'WFH',
                'is_late' => false,
            ];
        }

        // No attendance record: 'A' on working days, OFF on weekends/holidays
        if (!$attendance) {
            return [
                'status' => $isWorking ? 'A' : 'OFF',
                'leave_type' => null,
                'is_late' => false,
            ];
        }

        // Check if late based on first check-in time on working days or weekdays
        $dayOfWeek = Carbon::parse($dateStr)->dayOfWeek;
        $isWeekday = ($dayOfWeek !== Carbon::SATURDAY && $dayOfWeek !== Carbon::SUNDAY);
        if (($isWorking || $isWeekday) && $attendance->check_in_time) {
            $checkInTime = Carbon::parse($attendance->check_in_time)->setTimezone('Asia/Kolkata');
            $lateThreshold = Carbon::parse($dateStr . ' ' . $lateThresholdTimeStr, 'Asia/Kolkata');

            if ($checkInTime->greaterThan($lateThreshold)) {
                $isLate = true;
            }
        }

        return [
            'status' => 'P',
            'leave_type' => null,
            'is_late' => $isLate,
        ];
    }

    public function todaysBirthdays(): JsonResponse
    {
        try {
            $today = Carbon::now();
            $todayMonth = $today->month;
            $todayDay = $today->day;

            // Fetch all active employees with birthdays today
            $birthdays = User::where('status', 'Active')
                ->whereNotNull('dob')
                ->where('dob', '!=', '')
                ->get()
                ->filter(function ($user) use ($todayMonth, $todayDay) {
                    $dob = Carbon::parse($user->dob);
                    return $dob->month === $todayMonth && $dob->day === $todayDay;
                })
                ->map(fn($user) => [
                    'id' => $user->id,
                    'first_name' => $user->first_name,
                    'last_name' => $user->last_name,
                    'profile_photo_path' => $user->profile_photo_path,
                ])
                ->values();

            return response()->json([
                'status' => 'success',
                'data' => $birthdays
            ]);
        } catch (\Exception $e) {
            \Log::error('Today\'s birthdays fetch error', ['error' => $e->getMessage()]);
            return response()->json([
                'status' => 'error',
                'message' => 'Failed to fetch birthdays'
            ], 500);
        }
    }
}
