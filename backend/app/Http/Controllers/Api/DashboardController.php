<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\User;
use App\Models\Holiday;
use App\Models\Announcement;
use App\Models\LeaveBalance;
use App\Models\LeaveRequest;
use Carbon\Carbon;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

class DashboardController extends Controller
{
    /**
     * Display the dashboard data for the authenticated user.
     */
    public function index(Request $request)
    {
        // Short per-user cache: repeated opens/refreshes within 30 s reuse the answer. The owner's own
        // leave/WFH/attendance changes clear it (AppServiceProvider), so people see their own actions at once.
        // The JSON text is cached, so the reply is byte-for-byte what the uncached call returns.
        $json = Cache::remember(self::cacheKey($request->user()->id), 30, fn () => $this->buildIndex($request)->getContent());

        return response($json, 200, ['Content-Type' => 'application/json']);
    }

    public static function cacheKey(int $userId): string
    {
        return 'dashboard:' . $userId;
    }

    private function buildIndex(Request $request)
    {
        $user = $request->user()->load(['team:id,name', 'roles:id,name']);
        
        // 1. User Profile & Service Duration
        $joiningDate = $user->joining_date ? Carbon::parse($user->joining_date) : Carbon::parse($user->created_at);
        $serviceDuration = null;
        $serviceDays = null;
        $serviceStats = null;
        if ($joiningDate) {
            $diff = $joiningDate->diff(Carbon::now());
            $serviceDuration = "{$diff->y} Years {$diff->m} Months {$diff->d} Days";
            $serviceDays = $joiningDate->diffInDays(Carbon::now());
            $serviceStats = [
                'years' => $diff->y,
                'months' => $diff->m,
                'days' => $diff->d
            ];
        }

        $todayStr = Carbon::today('Asia/Kolkata')->toDateString();

        $activeRecognitions = \App\Models\Recognition::where('user_id', $user->id)
            ->where('is_active', true)
            ->whereDate('start_date', '<=', $todayStr)
            ->whereDate('end_date', '>=', $todayStr)
            ->orderBy('created_at', 'desc')
            ->get();

        $team = $user->team;
        $teamLeadUser = ($team && $team->teamLead && $team->teamLead->id !== $user->id) ? $team->teamLead : null;
        $teamLeadData = null;
        if ($teamLeadUser) {
            $teamLeadData = [
                'id' => $teamLeadUser->id,
                'first_name' => $teamLeadUser->first_name,
                'last_name' => $teamLeadUser->last_name,
                'name' => trim($teamLeadUser->first_name . ' ' . ($teamLeadUser->last_name ?? '')),
                'email' => $teamLeadUser->email,
                'contact_number' => $teamLeadUser->contact_number,
                'profile_photo_path' => $teamLeadUser->profilePhotoUrl(),
                'designation' => $teamLeadUser->designation ?? 'Team Lead',
            ];
        }

        $profile = [
            'id' => $user->id,
            'email' => $user->email,
            'role' => $user->primaryRoleName(),
            'first_name' => $user->first_name,
            'last_name' => $user->last_name,
            'employee_code' => $user->employee_code,
            'designation' => $user->designation,
            'team' => $user->team->name ?? 'Unassigned',
            'team_id' => $user->team_id,
            'team_lead' => $teamLeadData,
            'joining_date' => $user->joining_date ?? $user->created_at,
            'service_duration' => $serviceDuration,
            'service_days' => $serviceDays,
            'service_stats' => $serviceStats,
            'active_recognition' => $activeRecognitions->first(),
            'active_recognitions' => $activeRecognitions,
            'profile_photo_path' => $user->profilePhotoUrl(),
        ];

        // Add Attendance Status
        $todayStr = Carbon::today('Asia/Kolkata')->toDateString();
        $todayAttendance = \App\Models\Attendance::where('user_id', $user->id)
            ->where('date', $todayStr)
            ->first();
        $profile['attendance_status'] = 'Not Punched In';
        $attendanceWidgetStatus = 'Not Checked In';
        
        if ($todayAttendance) {
            if ($todayAttendance->check_out_time) {
                $todayAttendance->last_out = $todayAttendance->check_out_time;
                $profile['attendance_status'] = 'Punched Out';
                $attendanceWidgetStatus = 'Checked Out';
            } else {
                $lastOutEvt = \App\Models\BiometricEvent::where('user_id', $user->id)
                    ->whereDate('local_punch_time', $todayStr)
                    ->where('direction', 'out')
                    ->orderBy('local_punch_time', 'desc')
                    ->first();
                if ($lastOutEvt) {
                    $todayAttendance->last_out = $lastOutEvt->utc_punch_time ?? $lastOutEvt->local_punch_time;
                }

                $openBreak = $todayAttendance->breaks()->whereNull('break_end')->first();
                if ($openBreak) {
                    $profile['attendance_status'] = 'On Break';
                    $attendanceWidgetStatus = 'On Break';
                } else {
                    $profile['attendance_status'] = 'Punched In';
                    $attendanceWidgetStatus = 'Checked In';
                }
            }
        } else {
            // Fallback to raw biometric events if cron hasn't processed Attendance yet
            $rawEvents = \App\Models\BiometricEvent::where('user_id', $user->id)
                ->whereDate('local_punch_time', $todayStr)
                ->orderBy('local_punch_time', 'desc')
                ->get();
            if ($rawEvents->isNotEmpty()) {
                $lastPunch = $rawEvents->first();
                if ($lastPunch->direction === 'in') {
                    $profile['attendance_status'] = 'Punched In';
                    $attendanceWidgetStatus = 'Checked In';
                } else {
                    $profile['attendance_status'] = 'Punched Out';
                    $attendanceWidgetStatus = 'Checked Out';
                }
            }
        }

        $lastOutTime = $todayAttendance?->last_out ?? $todayAttendance?->check_out_time;
        if (!$lastOutTime && isset($rawEvents) && $rawEvents->isNotEmpty()) {
            $lastOutEvt = $rawEvents->firstWhere('direction', 'out');
            if ($lastOutEvt) {
                $lastOutTime = $lastOutEvt->utc_punch_time ?? $lastOutEvt->local_punch_time;
            }
        }

        $attendanceWidgetData = [
            'status' => $attendanceWidgetStatus,
            'attendance' => $todayAttendance ? new \App\Http\Resources\AttendanceResource($todayAttendance) : null,
            'last_out' => $lastOutTime ? (new \Carbon\Carbon($lastOutTime))->setTimezone('Asia/Kolkata')->toIso8601String() : null,
        ];

        // 2. Leave Metrics
        $currentYear = Carbon::now()->year;

        $balance = LeaveBalance::where('user_id', $user->id)->first();

        $casualLeaveBalance = $balance ? $balance->casual_leave_balance : 0;
        $sickLeaveBalance = $balance ? $balance->sick_leave_balance : 0;
        $clCarryForward = $balance ? ($balance->cl_carry_forward ?? 0) : 0;

        // Calculate total leaves available
        $clTotal = 12 + $clCarryForward;
        $slTotal = 12;

        // Calculate used leaves from remaining balance
        $casualLeaveTaken = max(0, $clTotal - $casualLeaveBalance);
        $sickLeaveTaken = max(0, $slTotal - $sickLeaveBalance);

        // Calculate carry-forward expiry date (Dec 31 of current year if CF exists)
        $cfExpiryDate = null;
        if ($clCarryForward > 0 && $balance && $balance->cl_carry_forward_year) {
            $cfExpiryDate = Carbon::create($balance->cl_carry_forward_year + 1, 12, 31)->toDateString();
        }

        $totalLeavesTaken = LeaveRequest::where('user_id', $user->id)
            ->where('status', 'Approved')
            ->sum('days') ?? 0;

        $pendingLeaves = LeaveRequest::where('user_id', $user->id)
            ->where('status', 'Pending')
            ->count();

        $employeesOnLeaveTodayRequests = LeaveRequest::with('user:id,first_name,last_name', 'leaveType:id,name')
            ->where('status', 'Approved')
            ->where('start_date', '<=', $todayStr)
            ->where('end_date', '>=', $todayStr)
            ->get();

        $employeesOnLeaveTodayList = $employeesOnLeaveTodayRequests->map(function ($req) {
            return [
                'name' => $req->user->first_name . ' ' . $req->user->last_name,
                'leave_type' => $req->leaveType ? $req->leaveType->name : 'Leave'
            ];
        });

        $leaveMetrics = [
            'cl_total' => $clTotal,
            'cl_used' => $casualLeaveTaken,
            'sl_total' => $slTotal,
            'sl_used' => $sickLeaveTaken,
            'cl_carry_forward' => max(0, $clCarryForward),
            'cf_expiry_date' => $cfExpiryDate,
            'casual_leave_balance' => max(0, $casualLeaveBalance),
            'sick_leave_balance' => max(0, $sickLeaveBalance),
            'total_leaves_taken' => max(0, $totalLeavesTaken),
            'pending_leaves' => $pendingLeaves,
            'employees_on_leave_today' => $employeesOnLeaveTodayRequests->count(),
            'employees_on_leave_today_list' => $employeesOnLeaveTodayList,
            'is_in_probation' => $user->isInProbation(),
            'probation_end_date' => $user->probationEndDate(),
        ];

        // 3. Widgets: Upcoming Holidays
        $upcomingHolidays = Holiday::where('date', '>=', Carbon::today('Asia/Kolkata'))
            ->orderBy('date', 'asc')
            ->take(6)
            ->get(['id', 'name', 'date', 'type', 'description', 'image_url']);

        // 4. Widgets: Latest Company Updates
        $latestUpdates = Announcement::where(function ($query) {
                $query->whereNull('expires_at')
                      ->orWhere('expires_at', '>', Carbon::now());
            })
            ->where(function ($query) {
                $query->whereNull('scheduled_at')
                      ->orWhere('scheduled_at', '<=', Carbon::now());
            })
            ->orderBy('is_pinned', 'desc')
            ->orderBy('created_at', 'desc')
            ->take(5)
            ->get(['title', 'category', 'created_at', 'is_pinned']);

        // 5. Celebrations (birthdays in the next 14 days, work anniversaries in the next 30)
        // Note: Cache key includes date to auto-invalidate daily
        $cacheKey = 'dashboard_celebrations_30_' . Carbon::today('Asia/Kolkata')->toDateString();
        $celebrations = Cache::remember($cacheKey, now()->addHours(24), function () {
            $today = Carbon::today('Asia/Kolkata');
            $nextWeek = Carbon::today('Asia/Kolkata')->addDays(14);

            $allActiveUsers = User::where('status', 'Active')->get(['first_name', 'last_name', 'dob', 'joining_date']);

            $birthdays = [];
            $anniversaries = [];

            foreach ($allActiveUsers as $u) {
                if ($u->dob) {
                    $dobThisYear = Carbon::parse($u->dob)->setYear($today->year);
                    if ($dobThisYear->isBetween($today, $nextWeek)) {
                        $birthdays[] = [
                            'name' => "{$u->first_name} {$u->last_name}",
                            'date' => $dobThisYear->toDateString(),
                        ];
                    }
                }
                if ($u->joining_date) {
                    $joined = Carbon::parse($u->joining_date);
                    $next = $joined->copy()->setYear($today->year);
                    if ($next->toDateString() < $today->toDateString()) {
                        $next->addYear(); // in December the coming anniversaries fall in the next year
                    }
                    $years = $next->year - $joined->year;
                    // The joining day itself (0 years of service) does not count
                    if ($years > 0 && $next->toDateString() <= $today->copy()->addDays(30)->toDateString()) {
                        $anniversaries[] = [
                            'name' => "{$u->first_name} {$u->last_name}",
                            'date' => $next->toDateString(),
                            'years' => $years,
                        ];
                    }
                }
            }

            usort($birthdays, fn($a, $b) => $a['date'] <=> $b['date']);
            usort($anniversaries, fn($a, $b) => $a['date'] <=> $b['date']);

            return ['birthdays' => $birthdays, 'anniversaries' => $anniversaries];
        });

        $birthdays = $celebrations['birthdays'];
        $anniversaries = $celebrations['anniversaries'];

        $upcomingDays = (int) (\App\Models\SystemSetting::where('key', 'upcoming_birthdays_days')->value('value') ?? 30);
        $upcomingBirthdays = [];
        
        $today = Carbon::today('Asia/Kolkata');
        $targetDate = Carbon::today('Asia/Kolkata')->addDays($upcomingDays);
        
        $fullUsers = User::with('team:id,name')->where('status', 'Active')->get(['id', 'first_name', 'last_name', 'dob', 'designation', 'team_id', 'profile_photo_path']);

        foreach ($fullUsers as $u) {
            if ($u->dob) {
                $dobThisYear = Carbon::parse($u->dob)->setYear($today->year);

                // If birthday has passed this year, check next year
                if ($dobThisYear->isBefore($today)) {
                    $dobThisYear->addYear();
                }

                if ($dobThisYear->between($today, $targetDate)) {
                    $daysRemaining = $today->diffInDays($dobThisYear);
                    $upcomingBirthdays[] = [
                        'id' => $u->id,
                        'name' => "{$u->first_name} {$u->last_name}",
                        'designation' => $u->designation,
                        'department' => $u->team ? $u->team->name : 'Unassigned',
                        'date' => $dobThisYear->toDateString(),
                        'days_remaining' => $daysRemaining,
                        'profile_photo_path' => $u->profilePhotoUrl(),
                    ];
                }
            }
        }
        
        usort($upcomingBirthdays, fn($a, $b) => $a['days_remaining'] <=> $b['days_remaining']);

        // 6. Charts: Leave usage by month for the current year
        $leaveRequests = LeaveRequest::where('user_id', $user->id)
            ->where('status', 'Approved')
            ->whereBetween('start_date', ["$currentYear-01-01", "$currentYear-12-31"])
            ->get(['start_date', 'days']);

        $monthlyLeaves = array_fill(1, 12, 0); // Initialize all months to 0
        foreach ($leaveRequests as $req) {
            $month = (int) Carbon::parse($req->start_date)->format('n');
            $monthlyLeaves[$month] += $req->days;
        }

        $chartData = [];
        for ($m = 1; $m <= 12; $m++) {
            $chartData[] = [
                'name' => Carbon::create()->month($m)->format('M'),
                'leaves' => $monthlyLeaves[$m]
            ];
        }

        // 7. Recent Activities
        $recentActivities = $request->user()->notifications()
            ->latest()
            ->take(6)
            ->get()
            ->map(function ($notification) {
                return [
                    'id' => $notification->id,
                    'type' => class_basename($notification->type),
                    'data' => $notification->data,
                    'created_at' => $notification->created_at,
                    'read_at' => $notification->read_at,
                ];
            });

        // Today off-day info (holiday set by admin, or weekend not overridden as a working day)
        $todayCarbon = Carbon::today('Asia/Kolkata');
        $todayHoliday = Holiday::where('date', $todayStr)->first();
        $isWeekendOff = $todayCarbon->isWeekend()
            && !\App\Models\WorkingDaysOverride::whereDate('date', $todayStr)->exists();
        $todayOff = [
            'is_off' => (bool) ($todayHoliday || $isWeekendOff),
            'type' => $todayHoliday ? 'holiday' : ($isWeekendOff ? 'weekend' : null),
            'name' => $todayHoliday ? $todayHoliday->name : ($isWeekendOff ? $todayCarbon->format('l') : null),
        ];

        $responseData = [
            'profile' => $profile,
            'attendance_widget_data' => $attendanceWidgetData,
            'leave_metrics' => $leaveMetrics,
            'widgets' => [
                'today_off' => $todayOff,
                'upcoming_holidays' => $upcomingHolidays,
                'company_updates' => $latestUpdates,
                'birthdays' => $birthdays,
                'anniversaries' => $anniversaries,
                'upcoming_birthdays' => $upcomingBirthdays,
            ],
            'charts' => [
                'leaves_by_month' => $chartData
            ],
            'recent_activities' => $recentActivities,
            'issue_metrics' => [
                'total_open' => \App\Models\Issue::where('status', 'Open')->count(),
            ],
        ];

        $isTeamLead = $user->hasRole('Team Lead') || \App\Models\Team::where('team_lead_id', $user->id)->exists();

        $responseData['widgets']['my_requests'] = $user->hasRole('Super Admin') ? [] : $this->myRequests($user);
        $responseData['widgets']['teams'] = $user->hasRole('Super Admin') ? [] : $this->teamWidgets($user, $isTeamLead, $todayStr);

        if ($user->hasRole('Super Admin') || $isTeamLead) {
            $totalEmployees = User::where('status', 'Active')->count();
            $yesterdayStr = Carbon::yesterday()->toDateString();
            
            // Calculate present list using Attendance table merged with BiometricEvent entries
            $attendanceUserIdsToday = \App\Models\Attendance::where('date', $todayStr)
                ->whereNotNull('check_in_time')
                ->pluck('user_id')
                ->toArray();

            $biometricUserIdsToday = \App\Models\BiometricEvent::whereNotNull('user_id')
                ->whereDate('local_punch_time', $todayStr)
                ->distinct()
                ->pluck('user_id')
                ->toArray();

            $presentUserIdsToday = array_values(array_unique(array_merge($attendanceUserIdsToday, $biometricUserIdsToday, \App\Services\ClientMeetingService::startedToday())));

            $presentTodayList = User::whereIn('id', $presentUserIdsToday)
                ->with('team:id,name')
                ->orderBy('first_name')
                ->get(['id', 'first_name', 'last_name', 'employee_code', 'designation', 'profile_photo_path', 'team_id'])
                ->map(function ($u) {
                    return [
                        'id' => $u->id,
                        'first_name' => $u->first_name,
                        'last_name' => $u->last_name,
                        'name' => $u->first_name . ' ' . $u->last_name,
                        'employee_code' => $u->employee_code,
                        'designation' => $u->designation ?? 'Employee',
                        'profile_photo_path' => $u->profile_photo_path,
                        'team' => $u->team ? ['id' => $u->team->id, 'name' => $u->team->name] : null,
                    ];
                });

            $presentToday = count($presentUserIdsToday);
            
            $attYesterday = \App\Models\Attendance::where('date', $yesterdayStr)
                ->whereNotNull('check_in_time')
                ->pluck('user_id')
                ->toArray();
            $bioYesterday = \App\Models\BiometricEvent::whereNotNull('user_id')
                ->whereDate('local_punch_time', $yesterdayStr)
                ->distinct()
                ->pluck('user_id')
                ->toArray();
            $presentYesterday = count(array_unique(array_merge($attYesterday, $bioYesterday)));
            
            $attendanceTrend = 0;
            if ($presentYesterday > 0) {
                $attendanceTrend = round((($presentToday - $presentYesterday) / $presentYesterday) * 100);
            }

            // $presentTodayList is already calculated above

            // Only count APPROVED leave requests for today (excluding WFH leave types to prevent double counting)
            $onLeaveTodayRequests = LeaveRequest::with(['user:id,first_name,last_name,employee_code,designation,profile_photo_path,team_id', 'user.team:id,name', 'leaveType:id,name'])
                ->where('status', 'Approved')
                ->whereDate('start_date', '<=', $todayStr)
                ->whereDate('end_date', '>=', $todayStr)
                ->whereDoesntHave('leaveType', function ($q) {
                    $q->where('name', 'like', '%WFH%')
                      ->orWhere('name', 'like', '%Work From Home%');
                })
                ->get()
                ->unique('user_id');

            // From 9:30 on, people without a punch and without approval are on leave (LOP); arriving takes them off the list.
            $unapprovedIds = array_keys(app(\App\Services\UnapprovedLeaveService::class)->forDate($todayStr), 'full', true);
            $unapprovedLeave = User::whereIn('id', $unapprovedIds)->with('team:id,name')->orderBy('first_name')->get()
                ->map(fn ($u) => (new LeaveRequest(['user_id' => $u->id]))->setRelation('user', $u)
                    ->setRelation('leaveType', new \App\Models\LeaveType(['name' => 'Leave (LOP)'])));
            $onLeaveTodayRequests = $onLeaveTodayRequests->toBase()->concat($unapprovedLeave);

            $onLeaveToday = $onLeaveTodayRequests->count();
            $onLeaveTodayList = $onLeaveTodayRequests->map(function ($req) {
                $u = $req->user;
                return [
                    'id' => $u?->id,
                    'first_name' => $u?->first_name,
                    'last_name' => $u?->last_name,
                    'name' => $u ? ($u->first_name . ' ' . $u->last_name) : 'Unknown',
                    'employee_code' => $u?->employee_code,
                    'designation' => $u?->designation ?? 'Employee',
                    'profile_photo_path' => $u?->profile_photo_path,
                    'team' => $u?->team ? ['id' => $u->team->id, 'name' => $u->team->name] : null,
                    'leave_type' => $req->leaveType ? $req->leaveType->name : 'Leave'
                ];
            })->values();

            // Only count APPROVED WFH requests for today
            $wfhTodayRequests = \App\Models\WfhRequest::with(['user:id,first_name,last_name,employee_code,designation,profile_photo_path,team_id', 'user.team:id,name'])
                ->where('status', 'Approved')
                ->where(function ($q) use ($todayStr) {
                    $q->whereDate('start_date', '<=', $todayStr)
                      ->whereDate('end_date', '>=', $todayStr)
                      ->orWhereDate('wfh_date', $todayStr);
                })
                ->get()
                ->unique('user_id');

            $wfhToday = $wfhTodayRequests->count();
            $wfhTodayList = $wfhTodayRequests->map(function ($req) {
                $u = $req->user;
                return [
                    'id' => $u?->id,
                    'first_name' => $u?->first_name,
                    'last_name' => $u?->last_name,
                    'name' => $u ? ($u->first_name . ' ' . $u->last_name) : 'Unknown',
                    'employee_code' => $u?->employee_code,
                    'designation' => $u?->designation ?? 'Employee',
                    'profile_photo_path' => $u?->profile_photo_path,
                    'team' => $u?->team ? ['id' => $u->team->id, 'name' => $u->team->name] : null,
                    'leave_type' => 'WFH'
                ];
            })->values();
                
            $pendingGlobalRequests = 0;
            if ($user->hasRole('Super Admin') || $user->hasRole('HR')) {
                try {
                    $pendingLeaves = LeaveRequest::where(function ($mainQ) {
                        $mainQ->where(function ($subQ) {
                            $subQ->where('admin_status', 'Pending')
                                 ->where('status', 'Pending')
                                 ->where(function ($q) {
                                     $q->whereIn('tl_status', ['Approved', 'Not Required'])
                                       ->orWhereColumn('start_date', 'end_date');
                                 });
                        })->orWhere('pending_lop_conversion', true);
                    })->count();

                    $pendingWfh = \App\Models\WfhRequest::where('admin_status', 'Pending')
                        ->whereIn('tl_status', ['Approved', 'Not Required'])
                        ->where('status', 'Pending')->count();
                    $pendingGlobalRequests = $pendingLeaves + $pendingWfh;
                } catch (\Exception $e) {
                    \Log::warning('Failed to count pending requests: ' . $e->getMessage());
                    $pendingGlobalRequests = 0;
                }
            } elseif ($isTeamLead) {
                $primary = collect($responseData['widgets']['teams'])->where('is_primary', true);
                $pendingGlobalRequests = $primary->sum('pending_count');
                $first = $primary->firstWhere('id', $user->team_id) ?? $primary->first();
                $responseData['widgets']['pending_approvals'] = $first['pending_approvals'] ?? [];
                $responseData['widgets']['team_members'] = $first['team_members'] ?? [];
            }

            // Global Activity Feed (optimized with LIMIT)
            $twoDaysAgo = \Carbon\Carbon::today('Asia/Kolkata')->subDays(2);

            $recentLeaves = LeaveRequest::with('user:id,first_name,last_name')
                ->where('created_at', '>=', $twoDaysAgo)
                ->latest()
                ->limit(5)
                ->get()
                ->map(function($l) {
                    return [
                        'type' => 'leave',
                        'message' => $l->user->first_name . ' applied for leave',
                        'date' => $l->created_at
                    ];
                });

            $recentUsers = User::with('team:id,name')
                ->where('created_at', '>=', $twoDaysAgo)
                ->latest()
                ->limit(5)
                ->get()
                ->map(function($u) {
                    $teamName = $u->team ? $u->team->name : 'the company';
                    return [
                        'type' => 'user',
                        'message' => $u->first_name . ' joined ' . $teamName,
                        'date' => $u->created_at
                    ];
                });

            $recentPolicies = \App\Models\HrPolicy::where('created_at', '>=', $twoDaysAgo)
                ->latest()
                ->limit(5)
                ->get()
                ->map(function($p) {
                    return [
                        'type' => 'policy',
                        'message' => 'New policy published: ' . $p->title,
                        'date' => $p->created_at
                    ];
                });

            $globalFeed = collect($recentLeaves)->merge($recentUsers)->merge($recentPolicies)
                ->sortByDesc('date')
                ->take(8)
                ->values();
                
            // For Super Admin, add additional widgets
            if ($user->hasRole('Super Admin')) {
                try {
                    // Critical Alerts
                    $criticalAlerts = [];
                    $absenceRate = ($totalEmployees > 0) ? round((($totalEmployees - $presentToday) / $totalEmployees) * 100) : 0;
                    if ($absenceRate > 30 && Carbon::now('Asia/Kolkata')->format('H:i') >= \App\Services\UnapprovedLeaveService::DAY_START) {
                        $criticalAlerts[] = [
                            'id' => 'absence_high',
                            'message' => "Low attendance: {$absenceRate}% of employees have not checked in today"
                        ];
                    }
                    if ($pendingGlobalRequests > 10) {
                        $criticalAlerts[] = [
                            'id' => 'pending_high',
                            'message' => "{$pendingGlobalRequests} leave/WFH requests pending approval"
                        ];
                    }

                    // Audit Logs
                    $auditLogs = \App\Models\AuditLog::with('user:id,first_name,last_name')
                        ->latest()
                        ->take(10)
                        ->get(['id', 'user_id', 'action', 'model_type', 'model_id', 'created_at'])
                        ->map(function($log) {
                            return [
                                'id' => $log->id,
                                'action' => $log->action ?? 'System',
                                // audit_logs has no description column; build one from what it does store
                                'description' => trim(($log->model_type ? class_basename($log->model_type) : '') . ($log->model_id ? " #{$log->model_id}" : '')) ?: 'No details',
                                'user_name' => ($log->user ? $log->user->first_name . ' ' . $log->user->last_name : 'System'),
                                'created_at' => $log->created_at
                            ];
                        });

                    $responseData['widgets']['critical_alerts'] = $criticalAlerts;
                    $responseData['widgets']['recent_audit_logs'] = $auditLogs;
                    $responseData['widgets']['total_employees'] = $totalEmployees;
                    $responseData['widgets']['active_employees'] = $presentToday;
                    $responseData['widgets']['on_leave_today'] = $onLeaveToday;
                    $responseData['widgets']['pending_leave_requests'] = $pendingGlobalRequests;
                } catch (\Exception $e) {
                    \Log::error('Super Admin dashboard widgets error: ' . $e->getMessage(), [
                        'trace' => $e->getTraceAsString()
                    ]);
                    // Return widgets without admin-specific data to prevent complete failure
                    $responseData['widgets']['critical_alerts'] = [];
                    $responseData['widgets']['recent_audit_logs'] = [];
                }
            }

            $responseData['admin_data'] = [
                'kpis' => [
                    'total_employees' => $totalEmployees,
                    'present_today' => $presentToday,
                    'present_today_list' => $presentTodayList,
                    'on_leave_today' => $onLeaveToday,
                    'on_leave_today_list' => $onLeaveTodayList,
                    'wfh_today' => $wfhToday,
                    'wfh_today_list' => $wfhTodayList,
                    'pending_requests' => $pendingGlobalRequests,
                    'trends' => [
                        'employees' => '+2%',
                        'attendance' => ($attendanceTrend > 0 ? '+' : '') . $attendanceTrend . '%'
                    ]
                ],
                'activity_feed' => $globalFeed
            ];
        }

        return response()->json($responseData);
    }

    public function activities(Request $request)
    {
        // Limit to last 30 days and paginate efficiently
        $thirtyDaysAgo = Carbon::now()->subDays(30);
        $perPage = 15;
        $page = $request->input('page', 1);

        $recentLeaves = LeaveRequest::with('user:id,first_name,last_name')
            ->where('created_at', '>=', $thirtyDaysAgo)
            ->latest()
            ->limit(50)
            ->get()
            ->map(function($l) {
                return [
                    'type' => 'leave',
                    'message' => $l->user->first_name . ' applied for leave',
                    'date' => $l->created_at
                ];
            });

        $recentUsers = User::with('team:id,name')
            ->where('created_at', '>=', $thirtyDaysAgo)
            ->latest()
            ->limit(50)
            ->get()
            ->map(function($u) {
                $teamName = $u->team ? $u->team->name : 'the company';
                return [
                    'type' => 'user',
                    'message' => $u->first_name . ' joined ' . $teamName,
                    'date' => $u->created_at
                ];
            });

        $recentPolicies = \App\Models\HrPolicy::where('created_at', '>=', $thirtyDaysAgo)
            ->latest()
            ->limit(50)
            ->get()
            ->map(function($p) {
                return [
                    'type' => 'policy',
                    'message' => 'New policy published: ' . $p->title,
                    'date' => $p->created_at
                ];
            });

        $globalFeed = collect($recentLeaves)->merge($recentUsers)->merge($recentPolicies)
            ->sortByDesc('date')
            ->values();

        $paginatedItems = new \Illuminate\Pagination\LengthAwarePaginator(
            $globalFeed->forPage($page, $perPage)->values(),
            $globalFeed->count(),
            $perPage,
            $page,
            ['path' => \Illuminate\Pagination\Paginator::resolveCurrentPath()]
        );

        return response()->json($paginatedItems);
    }

    /**
     * Today's status and open requests of every team the person leads. Primary teams come first; the own team counts
     * as primary for a Team Lead. Secondary teams are for information: someone else decides their requests.
     */
    private function teamWidgets(User $user, bool $isTeamLead, string $today): array
    {
        $secondary = $user->secondaryTeamIds();
        $ids = $user->watchedTeamIds();
        if ($isTeamLead && $user->team_id) {
            $ids[] = (int) $user->team_id;
        }
        if (!$ids) {
            return [];
        }

        $members = User::whereIn('team_id', $ids)->where('status', 'Active')->orderBy('first_name')
            ->get(['id', 'team_id', 'first_name', 'last_name', 'employee_code', 'designation', 'profile_photo_path']);
        $userIds = $members->pluck('id');
        $in = \App\Models\Attendance::whereIn('user_id', $userIds)->where('date', $today)->whereNotNull('check_in_time')->pluck('user_id')
            ->merge(\App\Models\BiometricEvent::whereIn('user_id', $userIds)->whereDate('local_punch_time', $today)->where('direction', 'in')->pluck('user_id'))
            ->merge(\App\Services\ClientMeetingService::startedToday())
            ->flip();
        $status = [];
        foreach (LeaveRequest::with('leaveType:id,name')->whereIn('user_id', $userIds)->where('status', 'Approved')
            ->where('start_date', '<=', $today)->where('end_date', '>=', $today)->get() as $leave) {
            $status[$leave->user_id] = preg_match('/wfh|work from home/i', $leave->leaveType->name ?? '') ? 'WFH' : 'On Leave';
        }
        foreach (\App\Models\WfhRequest::whereIn('user_id', $userIds)->where('status', 'Approved')
            ->where(fn ($q) => $q->where(fn ($r) => $r->whereDate('start_date', '<=', $today)->whereDate('end_date', '>=', $today))
                ->orWhereDate('wfh_date', $today))->pluck('user_id') as $id) {
            $status[$id] ??= 'WFH';
        }

        foreach (app(\App\Services\UnapprovedLeaveService::class)->forDate($today, $userIds->all()) as $id => $portion) {
            $status[$id] ??= $portion === 'half' ? 'Half Day Leave (LOP)' : 'On Leave (LOP)';
        }

        $row = fn ($r, string $type) => [
            'id' => $r->id,
            'user_id' => $r->user_id,
            'employee_name' => trim("{$r->user->first_name} {$r->user->last_name}"),
            'leave_type' => $type,
            'start_date' => $r->start_date ?? $r->wfh_date,
            'end_date' => $r->end_date ?? $r->wfh_date ?? $r->start_date,
            'created_at' => $r->created_at,
        ];
        $open = fn ($query) => $query->with('user:id,first_name,last_name')->whereIn('user_id', $userIds)
            ->where('tl_status', 'Pending')->where('status', 'Pending')->latest()->get();
        $pending = $open(LeaveRequest::with('leaveType:id,name'))->map(fn ($r) => $row($r, $r->leaveType->name ?? 'Leave') + ['kind' => 'leave', 'days' => (float) $r->days])
            ->concat($open(\App\Models\WfhRequest::query())->map(fn ($r) => $row($r, 'Work from home') + ['kind' => 'wfh', 'days' => (float) $r->days_count]))
            ->sortByDesc('created_at');

        return \App\Models\Team::with('teamLead:id,first_name,last_name')->whereIn('id', $ids)->orderBy('name')->get()
            ->map(function ($team) use ($user, $secondary, $members, $in, $status, $pending) {
                $mine = $members->where('team_id', $team->id);
                $waiting = $pending->whereIn('user_id', $mine->pluck('id')->all());

                return [
                    'id' => $team->id,
                    'name' => $team->name,
                    'is_primary' => (int) $team->team_lead_id === $user->id || !in_array($team->id, $secondary, true),
                    'team_lead' => $team->teamLead ? trim("{$team->teamLead->first_name} {$team->teamLead->last_name}") : null,
                    'pending_count' => $waiting->count(),
                    'pending_approvals' => $waiting->take(5)->values(),
                    'team_members' => $mine->map(fn ($m) => [
                        'id' => $m->id,
                        'name' => "{$m->first_name} {$m->last_name}",
                        'first_name' => $m->first_name,
                        'last_name' => $m->last_name,
                        'employee_code' => $m->employee_code,
                        'designation' => $m->designation,
                        'profile_photo_path' => $m->profilePhotoUrl(),
                        'status' => $status[$m->id] ?? ($in->has($m->id) ? 'Present' : 'Not Checked In'),
                        'checked_in' => $in->has($m->id),
                    ])->values(),
                ];
            })
            ->sortByDesc('is_primary')->values()->all();
    }

    /**
     * The person's newest leave and WFH requests with their approval stages, open requests first.
     * A stage is completed, active, pending or rejected; a stage nobody has to decide is left out.
     */
    private function myRequests(User $user): array
    {
        $latest = fn ($query) => $query->with('approver:id,first_name,last_name')->where('user_id', $user->id)
            ->where('status', '!=', 'Cancelled')->latest()->latest('id')->limit(5)->get();
        $applicant = $user->withoutRelations(); // the dashboard's copy of the team has no team lead
        $name = fn ($u) => trim("{$u->first_name} {$u->last_name}");

        return $latest(LeaveRequest::with('leaveType:id,name'))->map(fn ($r) => ['leave', $r])
            ->concat($latest(\App\Models\WfhRequest::query())->map(fn ($r) => ['wfh', $r]))
            ->sortBy([fn ($a, $b) => ($b[1]->status === 'Pending') <=> ($a[1]->status === 'Pending'), fn ($a, $b) => $b[1]->created_at <=> $a[1]->created_at])
            ->take(5)
            ->map(function ($item) use ($applicant, $name) {
                [$kind, $r] = $item;
                $start = $r->start_date ?? $r->wfh_date;
                $end = $r->end_date ?? $start;
                $by = $r->approver ? 'By ' . $name($r->approver) : null;
                $steps = [['title' => 'Request sent', 'state' => 'completed', 'at' => $r->created_at, 'detail' => null]];
                $open = $r->status === 'Pending';

                if ($r->tl_status && $r->tl_status !== 'Not Required' && ($open || $r->tl_status !== 'Pending')) {
                    $waitingFor = null;
                    if ($r->tl_status === 'Pending') {
                        $action = $kind === 'wfh' ? 'wfh' : ($start === $end ? 'leave_single_day' : 'leave_multi_day');
                        $ids = \App\Services\ApprovalRoutingService::resolve($applicant, $action, (float) ($kind === 'wfh' ? $r->days_count : $r->days))['approver_user_ids'] ?? [];
                        $people = $ids ? User::whereIn('id', $ids)->get(['id', 'first_name', 'last_name']) : collect([$applicant->teamLead()])->filter();
                        $waitingFor = $people->isNotEmpty() ? 'Waiting for ' . $people->map($name)->implode(' or ') : null;
                    }
                    $steps[] = [
                        'title' => 'Team Lead approval',
                        'state' => ['Approved' => 'completed', 'Rejected' => 'rejected'][$r->tl_status] ?? 'active',
                        'at' => null,
                        'detail' => $waitingFor ?? ($r->tl_status === 'Rejected' || $r->admin_status === 'Not Required' ? $by : null),
                    ];
                }
                if ($r->admin_status !== 'Not Required' && $r->tl_status !== 'Rejected') {
                    $first = $open && $r->tl_status === 'Pending';
                    $steps[] = [
                        'title' => 'Final approval',
                        'state' => ['Approved' => 'completed', 'Rejected' => 'rejected'][$r->status] ?? ($first ? 'pending' : 'active'),
                        'at' => null,
                        'detail' => $open ? ($first ? 'After Team Lead approval' : 'Waiting for the Admin') : $by,
                    ];
                }

                return [
                    'id' => "{$kind}-{$r->id}",
                    'title' => $kind === 'wfh' ? 'Work from home' : ($r->leaveType->name ?? 'Leave'),
                    'start_date' => $start,
                    'end_date' => $end,
                    'steps' => $steps,
                ];
            })->values()->all();
    }
}
