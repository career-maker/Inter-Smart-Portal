<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\LeaveRequest;
use App\Models\LeaveBalance;
use App\Models\LeaveLedger;
use App\Models\LeaveAuditLog;
use App\Models\WorkingDaysOverride;
use App\Models\Holiday;
use App\Models\User;
use App\Http\Requests\StoreLeaveRequest;
use App\Http\Requests\UpdateLeaveStatusRequest;
use App\Notifications\LeaveRequestNotification;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Carbon\Carbon;

class LeaveRequestController extends Controller
{
    public function index(Request $request)
    {
        $user = $request->user();
        $query = LeaveRequest::with(['user', 'leaveType', 'approver'])
            ->select('leave_requests.*', 'attachment_link');

        // Check for delegated employee approver overrides
        $allOverrides = \App\Models\EmailSetting::getByKey('employee_overrides', []);
        $routingApproverApplicantIds = \App\Services\ApprovalRoutingService::getDelegatedApplicantIdsForApprover($user);

        $delegatedEmployeeIds = collect($allOverrides)
            ->filter(function ($item) use ($user) {
                return ($item['enabled'] ?? true) && (
                    (int)($item['approver_user_id'] ?? 0) === (int)$user->id ||
                    (int)($item['approver_user_id_2'] ?? 0) === (int)$user->id
                );
            })
            ->pluck('user_id')
            ->concat($routingApproverApplicantIds)
            ->unique()
            ->values()
            ->all();

        $redirectedAwayEmployeeIds = collect($allOverrides)
            ->filter(function ($item) use ($user) {
                return ($item['enabled'] ?? true) &&
                    (!empty($item['approver_user_id']) || !empty($item['approver_user_id_2'])) &&
                    (int)($item['approver_user_id'] ?? 0) !== (int)$user->id &&
                    (int)($item['approver_user_id_2'] ?? 0) !== (int)$user->id;
            })
            ->pluck('user_id')
            ->unique()
            ->values()
            ->all();

        if (!empty($delegatedEmployeeIds)) {
            // Auto-heal pending requests submitted while TL was misconfigured as 'Not Required'
            LeaveRequest::whereIn('user_id', $delegatedEmployeeIds)
                ->where('status', 'Pending')
                ->where('tl_status', 'Not Required')
                ->where('admin_status', 'Pending')
                ->update(['tl_status' => 'Pending']);

            // Auto-generate missing in-app notifications for this approver
            try {
                $pendingRequests = LeaveRequest::with(['user', 'leaveType'])
                    ->whereIn('user_id', $delegatedEmployeeIds)
                    ->where('status', 'Pending')
                    ->where('tl_status', 'Pending')
                    ->get();
                foreach ($pendingRequests as $pr) {
                    $hasNotif = \Illuminate\Support\Facades\DB::table('notifications')
                        ->where('notifiable_id', $user->id)
                        ->where('type', \App\Notifications\LeaveRequestNotification::class)
                        ->where('data', 'like', '%"leave_request_id":' . $pr->id . '%')
                        ->exists();
                    if (!$hasNotif) {
                        $fullName = "{$pr->user->first_name} {$pr->user->last_name}";
                        $typeName = $pr->leaveType->name ?? 'Leave';
                        $msg = "{$fullName} has submitted a new {$typeName} request ({$pr->start_date} to {$pr->end_date}).";
                        $user->notify(new \App\Notifications\LeaveRequestNotification('submitted', $pr, $msg));
                    }
                }
            } catch (\Throwable $e) {}
        }

        if ($user->hasRole('Super Admin') || $user->hasRole('HR')) {
            if ($request->has('status') && $request->status === 'Pending') {
                $query->where(function ($mainQ) {
                    $mainQ->where(function ($subQ) {
                        $subQ->where('admin_status', 'Pending')
                             ->where('status', 'Pending')
                             ->where(function ($q) {
                                 $q->whereIn('tl_status', ['Approved', 'Not Required'])
                                   ->orWhereColumn('start_date', 'end_date')
                                   ->orWhereDoesntHave('user.team', function ($tq) {
                                       $tq->whereNotNull('team_lead_id');
                                   })
                                   ->orWhereHas('user', function ($uq) {
                                       $uq->whereNull('team_id');
                                   });
                             });
                    })->orWhere('pending_lop_conversion', true);
                });
            } elseif ($request->has('status')) {
                $query->where('status', $request->status);
            }
        } elseif ($user->hasRole('Team Lead') || in_array(strtolower($user->role ?? ''), ['team lead', 'lead'], true) || \App\Models\Team::where('team_lead_id', $user->id)->exists() || !empty($delegatedEmployeeIds)) {
            $ledTeamIds = \App\Models\Team::where('team_lead_id', $user->id)->pluck('id')->toArray();
            $allTeamIds = array_unique(array_filter(array_merge([$user->team_id], $ledTeamIds)));

            $query->where(function ($mainQ) use ($user, $allTeamIds, $delegatedEmployeeIds, $redirectedAwayEmployeeIds) {
                // Always include the approver's own leave records
                $mainQ->where('user_id', $user->id);

                if (!empty($allTeamIds)) {
                    $mainQ->orWhere(function ($subQ) use ($allTeamIds, $redirectedAwayEmployeeIds) {
                        $subQ->whereHas('user', fn($uq) => $uq->whereIn('team_id', $allTeamIds));
                        if (!empty($redirectedAwayEmployeeIds)) {
                            $subQ->whereNotIn('user_id', $redirectedAwayEmployeeIds);
                        }
                    });
                }
                if (!empty($delegatedEmployeeIds)) {
                    $mainQ->orWhereIn('user_id', $delegatedEmployeeIds);
                }
            });

            if ($request->has('status') && $request->status === 'Pending') {
                $query->where('tl_status', 'Pending')->where('status', 'Pending');
            } elseif ($request->has('status')) {
                $query->where('status', $request->status);
            }
        } else {
            $query->where('user_id', $user->id);
            if ($request->has('status')) {
                $query->where('status', $request->status);
            }
        }

        // Filter by Date Range
        if ($request->filled('from_date')) {
            $query->where('start_date', '>=', $request->from_date);
        }
        if ($request->filled('to_date')) {
            $query->where('end_date', '<=', $request->to_date);
        }

        // Filter by employee, department and how the entry was made; the role scope above still applies
        if ($request->filled('employee_id')) {
            $query->where('user_id', (int) $request->employee_id);
        }
        if ($request->filled('team_id')) {
            $query->whereHas('user', fn ($q) => $q->where('team_id', (int) $request->team_id));
        }
        if (in_array($request->input('source'), ['auto', 'applied'], true)) {
            $query->where('is_auto', $request->input('source') === 'auto');
        }

        // Filter by Type (casual, sick, lop)
        if ($request->filled('type')) {
            $type = $request->type;
            if ($type === 'casual') {
                $query->where('is_auto', false)->whereHas('leaveType', function ($q) {
                    $q->whereRaw('LOWER(name) LIKE ?', ['%casual%']);
                });
            } elseif ($type === 'sick') {
                $query->whereHas('leaveType', function ($q) {
                    $q->whereRaw('LOWER(name) LIKE ?', ['%sick%']);
                });
            } elseif ($type === 'lop') {
                $query->where('is_unpaid', true);
            }
        }

        // Filtered Totals
        // Clone the query to calculate totals before sorting and paginating
        $totalQuery = clone $query;
        // Only count approved leaves for totals
        $totalQuery->where('status', 'Approved');

        $filteredTotals = [
            'casual' => (float) (clone $totalQuery)->where('is_auto', false)->whereHas('leaveType', function ($q) {
                $q->whereRaw('LOWER(name) LIKE ?', ['%casual%']);
            })->sum(\DB::raw('COALESCE(actual_leave_days, days, 0)')),
            
            'sick' => (float) (clone $totalQuery)->whereHas('leaveType', function ($q) {
                $q->whereRaw('LOWER(name) LIKE ?', ['%sick%']);
            })->sum(\DB::raw('COALESCE(actual_leave_days, days, 0)')),
            
            'lop' => (float) (clone $totalQuery)->where('is_unpaid', true)->sum(\DB::raw('COALESCE(actual_leave_days, days, 0)')),
            
            'total' => (float) (clone $totalQuery)->sum(\DB::raw('COALESCE(actual_leave_days, days, 0)')),
        ];

        $perPage = (int) $request->input('per_page', 10);
        if ($request->boolean('all')) {
            $perPage = 500;
        }

        return response()->json([
            'data' => $query->orderBy('created_at', 'desc')->paginate($perPage),
            'filtered_totals' => $filteredTotals
        ]);
    }

    private function calculateLeaveImpact($user, $leaveTypeId, $startDateStr, $endDateStr, $durationType = 'Full')
    {
        $leaveType = \App\Models\LeaveType::find($leaveTypeId);
        $startDate = Carbon::parse($startDateStr);
        $endDate   = Carbon::parse($endDateStr);
        $today     = Carbon::today('Asia/Kolkata');

        $isCasual = str_contains(strtolower($leaveType->name ?? ''), 'casual');
        $isSick   = str_contains(strtolower($leaveType->name ?? ''), 'sick');
        $isHalf   = in_array($durationType, ['Half-Morning', 'Half-Afternoon']) || str_contains(strtolower($leaveType->name ?? ''), 'half');

        // Probation: all leave is LOP
        if ($user->isInProbation()) {
            $probationEnd = $user->probationEndDate();
            $totalDays    = $startDate->diffInDays($endDate) + 1;
            return [
                'actual_leave_days'      => $totalDays,
                'requested_working_days' => $totalDays,
                'sandwich_leave_days'    => 0,
                'penalty_lop_days'       => 0,
                'paid_casual_leave'      => 0,
                'paid_sick_leave'        => 0,
                'balance_lop_days'       => $totalDays,
                'total_lop_days'         => $totalDays,
                'is_unpaid'              => true,
                'has_lop'                => true,
                'is_partial'             => false,
                'unpaid_reason'          => "You are under probation. Paid benefits activate after " . Carbon::parse($probationEnd)->format('d M Y') . ".",
                'reasons'                => ["You are currently under probation. All leave is Unpaid (LOP)."],
                'is_probation'           => true,
                'probation_end_date'     => $probationEnd,
                'balance'                => $this->getBalancePreview($user, 0, 0),
            ];
        }

        // Load ALL configured holidays from DB (includes weekends stored as holidays,
        // company holidays, public holidays, festival holidays, etc.)
        $holidays        = Holiday::pluck('date')
                                  ->map(fn($d) => Carbon::parse($d)->format('Y-m-d'))
                                  ->toArray();
        $workingOverrides = WorkingDaysOverride::pluck('date')
                                  ->map(fn($d) => Carbon::parse($d)->format('Y-m-d'))
                                  ->toArray();

        $isWorkingDay = function (Carbon $date) use ($holidays, $workingOverrides): bool {
            $ds = $date->format('Y-m-d');
            if (in_array($ds, $workingOverrides)) return true;
            // A day is non-working if it is a weekend OR exists in the holiday table
            return !$date->isWeekend() && !in_array($ds, $holidays);
        };

        // ── Pre-scan: find first and last WORKING day in the leave range ───────
        // Sandwich leave only applies to non-working days that fall STRICTLY
        // BETWEEN two working leave days. Non-working days at the very start
        // or end of the leave block (with no working day before/after them in
        // the range) are NOT sandwich — they are just outside the leave block.
        //
        // Example: Leave Tue→Mon (Fri is holiday, Sat-Sun are weekend)
        //   Tue, Wed, Thu  → working     (before the non-working block)
        //   Fri, Sat, Sun  → non-working, BETWEEN Thu working and Mon working → sandwich
        //   Mon            → working
        //
        // Example: Leave Sat→Mon
        //   Sat, Sun → non-working, BEFORE the first working day (Mon) → NOT sandwich
        //   Mon      → working
        $firstWorkingDay = null;
        $lastWorkingDay  = null;
        $preScan = $startDate->copy()->startOfDay();
        while ($preScan->lte($endDate)) {
            if ($isWorkingDay($preScan)) {
                if ($firstWorkingDay === null) $firstWorkingDay = $preScan->copy();
                $lastWorkingDay = $preScan->copy();
            }
            $preScan->addDay();
        }

        // ── Pre-identify sandwich BLOCKS ────────────────────────────────────
        // Find continuous blocks of non-working days and mark adjacent working days
        // as sandwich working days (these become unpaid if surrounded by non-working days)
        $sandwichWorkingDays = [];

        $current = $startDate->copy()->startOfDay();
        while ($current->lte($endDate)) {
            if (!$isWorkingDay($current)) {
                // Found a non-working day, check if it's part of a block with working days on both sides
                $blockStart = $current->copy();
                $blockEnd = $current->copy();

                // Extend block to the right
                $checkRight = $current->copy()->addDay();
                while ($checkRight->lte($endDate) && !$isWorkingDay($checkRight)) {
                    $blockEnd = $checkRight->copy();
                    $checkRight->addDay();
                }

                // Check if there's a working day immediately before the block
                $dayBefore = $blockStart->copy()->subDay();
                $hasWorkingBefore = $dayBefore->gte($startDate) && $isWorkingDay($dayBefore);

                // Check if there's a working day immediately after the block
                $dayAfter = $blockEnd->copy()->addDay();
                $hasWorkingAfter = $dayAfter->lte($endDate) && $isWorkingDay($dayAfter);

                // If sandwich block (working days on both sides), mark adjacent working days
                if ($hasWorkingBefore && $hasWorkingAfter) {
                    $sandwichWorkingDays[] = $dayBefore->format('Y-m-d');
                    $sandwichWorkingDays[] = $dayAfter->format('Y-m-d');
                }

                // Skip to day after block
                $current = $blockEnd->copy()->addDay();
            } else {
                $current->addDay();
            }
        }
        $sandwichWorkingDays = array_unique($sandwichWorkingDays);

        // Phase 1 – Advance-notice rule (CL only, dynamically configured):
        //   eligibleFrom = today + configured notice days
        //   Working day before eligibleFrom → penalty LOP (late notice).
        //   Working day on/after eligibleFrom → eligible for paid CL.
        //
        // Phase 2 – Sandwich rule (higher priority):
        //   Non-working day strictly between firstWorkingDay and lastWorkingDay
        //   → sandwich LOP.
        //   Working days adjacent to non-working blocks (marked above) → sandwich LOP.
        $policySettings = \App\Models\LeavePolicySetting::current();
        $noticeDays = isset($policySettings->cl_advance_notice_days) ? (int)$policySettings->cl_advance_notice_days : 3;
        $eligibleFrom = $today->copy()->addDays($noticeDays)->startOfDay();

        $totalWorkingDays = 0;
        $sandwichDays     = 0;
        $sandwichWorkingCount = 0;
        $penaltyDays      = 0;
        $eligibleDays     = 0;

        $lastWorkingWasPenalty    = false;
        $sandwichSinceLastPenalty = false;

        $current = $startDate->copy()->startOfDay();
        while ($current->lte($endDate)) {
            $currentStr = $current->format('Y-m-d');

            if ($isWorkingDay($current)) {
                $totalWorkingDays++;

                // Check if this working day is marked as sandwich
                $isSandwichWorking = in_array($currentStr, $sandwichWorkingDays);

                if ($isSandwichWorking) {
                    // This working day is adjacent to a non-working block
                    $sandwichWorkingCount++;
                    $lastWorkingWasPenalty    = false;
                    $sandwichSinceLastPenalty = false;
                } elseif ($isCasual) {
                    $directPenalty = $current->lt($eligibleFrom);

                    if ($directPenalty) {
                        $penaltyDays++;
                        $lastWorkingWasPenalty    = true;
                        $sandwichSinceLastPenalty = false;
                    } elseif ($lastWorkingWasPenalty && $sandwichSinceLastPenalty) {
                        // Sandwich contamination: eligible day dragged into LOP block.
                        $penaltyDays++;
                        $lastWorkingWasPenalty    = false;
                        $sandwichSinceLastPenalty = false;
                    } else {
                        $eligibleDays++;
                        $lastWorkingWasPenalty    = false;
                        $sandwichSinceLastPenalty = false;
                    }
                } else {
                    // Sick leave or other type - not affected by penalty rule
                    $eligibleDays++;
                }
            } elseif (
                $firstWorkingDay !== null &&
                $lastWorkingDay  !== null &&
                $current->gte($firstWorkingDay) &&
                $current->lte($lastWorkingDay)
            ) {
                // Non-working day BETWEEN the first and last working day → sandwich
                $sandwichDays++;
                if ($isCasual && $lastWorkingWasPenalty) {
                    $sandwichSinceLastPenalty = true;
                }
            }

            $current->addDay();
        }

        // External preceding sandwich days check - DISABLED
        // This was causing incorrect LOP calculations. Sandwich days should only be
        // non-working days WITHIN the current leave request period, not external gaps.
        $extPreSandwich = 0;

        $multiplier      = $isHalf ? 0.5 : 1.0;
        $baseWorkingDays = $totalWorkingDays * $multiplier;
        $penaltyLOP      = $penaltyDays      * $multiplier;
        $eligibleBase    = $eligibleDays     * $multiplier;

        $reasons    = [];
        $paidCL     = 0;
        $paidSL     = 0;
        $balanceLOP = 0;

        // Sandwich working days are always unpaid (they are the "paid" days before/after non-working blocks)
        $sandwichWorkingLOP = $sandwichWorkingCount * $multiplier;

        if ($isCasual) {
            $balance   = \App\Models\LeaveBalance::where('user_id', $user->id)->first();
            // Ensure balances are never negative (can happen due to data issues)
            $clBalance = max(0, (($balance->casual_leave_balance ?? 0) + ($balance->cl_carry_forward ?? 0)));

            // Paid CL is allocated only to eligible (non-penalized, non-sandwich) working days
            $paidCL     = min($eligibleBase, $clBalance);
            $balanceLOP = max(0, $eligibleBase - $paidCL);

            \Log::error("CRITICAL_BALANCE_CALCULATION", [
                'user_id' => $user->id,
                'casual_balance' => $balance->casual_leave_balance ?? 0,
                'carry_forward' => $balance->cl_carry_forward ?? 0,
                'clBalance' => $clBalance,
                'eligibleBase' => $eligibleBase,
                'sandwichWorkingCount' => $sandwichWorkingCount,
                'sandwichWorkingLOP' => $sandwichWorkingLOP,
                'paidCL_formula' => "min({$eligibleBase}, {$clBalance})",
                'paidCL' => $paidCL,
                'balanceLOP_formula' => "max(0, {$eligibleBase} - {$paidCL})",
                'balanceLOP' => $balanceLOP,
                'totalLOP' => $penaltyLOP + $balanceLOP + $sandwichDays + $sandwichWorkingLOP,
            ]);

            if ($penaltyDays > 0) {
                $reasons[] = "Applied less than 3 calendar days before the leave start date. {$penaltyLOP} working day(s) are Unpaid (LOP) due to late notice.";
            }
            if ($sandwichWorkingCount > 0) {
                $reasons[] = "Sandwich Leave Policy: {$sandwichWorkingLOP} working day(s) adjacent to weekends/company holidays are Unpaid (LOP).";
            }
            if ($sandwichDays > 0) {
                $reasons[] = "Sandwich Leave Policy: {$sandwichDays} non-working day(s) (weekends/company holidays) between your leave dates are counted as Unpaid (LOP).";
            }
            if ($balanceLOP > 0) {
                $reasons[] = "Insufficient Casual Leave balance. {$balanceLOP} eligible working day(s) are Unpaid (LOP) due to exhausted balance.";
            }

        } elseif ($isSick) {
            $balance   = \App\Models\LeaveBalance::where('user_id', $user->id)->first();
            // Ensure balances are never negative
            $slBalance = max(0, $balance->sick_leave_balance ?? 0);

            // For Sick Leave, only non-sandwich eligible days use the balance
            $paidSL     = min($eligibleBase, $slBalance);
            $balanceLOP = max(0, $eligibleBase - $paidSL);

            if ($sandwichWorkingCount > 0) {
                $reasons[] = "Sandwich Leave Policy: {$sandwichWorkingLOP} working day(s) adjacent to weekends/company holidays are Unpaid (LOP).";
            }
            if ($sandwichDays > 0) {
                $reasons[] = "Sandwich Leave Policy: {$sandwichDays} non-working day(s) (weekends/company holidays) between your leave dates are counted as Unpaid (LOP).";
            }
            if ($balanceLOP > 0) {
                $reasons[] = "Insufficient Sick Leave balance. {$balanceLOP} working day(s) are Unpaid (LOP) due to exhausted balance.";
            }

        } else {
            $balanceLOP = $eligibleBase + $sandwichWorkingLOP;
            $typeName   = $leaveType->name ?? 'This leave type';
            $reasons[]  = "{$typeName} does not have a paid balance. All {$baseWorkingDays} working day(s) will be Unpaid (LOP).";
            if ($sandwichWorkingCount > 0) {
                $reasons[] = "Sandwich Leave Policy: {$sandwichWorkingLOP} working day(s) adjacent to weekends/company holidays are Unpaid (LOP).";
            }
            if ($sandwichDays > 0) {
                $reasons[] = "Sandwich Leave Policy: {$sandwichDays} non-working day(s) within the period are also Unpaid (LOP).";
            }
        }

        $totalLOP        = $penaltyLOP + $balanceLOP + $sandwichDays + $sandwichWorkingLOP;
        $totalPaid       = $paidCL + $paidSL;
        $isUnpaid        = ($totalPaid == 0);
        $isPartial       = ($totalPaid > 0 && $totalLOP > 0);
        $actualLeaveDays = $baseWorkingDays + $sandwichDays;
        $statusText      = $isUnpaid
                           ? 'Unpaid Leave (LOP)'
                           : ($isPartial ? 'Partially Paid + LOP' : 'Paid Leave');

        $paidCLCarryForward = 0;
        $paidCLCurrentYear  = 0;
        if ($isCasual && $paidCL > 0) {
            $carryForward = floatval($balance->cl_carry_forward ?? 0);
            $paidCLCarryForward = min($paidCL, $carryForward);
            $paidCLCurrentYear  = max(0, $paidCL - $paidCLCarryForward);
        }

        return [
            'requested_working_days' => $baseWorkingDays,
            'sandwich_leave_days'    => $sandwichDays,
            'actual_leave_days'      => $actualLeaveDays,
            'penalty_lop_days'       => $penaltyLOP,
            'paid_casual_leave'      => $paidCL,
            'paid_cl_carry_forward'  => $paidCLCarryForward,
            'paid_cl_current_year'   => $paidCLCurrentYear,
            'paid_sick_leave'        => $paidSL,
            'balance_lop_days'       => $balanceLOP,
            'total_lop_days'         => $totalLOP,
            'is_unpaid'              => $isUnpaid,
            'has_lop'                => $totalLOP > 0,
            'is_partial'             => $isPartial,
            'status_text'            => $statusText,
            'unpaid_reason'          => count($reasons) > 0 ? \Illuminate\Support\Str::limit(implode(' ', $reasons), 250, '...') : null,
            'reasons'                => $reasons,
            'is_probation'           => false,
            'balance'                => $this->getBalancePreview($user, $paidCL, $paidSL),
        ];
    }

    private function getBalancePreview($user, float $willDeductCL, float $willDeductSL): array
    {
        $balance = \App\Models\LeaveBalance::where('user_id', $user->id)->first();
        if (!$balance) return [];
        $cl  = floatval($balance->casual_leave_balance ?? 0);
        $cf  = floatval($balance->cl_carry_forward ?? 0);
        $sl  = floatval($balance->sick_leave_balance ?? 0);

        $fromCF = min($willDeductCL, $cf);
        $fromCL = max(0, $willDeductCL - $fromCF);

        return [
            'casual_leave'         => $cl,
            'cl_carry_forward'     => $cf,
            'sick_leave'           => $sl,
            'after_carry_forward'  => max(0, $cf - $fromCF),
            'after_current_casual' => max(0, $cl - $fromCL),
            'after_casual'         => max(0, ($cl + $cf) - $willDeductCL),
            'after_sick'           => max(0, $sl - $willDeductSL),
        ];
    }
    public function calculate(Request $request)
    {
        $request->validate([
            'leave_type_id' => 'required|exists:leave_types,id',
            'start_date'    => 'required|date',
            'end_date'      => 'required|date|after_or_equal:start_date',
            'user_id'       => 'nullable|exists:users,id',
        ]);

        $targetUser = $request->user();
        if ($request->has('user_id') && ($targetUser->hasRole('Super Admin') || $targetUser->hasRole('HR'))) {
            $targetUser = \App\Models\User::find($request->user_id) ?? $targetUser;
        }

        $overlap = LeaveRequest::where('user_id', $targetUser->id)
            ->whereIn('status', ['Pending', 'Approved'])
            ->where('is_auto', false) // an automatic LOP day can still be applied for
            ->where(function($q) use ($request) {
                $q->whereBetween('start_date', [$request->start_date, $request->end_date])
                  ->orWhereBetween('end_date', [$request->start_date, $request->end_date])
                  ->orWhere(function($sq) use ($request) {
                      $sq->where('start_date', '<=', $request->start_date)
                         ->where('end_date', '>=', $request->end_date);
                  });
            })
            ->first();

        if ($overlap) {
            return response()->json([
                'message' => 'You have already applied for leave on some dates within this range (' . $overlap->start_date . ' to ' . $overlap->end_date . ').'
            ], 422);
        }

        return response()->json(
            $this->calculateLeaveImpact(
                $targetUser,
                $request->leave_type_id,
                $request->start_date,
                $request->end_date,
                $request->duration_type ?? 'Full'
            )
        );
    }
    public function store(StoreLeaveRequest $request)
    {
        $user      = $request->user();
        $data      = $request->validated();

        $overlap = LeaveRequest::where('user_id', $user->id)
            ->whereIn('status', ['Pending', 'Approved'])
            ->where('is_auto', false) // an automatic LOP day can still be applied for
            ->where(function($q) use ($data) {
                $q->whereBetween('start_date', [$data['start_date'], $data['end_date']])
                  ->orWhereBetween('end_date', [$data['start_date'], $data['end_date']])
                  ->orWhere(function($sq) use ($data) {
                      $sq->where('start_date', '<=', $data['start_date'])
                         ->where('end_date', '>=', $data['end_date']);
                  });
            })
            ->first();

        if ($overlap) {
            return response()->json([
                'message' => 'You have already applied for leave on some dates within this range (' . $overlap->start_date . ' to ' . $overlap->end_date . ').'
            ], 422);
        }

        $leaveType = \App\Models\LeaveType::find($data['leave_type_id']);
        $durationType = $data['duration_type'] ?? 'Full';
        $impact    = $this->calculateLeaveImpact($user, $data['leave_type_id'], $data['start_date'], $data['end_date'], $durationType);
        $days      = $impact['actual_leave_days'];
        $isUnpaid  = $impact['is_unpaid'];
        $isSingleDay = ($data['start_date'] === $data['end_date']);
        $rawDays   = Carbon::parse($data['start_date'])->diffInDays(Carbon::parse($data['end_date'])) + 1;

        $balance = LeaveBalance::where('user_id', $user->id)->first();
        if (!$balance) {
            return response()->json(['message' => 'Leave balance record not found'], 400);
        }

        // Use granular paid amounts from impact calculation
        $paidCL    = $impact['paid_casual_leave'] ?? 0;
        $paidSL    = $impact['paid_sick_leave']   ?? 0;
        $totalLOP  = $impact['total_lop_days']    ?? 0;

        // Determine workflow statuses dynamically from LeavePolicySetting
        $policySettings = \App\Models\LeavePolicySetting::current();
        $multiDayThreshold = isset($policySettings->multi_day_approval_threshold) ? (int)$policySettings->multi_day_approval_threshold : 2;
        $singleDayLevel = $policySettings->single_day_approval_level ?? 'tl_only';
        $lopAdminReq = isset($policySettings->lop_admin_approval_required) ? (bool)$policySettings->lop_admin_approval_required : true;

        $tlStatus    = 'Pending';
        $adminStatus = 'Not Required';

        if ($isSingleDay) {
            if ($singleDayLevel === 'tl_and_admin' || $singleDayLevel === 'admin_only') {
                $adminStatus = 'Pending';
            }
            if ($singleDayLevel === 'admin_only') {
                $tlStatus = 'Not Required';
            }
        } elseif ($rawDays >= $multiDayThreshold) {
            $adminStatus = 'Pending';
        }

        if ($isUnpaid && $lopAdminReq) {
            $adminStatus = 'Pending';
        }

        $actionType = $isSingleDay ? 'leave_single_day' : 'leave_multi_day';
        $routing = \App\Services\ApprovalRoutingService::resolve($user, $actionType, (float)$days);

        $isApplicantTL = $user->hasRole('Team Lead')
            || in_array(strtolower($user->role ?? ''), ['team lead', 'lead'], true)
            || \App\Models\Team::where('team_lead_id', $user->id)->exists();

        if ($user->hasRole('Super Admin') || $user->hasRole('HR')) {
            $tlStatus    = 'Not Required';
            $adminStatus = 'Pending';
        } elseif (!$user->team_id || $routing['direct_admin']) {
            // General employee without team or direct admin configured
            $tlStatus    = 'Not Required';
            $adminStatus = 'Pending';
        } elseif ($isApplicantTL) {
            if (!empty($routing['approver_user_ids'])) {
                $tlStatus    = 'Pending';
                $adminStatus = ($routing['approval_level'] === 'single') ? 'Not Required' : 'Pending';
            } else {
                $tlStatus    = 'Not Required';
                $adminStatus = 'Pending';
            }
        } elseif ($routing['matched_type'] === 'employee' || $routing['matched_type'] === 'department') {
            if ($routing['approval_level'] === 'multi') {
                $tlStatus    = 'Pending';
                $adminStatus = 'Pending';
            } else {
                $tlStatus    = !empty($routing['approver_user_ids']) ? 'Pending' : 'Not Required';
                $adminStatus = !empty($routing['approver_user_ids']) ? 'Not Required' : 'Pending';
            }
        } elseif (!$user->hasTeamLead()) {
            $tlStatus    = 'Not Required';
            $adminStatus = 'Pending';
        }

        $leaveRequest = null;
        DB::beginTransaction();
        try {
            // Balance is NOT deducted at submission — it is deducted when the leave
            // is fully approved. Paid amounts are stored here so the approval step
            // knows exactly how many days to deduct (carry-forward first, then current).
            $leaveRequest = LeaveRequest::create([
                'user_id'                => $user->id,
                'leave_type_id'          => $data['leave_type_id'],
                'start_date'             => $data['start_date'],
                'end_date'               => $data['end_date'],
                'days'                   => $days,
                'reason'                 => $data['reason'],
                'attachment_link'        => $data['attachment_link'] ?? null,
                'status'                 => 'Pending',
                'tl_status'              => $tlStatus,
                'admin_status'           => $adminStatus,
                'is_unpaid'              => $isUnpaid,
                'unpaid_reason'          => $impact['unpaid_reason'],
                'sandwich_leave_days'    => $impact['sandwich_leave_days'],
                'actual_leave_days'      => $days,
                'paid_casual_leave'      => $paidCL,
                'paid_cl_carry_forward'  => $impact['paid_cl_carry_forward'] ?? 0,
                'paid_cl_current_year'   => $impact['paid_cl_current_year'] ?? 0,
                'paid_sick_leave'        => $paidSL,
                'lop_days'               => $totalLOP,
            ]);
            DB::commit();
        } catch (\Exception $e) {
            DB::rollBack();
            return response()->json([
                'message' => $e->getMessage() ?: 'Failed to apply leave',
                'error'   => $e->getMessage()
            ], 500);
        }

        // Run sandwich LOP check OUTSIDE the transaction so a failure here
        // never rolls back the actual leave submission.
        try {
            $this->checkForSandwichLopConversion($leaveRequest);
        } catch (\Exception $e) {
            // Log but don't fail — leave is already created
            \Log::warning('checkForSandwichLopConversion failed: ' . $e->getMessage());
        }

        // Send in-app notifications outside the transaction
        $this->notifyOnSubmit($user, $leaveRequest, $leaveType);

        // Send email notifications (isolated, failures don't affect leave creation)
        try {
            \App\Services\Email\EmailService::sendLeaveRequestEmail($leaveRequest);
        } catch (\Throwable $e) {
            \Log::warning('Email notification failed for leave request: ' . $e->getMessage());
        }

        return response()->json([
            'message' => 'Leave applied successfully',
            'data'    => $leaveRequest
        ], 201);
    }

    private function notifyOnSubmit($user, LeaveRequest $leaveRequest, $leaveType): void
    {
        try {
            $typeName = $leaveType->name ?? 'Leave';
            $fullName = "{$user->first_name} {$user->last_name}";
            $message  = "{$fullName} has submitted a new {$typeName} request ({$leaveRequest->start_date} to {$leaveRequest->end_date}).";

            // Notify all Super Admins
            $superAdmins = User::role('Super Admin')->get();
            foreach ($superAdmins as $admin) {
                if ($admin->id !== $user->id) {
                    $admin->notify(new LeaveRequestNotification('submitted', $leaveRequest, $message));
                }
            }

            // Check if user has delegated custom approvers or routing approvers
            $overrides = \App\Models\EmailSetting::getByKey('employee_overrides', []);
            $matchedOverride = collect($overrides)->first(function ($item) use ($user) {
                return (int)($item['user_id'] ?? 0) === (int)$user->id && ($item['enabled'] ?? true);
            });

            $approverIds = [];
            if ($matchedOverride) {
                if (!empty($matchedOverride['approver_user_id'])) $approverIds[] = (int)$matchedOverride['approver_user_id'];
                if (!empty($matchedOverride['approver_user_id_2'])) $approverIds[] = (int)$matchedOverride['approver_user_id_2'];
            }

            $isSingle = (Carbon::parse($leaveRequest->start_date)->format('Y-m-d') === Carbon::parse($leaveRequest->end_date)->format('Y-m-d'));
            $routing = \App\Services\ApprovalRoutingService::resolve($user, $isSingle ? 'leave_single_day' : 'leave_multi_day', floatval($leaveRequest->days ?? 1.0));
            if (!empty($routing['approver_user_ids'])) {
                $approverIds = array_merge($approverIds, $routing['approver_user_ids']);
            }
            $approverIds = array_values(array_unique(array_filter($approverIds)));

            if (!empty($approverIds)) {
                $approvers = User::whereIn('id', $approverIds)->get();
                foreach ($approvers as $appr) {
                    if ($appr->id !== $user->id) {
                        $appr->notify(new LeaveRequestNotification('submitted', $leaveRequest, $message));
                    }
                }
            } else {
                // Notify the user's standard Team Lead if they have one
                if ($user->hasTeamLead()) {
                    $tl = $user->teamLead();
                    if ($tl && $tl->id !== $user->id) {
                        $tl->notify(new LeaveRequestNotification('submitted', $leaveRequest, $message));
                    }
                }
            }
        } catch (\Throwable $e) {
            // Notification failure (including PHP Errors from Spatie/DB) must never block leave submission
            \Log::warning('notifyOnSubmit failed silently: ' . $e->getMessage());
        }
    }

    public function updateStatus(UpdateLeaveStatusRequest $request, LeaveRequest $leaveRequest)
    {
        // Load relations to ensure they're available
        $leaveRequest->load(['user', 'leaveType']);

        $user      = $request->user();
        $data      = $request->validated();
        $status    = $data['status'];

        if ($leaveRequest->status !== 'Pending') {
            return response()->json(['message' => 'Only pending requests can be updated'], 400);
        }

        $applicant   = $leaveRequest->user;
        $isSingleDay = (Carbon::parse($leaveRequest->start_date)->format('Y-m-d') === Carbon::parse($leaveRequest->end_date)->format('Y-m-d'));
        $actionType  = $isSingleDay ? 'leave_single_day' : 'leave_multi_day';
        $days        = floatval($leaveRequest->days ?? 1.0);

        // Check for delegated employee approver overrides or routing approver
        $allOverrides = \App\Models\EmailSetting::getByKey('employee_overrides', []);
        $isCustomApprover = collect($allOverrides)->contains(function ($item) use ($applicant, $user) {
            return ($item['enabled'] ?? true) &&
                (int)($item['user_id'] ?? 0) === (int)$applicant->id &&
                (
                    (int)($item['approver_user_id'] ?? 0) === (int)$user->id ||
                    (int)($item['approver_user_id_2'] ?? 0) === (int)$user->id
                );
        });

        $isRoutingApprover = \App\Services\ApprovalRoutingService::isUserAuthorizedApprover($user, $applicant, $actionType, $days);

        $hasAnotherApproverDelegated = collect($allOverrides)->contains(function ($item) use ($applicant, $user) {
            return ($item['enabled'] ?? true) &&
                (int)($item['user_id'] ?? 0) === (int)$applicant->id &&
                (!empty($item['approver_user_id']) || !empty($item['approver_user_id_2'])) &&
                (int)($item['approver_user_id'] ?? 0) !== (int)$user->id &&
                (int)($item['approver_user_id_2'] ?? 0) !== (int)$user->id;
        });

        if ($user->hasRole('Super Admin') || $user->hasRole('HR')) {
            // Authorized Super Admin / HR
        } elseif ($isCustomApprover || $isRoutingApprover) {
            // Authorized delegated custom approver or routing approver for this employee
        } elseif ($user->hasRole('Team Lead')) {
            if ($hasAnotherApproverDelegated) {
                return response()->json(['message' => 'Approval for this employee has been redirected to a dedicated custom manager.'], 403);
            }
            if ($applicant->team_id !== $user->team_id) {
                return response()->json(['message' => 'Unauthorized to approve this request.'], 403);
            }
            if ($applicant->hasRole('Team Lead')) {
                return response()->json(['message' => 'Team Lead requests must be approved by a Super Admin or designated manager.'], 403);
            }
        } else {
            return response()->json(['message' => 'Unauthorized to approve requests.'], 403);
        }

        $isInitialApproverRole = $user->hasRole('Team Lead') || $isCustomApprover || $isRoutingApprover;

        try {
            DB::beginTransaction();

            if ($status === 'Rejected') {
                $isTL    = ($user->hasRole('Team Lead') || $isCustomApprover || $isRoutingApprover) && !$user->hasRole('Super Admin') && !$user->hasRole('HR');
                $isAdmin = $user->hasRole('Super Admin') || $user->hasRole('HR');

                $wasTlApproved = ($leaveRequest->tl_status === 'Approved');

                $newTlStatus    = $leaveRequest->tl_status;
                $newAdminStatus = $leaveRequest->admin_status;

                if ($isAdmin) {
                    $newAdminStatus = 'Rejected';
                    $newTlStatus    = $wasTlApproved ? 'Cancelled' : 'Cancelled';
                } elseif ($isTL) {
                    $newTlStatus    = 'Rejected';
                    $newAdminStatus = 'Cancelled';
                } else {
                    $newTlStatus    = 'Rejected';
                    $newAdminStatus = 'Rejected';
                }

                $leaveRequest->update([
                    'status'           => 'Rejected',
                    'tl_status'        => $newTlStatus,
                    'admin_status'     => $newAdminStatus,
                    'approved_by'      => $user->id,
                    'rejection_reason' => $data['rejection_reason'] ?? null,
                ]);

                // No balance change on rejection — balance is only deducted at approval,
                // so there is nothing to refund here.

                // Notify employee
                $this->notifyEmployee($leaveRequest, $user, 'rejected');

                if ($isAdmin && $wasTlApproved) {
                    try {
                        // Notify the TL that the Admin rejected a request they had approved
                        if ($applicant->team_id) {
                            $team = \App\Models\Team::find($applicant->team_id);
                            $tl   = $team?->teamLead;
                            if ($tl && $tl->id !== $user->id) {
                                $tl->notify(new LeaveRequestNotification('rejected', $leaveRequest, "Admin rejected this leave request after your approval."));
                            }
                        }
                    } catch (\Exception $e) {}
                } elseif (!$isAdmin) {
                    // Notify Super Admins when initial approver rejects
                    try {
                        $apprName   = "{$user->first_name} {$user->last_name}";
                        $empName    = "{$applicant->first_name} {$applicant->last_name}";
                        $typeName   = $leaveRequest->leaveType?->name ?? 'Leave';
                        $reasonPart = !empty($data['remarks']) ? " Reason: {$data['remarks']}" : "";
                        $adminMsg   = "Approver {$apprName} rejected {$empName}'s {$typeName} request.{$reasonPart}";
                        foreach (User::role('Super Admin')->get() as $admin) {
                            if ($admin->id !== $user->id) {
                                $admin->notify(new LeaveRequestNotification('tl_rejected', $leaveRequest, $adminMsg));
                            }
                        }
                    } catch (\Throwable $e) {}
                }

            } elseif ($status === 'Approved') {
                $isTL    = ($user->hasRole('Team Lead') || $isCustomApprover || $isRoutingApprover) && !$user->hasRole('Super Admin') && !$user->hasRole('HR');
                $isAdmin = $user->hasRole('Super Admin') || $user->hasRole('HR');

                if ($isTL) {
                    $leaveRequest->tl_status = 'Approved';
                    // Single-day: TL approval alone is sufficient
                    if ($isSingleDay || $leaveRequest->admin_status === 'Not Required') {
                        $leaveRequest->status       = 'Approved';
                        $leaveRequest->approved_by  = $user->id;
                        if ($isSingleDay) {
                            $leaveRequest->admin_status = 'Not Required';
                        }
                    }
                } elseif ($isAdmin) {
                    $leaveRequest->admin_status = 'Approved';
                    $leaveRequest->approved_by  = $user->id;
                    // Single-day: Admin approval alone is sufficient. Also sufficient if TL not required or applicant has no TL
                    if ($isSingleDay || in_array($leaveRequest->tl_status, ['Approved', 'Not Required']) || !$applicant->hasTeamLead()) {
                        $leaveRequest->status = 'Approved';
                        if ($isSingleDay || in_array($leaveRequest->tl_status, ['Pending', null])) {
                            $leaveRequest->tl_status = 'Not Required';
                        }
                    }
                }
                $leaveRequest->save();

                if ($leaveRequest->status === 'Approved') {
                    // Deduct leave balance when fully approved
                    try {
                        $balance = LeaveBalance::where('user_id', $leaveRequest->user_id)->first();
                        $leaveTypeName = $leaveRequest->leaveType?->name ?? 'Unknown';
                        $daysToDeduct = floatval($leaveRequest->days_taken ?? $leaveRequest->days ?? 0);

                        \Log::info("Balance deduction: user={$leaveRequest->user_id}, type={$leaveTypeName}, days={$daysToDeduct}, is_unpaid={$leaveRequest->is_unpaid}");

                        if ($balance) {
                            if (stripos($leaveTypeName, 'Casual') !== false) {
                                // Casual Leave: consume carry-forward first, then current year
                                $carryForward = floatval($balance->cl_carry_forward ?? 0);
                                \Log::info("Before CL deduction: balance={$balance->casual_leave_balance}, cf={$carryForward}");

                                if ($carryForward >= $daysToDeduct) {
                                    $fromCF = $daysToDeduct;
                                    $fromCurrent = 0;
                                    $balance->cl_carry_forward -= $daysToDeduct;
                                } else {
                                    $fromCF = $carryForward;
                                    $fromCurrent = $daysToDeduct - $carryForward;
                                    $balance->cl_carry_forward = 0;
                                    $balance->casual_leave_balance -= $fromCurrent;
                                }

                                $leaveRequest->paid_cl_carry_forward = $fromCF;
                                $leaveRequest->paid_cl_current_year  = $fromCurrent;
                                $leaveRequest->save();

                                \Log::info("After CL deduction: balance={$balance->casual_leave_balance}, cf={$balance->cl_carry_forward}, from_cf={$fromCF}, from_current={$fromCurrent}");
                            } elseif (stripos($leaveTypeName, 'Sick') !== false) {
                                // Paid only as far as the sick balance goes at approval; the rest is LOP and leaves the balance alone.
                                \Log::info("Before SL deduction: balance={$balance->sick_leave_balance}");
                                $paidSick = min(floatval($leaveRequest->paid_sick_leave), max(0, floatval($balance->sick_leave_balance)));
                                $balance->sick_leave_balance -= $paidSick;
                                $leaveRequest->paid_sick_leave = $paidSick;
                                $leaveRequest->lop_days = max(0, $daysToDeduct - $paidSick);
                                $leaveRequest->is_unpaid = $paidSick <= 0;
                                $leaveRequest->save();
                                \Log::info("After SL deduction: balance={$balance->sick_leave_balance}");
                            }

                            $balance->total_leaves_taken = ($balance->total_leaves_taken ?? 0) + $daysToDeduct;
                            $balance->save();
                            \Log::info("Balance saved successfully");
                        } else {
                            \Log::warning("Balance record not found for user {$leaveRequest->user_id}");
                        }
                    } catch (\Exception $balErr) {
                        \Log::error('Balance update failed: ' . $balErr->getMessage(), ['trace' => $balErr->getTraceAsString()]);
                    }

                    // Try to notify but don't fail if it fails
                    try {
                        $this->notifyEmployee($leaveRequest, $user, 'approved');
                    } catch (\Exception $e) {
                        \Log::warning('Notification failed: ' . $e->getMessage());
                    }
                } elseif ($isTL && $leaveRequest->status === 'Pending' && $leaveRequest->admin_status === 'Pending') {
                    // Multi-level approval: initial approver approved, notify Super Admins
                    try {
                        $apprName = "{$user->first_name} {$user->last_name}";
                        $empName  = "{$applicant->first_name} {$applicant->last_name}";
                        $msg      = "Approver {$apprName} has approved {$empName}'s leave request. Awaiting your final approval.";
                        foreach (User::role('Super Admin')->get() as $admin) {
                            $admin->notify(new LeaveRequestNotification('tl_approved', $leaveRequest, $msg));
                        }
                    } catch (\Throwable $e) {}
                }
            }

            DB::commit();

            return response()->json([
                'message' => "Leave request {$status} successfully",
                'data'    => $leaveRequest->fresh()->load(['user', 'leaveType', 'approver'])
            ]);
        } catch (\Exception $e) {
            DB::rollBack();
            \Log::error('Leave approval error: ' . $e->getMessage(), [
                'trace' => $e->getTraceAsString(),
                'leave_id' => $leaveRequest->id ?? null,
                'user_id' => $user->id ?? null
            ]);
            return response()->json(['message' => $e->getMessage() ?: 'Failed to update leave request'], 500);
        }
    }

    private function notifyEmployee(LeaveRequest $leaveRequest, $actor, string $event): void
    {
        try {
            $employee  = $leaveRequest->user;
            $actorName = "{$actor->first_name} {$actor->last_name}";
            $typeName  = $leaveRequest->leaveType->name ?? 'Leave';
            $message   = $event === 'approved'
                ? "Your {$typeName} request has been approved by {$actorName}."
                : "Your {$typeName} request has been rejected by {$actorName}.";

            $employee->notify(new LeaveRequestNotification($event, $leaveRequest, $message));
        } catch (\Exception $e) {
            // Don't let notification failure break the approval
        }
    }

    /**
     * Send notification when a leave request is cancelled.
     * When cancelled by an employee, the Team Lead and Super Admins receive notifications.
     */
    private function notifyOnCancel(User $actor, LeaveRequest $leaveRequest): void
    {
        try {
            $leaveRequest->loadMissing(['user', 'leaveType']);
            $applicant = $leaveRequest->user;
            if (!$applicant) {
                return;
            }

            $typeName = $leaveRequest->leaveType->name ?? 'Leave';
            $applicantName = "{$applicant->first_name} {$applicant->last_name}";
            $dateRange = ($leaveRequest->start_date === $leaveRequest->end_date)
                ? $leaveRequest->start_date
                : "{$leaveRequest->start_date} to {$leaveRequest->end_date}";

            $isCancelledByEmployee = ((int)$actor->id === (int)$applicant->id);
            $message = $isCancelledByEmployee
                ? "{$applicantName} has cancelled their {$typeName} request ({$dateRange})."
                : "{$typeName} request for {$applicantName} ({$dateRange}) has been cancelled by {$actor->first_name} {$actor->last_name}.";

            // 1. Notify all Super Admins
            $superAdmins = User::role('Super Admin')->get();
            foreach ($superAdmins as $admin) {
                if ($admin->id !== $actor->id) {
                    $admin->notify(new LeaveRequestNotification('cancelled', $leaveRequest, $message));
                }
            }

            // 2. Identify Team Lead / Delegated Approvers to notify
            $approverIds = [];

            // Check custom approver overrides for this employee
            $overrides = \App\Models\EmailSetting::getByKey('employee_overrides', []);
            $matchedOverride = collect($overrides)->first(function ($item) use ($applicant) {
                return (int)($item['user_id'] ?? 0) === (int)$applicant->id && ($item['enabled'] ?? true);
            });

            if ($matchedOverride) {
                if (!empty($matchedOverride['approver_user_id'])) $approverIds[] = (int)$matchedOverride['approver_user_id'];
                if (!empty($matchedOverride['approver_user_id_2'])) $approverIds[] = (int)$matchedOverride['approver_user_id_2'];
            }

            // Check ApprovalRoutingService rules
            $isSingle = ($leaveRequest->start_date === $leaveRequest->end_date);
            $routing = \App\Services\ApprovalRoutingService::resolve($applicant, $isSingle ? 'leave_single_day' : 'leave_multi_day', floatval($leaveRequest->days ?? 1.0));
            if (!empty($routing['approver_user_ids'])) {
                $approverIds = array_merge($approverIds, $routing['approver_user_ids']);
            }

            // Check standard Team Lead via User model helper
            if ($applicant->hasTeamLead()) {
                $tl = $applicant->teamLead();
                if ($tl) {
                    $approverIds[] = (int)$tl->id;
                }
            }

            // Also check team_lead_id directly on applicant's team
            if (!empty($applicant->team_id)) {
                $team = \App\Models\Team::find($applicant->team_id);
                if ($team && !empty($team->team_lead_id)) {
                    $approverIds[] = (int)$team->team_lead_id;
                }
            }

            $approverIds = array_values(array_unique(array_filter($approverIds)));

            foreach ($approverIds as $apprId) {
                if ($apprId !== (int)$actor->id) {
                    $approver = User::find($apprId);
                    if ($approver) {
                        $approver->notify(new LeaveRequestNotification('cancelled', $leaveRequest, $message));
                    }
                }
            }

            // 3. If cancelled by someone other than the employee, notify the employee
            if (!$isCancelledByEmployee) {
                $applicant->notify(new LeaveRequestNotification(
                    'cancelled',
                    $leaveRequest,
                    "Your {$typeName} request ({$dateRange}) has been cancelled by {$actor->first_name} {$actor->last_name}."
                ));
            }
        } catch (\Throwable $e) {
            \Log::warning('notifyOnCancel failed silently: ' . $e->getMessage());
        }
    }

    public function override(Request $request, LeaveRequest $leaveRequest)
    {
        $user = $request->user();
        if (!$user->hasRole('Super Admin')) {
            return response()->json(['message' => 'Unauthorized.'], 403);
        }

        $request->validate([
            'start_date'        => 'required|date',
            'end_date'          => 'required|date|after_or_equal:start_date',
            'paid_casual_leave' => 'required|numeric|min:0',
            'paid_sick_leave'   => 'required|numeric|min:0',
            'lop_days'          => 'required|numeric|min:0',
            'remarks'           => 'required|string|max:500',
        ]);

        $newPaidCL = floatval($request->paid_casual_leave);
        $newPaidSL = floatval($request->paid_sick_leave);
        $newLop    = floatval($request->lop_days);
        $newActualDays = $newPaidCL + $newPaidSL + $newLop;

        if ($leaveRequest->is_auto) {
            return $this->overrideAutomatic($leaveRequest, $user, $newPaidCL, $newPaidSL, $newLop, $request->remarks);
        }

        DB::beginTransaction();
        try {
            $balance = LeaveBalance::where('user_id', $leaveRequest->user_id)->first();
            if (!$balance) {
                return response()->json(['message' => 'Leave balance record not found'], 400);
            }

            // Calculate auto-impact for the new dates (to capture auto sandwich days, etc.)
            $impact = $this->calculateLeaveImpact($leaveRequest->user, $leaveRequest->leave_type_id, $request->start_date, $request->end_date);

            // Audit Trail
            $previousValue = [
                'start_date'          => $leaveRequest->start_date,
                'end_date'            => $leaveRequest->end_date,
                'days'                => $leaveRequest->days,
                'actual_leave_days'   => $leaveRequest->actual_leave_days,
                'paid_casual_leave'   => $leaveRequest->paid_casual_leave ?? 0,
                'paid_sick_leave'     => $leaveRequest->paid_sick_leave ?? 0,
                'lop_days'            => $leaveRequest->lop_days ?? ($leaveRequest->is_unpaid ? $leaveRequest->actual_leave_days : 0),
                'sandwich_leave_days' => $leaveRequest->sandwich_leave_days,
            ];

            $newValue = [
                'start_date'          => $request->start_date,
                'end_date'            => $request->end_date,
                'days'                => $newActualDays,
                'actual_leave_days'   => $newActualDays,
                'paid_casual_leave'   => $newPaidCL,
                'paid_sick_leave'     => $newPaidSL,
                'lop_days'            => $newLop,
                'sandwich_leave_days' => $impact['sandwich_leave_days'],
            ];

            // 1. If previously Approved, refund the old deducted balances without laundering
            if ($leaveRequest->status === 'Approved') {
                $oldPaidCL      = floatval($leaveRequest->paid_casual_leave ?? 0);
                $oldPaidSL      = floatval($leaveRequest->paid_sick_leave ?? 0);
                $oldPaidCF      = floatval($leaveRequest->paid_cl_carry_forward ?? 0);
                $oldPaidCurrent = floatval($leaveRequest->paid_cl_current_year ?? 0);

                // If not specifically tracked previously, fallback to full current year
                if ($oldPaidCF == 0 && $oldPaidCurrent == 0 && $oldPaidCL > 0) {
                    $oldPaidCurrent = $oldPaidCL;
                }

                $balance->cl_carry_forward     += $oldPaidCF;
                $balance->casual_leave_balance += $oldPaidCurrent;
                $balance->sick_leave_balance   += $oldPaidSL;
                $balance->total_leaves_taken   -= ($leaveRequest->actual_leave_days ?? $leaveRequest->days);
            }

            // 2. Deduct new balances (Carry-forward first, then current year)
            $newPaidCF = 0;
            $newPaidCurrent = 0;
            if ($newPaidCL > 0) {
                $carryForward = floatval($balance->cl_carry_forward ?? 0);
                if ($carryForward >= $newPaidCL) {
                    $newPaidCF = $newPaidCL;
                    $newPaidCurrent = 0;
                    $balance->cl_carry_forward -= $newPaidCL;
                } else {
                    $newPaidCF = $carryForward;
                    $newPaidCurrent = $newPaidCL - $carryForward;
                    $balance->cl_carry_forward = 0;
                    $balance->casual_leave_balance -= $newPaidCurrent;
                }
            }
            if ($newPaidSL > 0) {
                $balance->sick_leave_balance -= $newPaidSL;
            }
            $balance->total_leaves_taken += $newActualDays;
            $balance->save();

            // Create Audit Log
            LeaveAuditLog::create([
                'leave_request_id' => $leaveRequest->id,
                'modified_by'      => $user->id,
                'previous_value'   => $previousValue,
                'new_value'        => $newValue,
                'remarks'          => $request->remarks,
            ]);

            // 3. Update Leave Request (forces Status => Approved)
            $isUnpaid = ($newPaidCL == 0 && $newPaidSL == 0);
            $leaveRequest->update([
                'start_date'             => $request->start_date,
                'end_date'               => $request->end_date,
                'days'                   => $newActualDays,
                'actual_leave_days'      => $newActualDays,
                'paid_casual_leave'      => $newPaidCL,
                'paid_cl_carry_forward'  => $newPaidCF,
                'paid_cl_current_year'   => $newPaidCurrent,
                'paid_sick_leave'        => $newPaidSL,
                'lop_days'               => $newLop,
                'is_unpaid'              => $isUnpaid,
                'unpaid_reason'          => $newLop > 0 ? "Overridden LOP: {$newLop} day(s)" : null,
                'sandwich_leave_days'    => $impact['sandwich_leave_days'],
                'status'                 => 'Approved',
                'admin_status'           => 'Approved',
                'approved_by'            => $user->id,
            ]);

            DB::commit();

            try {
                $this->notifyEmployee($leaveRequest, $user, 'approved');
            } catch (\Exception $ne) {
                // Ignore notification errors
            }

            return response()->json([
                'message' => 'Leave request overridden successfully.',
                'data'    => $leaveRequest
            ]);
        } catch (\Exception $e) {
            DB::rollBack();
            return response()->json(['message' => 'Failed to override leave request', 'error' => $e->getMessage()], 500);
        }
    }

    /**
     * Super Admin changes an automatic LOP day (always one date): paid casual, paid sick, full or half LOP, or 0 days = no LOP.
     * While it stays LOP or is removed it remains an automatic entry (no balance involved, can be changed again);
     * once paid it is an ordinary approved leave.
     */
    private function overrideAutomatic(LeaveRequest $leave, User $admin, float $cl, float $sl, float $lop, string $remarks)
    {
        $days = $cl + $sl + $lop;
        if (!in_array($days, [0.0, 0.5, 1.0], true) || ($cl > 0) + ($sl > 0) + ($lop > 0) > 1) {
            return response()->json(['message' => 'An automatic LOP entry is one day: choose a full or half day of one kind.'], 422);
        }

        return DB::transaction(function () use ($leave, $admin, $cl, $sl, $lop, $days, $remarks) {
            $leave = LeaveRequest::whereKey($leave->id)->lockForUpdate()->first();
            if (!$leave?->is_auto) {
                return response()->json(['message' => 'This entry was changed meanwhile. Reload the page.'], 409);
            }
            // Reopening a removed entry must not put a second leave on a day that has one by now.
            if ($days > 0 && LeaveRequest::where('user_id', $leave->user_id)->whereKeyNot($leave->id)->where('status', 'Approved')
                ->whereDate('start_date', '<=', $leave->start_date)->whereDate('end_date', '>=', $leave->start_date)->exists()) {
                return response()->json(['message' => 'This day already has another approved leave.'], 422);
            }

            $fromCarry = 0;
            if ($cl + $sl > 0) {
                $balance = LeaveBalance::where('user_id', $leave->user_id)->lockForUpdate()->first();
                $left = $cl > 0 ? (float) $balance?->casual_leave_balance + (float) $balance?->cl_carry_forward : (float) $balance?->sick_leave_balance;
                if (!$balance || $left < $cl + $sl) {
                    return response()->json(['message' => 'Not enough ' . ($cl > 0 ? 'casual' : 'sick') . " leave balance ($left left). Choose LOP or no LOP, or raise the balance first."], 422);
                }
                $fromCarry = min($cl, max(0, (float) $balance->cl_carry_forward)); // carry-forward is used first
                $balance->cl_carry_forward = (float) $balance->cl_carry_forward - $fromCarry;
                $balance->casual_leave_balance -= $cl - $fromCarry;
                $balance->sick_leave_balance -= $sl;
                $balance->total_leaves_taken += $days;
                $balance->save();
            }

            $fields = ['status', 'days', 'paid_casual_leave', 'paid_sick_leave', 'lop_days'];
            $before = $leave->only($fields);
            $kind = $sl > 0 ? 'Sick Leave' : 'Casual Leave';
            $typeId = \App\Models\LeaveType::where('name', $days === 0.5 ? "Half Day $kind (Morning)" : $kind)->value('id');
            $leave->update([
                'leave_type_id' => $typeId ?? $leave->leave_type_id,
                'paid_casual_leave' => $cl, 'paid_cl_carry_forward' => $fromCarry, 'paid_cl_current_year' => $cl - $fromCarry,
                'paid_sick_leave' => $sl, 'lop_days' => $lop, 'is_unpaid' => $cl + $sl <= 0,
                'unpaid_reason' => $cl + $sl > 0 ? null : ($days > 0 ? 'Set by Super Admin: ' : 'LOP removed by Super Admin: ') . $remarks,
                'is_auto' => $cl + $sl <= 0,
                'status' => $days > 0 ? 'Approved' : 'Cancelled', 'admin_status' => $days > 0 ? 'Approved' : 'Cancelled',
                'approved_by' => $admin->id,
            ] + ($days > 0 ? ['days' => $days, 'actual_leave_days' => $days] : []));
            LeaveAuditLog::create(['leave_request_id' => $leave->id, 'modified_by' => $admin->id,
                'previous_value' => $before, 'new_value' => $leave->only($fields), 'remarks' => $remarks]);

            $what = match (true) {
                $days <= 0 => 'was removed', $cl > 0 => 'was changed to paid casual leave', $sl > 0 => 'was changed to paid sick leave',
                default => 'was set to ' . ($days === 0.5 ? 'half day' : 'full day') . ' LOP',
            };
            DB::afterCommit(function () use ($leave, $what, $days) {
                try {
                    $leave->load(['user', 'leaveType']);
                    $leave->user->notify(new LeaveRequestNotification($days > 0 ? 'approved' : 'cancelled', $leave,
                        'Your automatic LOP of ' . Carbon::parse($leave->start_date)->format('d M Y') . " $what by the Super Admin."));
                } catch (\Throwable $e) {
                    \Log::warning('Automatic LOP override notification failed: ' . $e->getMessage());
                }
            });

            return response()->json(['message' => "The automatic LOP $what.", 'data' => $leave]);
        });
    }

    private function checkForSandwichLopConversion(LeaveRequest $newRequest)
    {
        $startDate = Carbon::parse($newRequest->start_date);
        $checkPre = $startDate->copy()->subDay()->startOfDay();

        $holidays = Holiday::pluck('date')
            ->map(fn($d) => Carbon::parse($d)->format('Y-m-d'))
            ->toArray();
        $workingOverrides = WorkingDaysOverride::pluck('date')
            ->map(fn($d) => Carbon::parse($d)->format('Y-m-d'))
            ->toArray();

        $isWorkingDay = function (Carbon $date) use ($holidays, $workingOverrides): bool {
            $ds = $date->format('Y-m-d');
            if (in_array($ds, $workingOverrides)) return true;
            if ($date->isWeekend()) return false;
            return !in_array($ds, $holidays);
        };

        $newDuration = $newRequest->duration_type ?? 'Full';

        // 1. Check preceding weekend/holidays (e.g. newRequest is on Monday)
        if (in_array($newDuration, ['Full', 'Half-Morning'])) {
            $preCount = 0;
            while (!$isWorkingDay($checkPre) && $preCount < 15) {
                $preCount++;
                $checkPre->subDay();
            }

            if ($preCount > 0) {
                $preRequest = LeaveRequest::where('user_id', $newRequest->user_id)
                    ->where('status', 'Approved')
                    ->where('start_date', '<=', $checkPre->toDateString())
                    ->where('end_date', '>=', $checkPre->toDateString())
                    ->where(function ($q) {
                        $q->where('paid_casual_leave', '>', 0)
                          ->orWhere('paid_sick_leave', '>', 0);
                    })
                    ->where(function ($q) use ($checkPre) {
                        $q->where('end_date', '>', $checkPre->toDateString())
                          ->orWhereHas('leaveType', function ($sq) {
                              $sq->where('name', 'NOT LIKE', '%Morning%');
                          });
                    })
                    ->first();

                if ($preRequest) {
                    $preRequest->update([
                        'pending_lop_conversion'   => true,
                        'lop_conversion_source_id' => $newRequest->id,
                    ]);
                }
            }
        }

        // 2. Check succeeding weekend/holidays (e.g. newRequest is on Friday)
        if (in_array($newDuration, ['Full', 'Half-Afternoon'])) {
            $endDate = Carbon::parse($newRequest->end_date);
            $checkPost = $endDate->copy()->addDay()->startOfDay();
            $postCount = 0;
            while (!$isWorkingDay($checkPost) && $postCount < 15) {
                $postCount++;
                $checkPost->addDay();
            }

            if ($postCount > 0) {
                $postRequest = LeaveRequest::where('user_id', $newRequest->user_id)
                    ->where('status', 'Approved')
                    ->where('start_date', '<=', $checkPost->toDateString())
                    ->where('end_date', '>=', $checkPost->toDateString())
                    ->where(function ($q) {
                        $q->where('paid_casual_leave', '>', 0)
                          ->orWhere('paid_sick_leave', '>', 0);
                    })
                    ->where(function ($q) use ($checkPost) {
                        $q->where('start_date', '<', $checkPost->toDateString())
                          ->orWhereHas('leaveType', function ($sq) {
                              $sq->where('name', 'NOT LIKE', '%Afternoon%');
                          });
                    })
                    ->first();

                if ($postRequest) {
                    $postRequest->update([
                        'pending_lop_conversion'   => true,
                        'lop_conversion_source_id' => $newRequest->id,
                    ]);
                }
            }
        }
    }

    public function confirmLopConversion(Request $request, LeaveRequest $leaveRequest)
    {
        $user = $request->user();
        if (!$user->hasRole('Super Admin') && !$user->hasRole('HR')) {
            return response()->json(['message' => 'Unauthorized.'], 403);
        }

        if (!$leaveRequest->pending_lop_conversion) {
            return response()->json(['message' => 'This request does not have a pending LOP conversion.'], 400);
        }

        DB::beginTransaction();
        try {
            $balance = \App\Models\LeaveBalance::where('user_id', $leaveRequest->user_id)->first();
            if ($balance) {
                $oldPaidCL = $leaveRequest->paid_casual_leave ?? 0;
                $oldPaidSL = $leaveRequest->paid_sick_leave ?? 0;

                $balance->casual_leave_balance += $oldPaidCL;
                $balance->sick_leave_balance   += $oldPaidSL;
                $balance->save();
            }

            LeaveAuditLog::create([
                'leave_request_id' => $leaveRequest->id,
                'modified_by'      => $user->id,
                'previous_value'   => [
                    'paid_casual_leave' => $leaveRequest->paid_casual_leave,
                    'paid_sick_leave'   => $leaveRequest->paid_sick_leave,
                    'lop_days'          => $leaveRequest->lop_days,
                    'is_unpaid'         => $leaveRequest->is_unpaid,
                ],
                'new_value'        => [
                    'paid_casual_leave' => 0,
                    'paid_sick_leave'   => 0,
                    'lop_days'          => $leaveRequest->actual_leave_days ?? $leaveRequest->days,
                    'is_unpaid'         => true,
                ],
                'remarks'          => 'Confirmed LOP conversion due to sandwich leave policy.',
            ]);

            $leaveRequest->update([
                'paid_casual_leave'        => 0,
                'paid_sick_leave'          => 0,
                'lop_days'                 => $leaveRequest->actual_leave_days ?? $leaveRequest->days,
                'is_unpaid'                => true,
                'unpaid_reason'            => 'Converted to LOP due to sandwich leave policy.',
                'pending_lop_conversion'   => false,
                'lop_conversion_source_id' => null,
            ]);

            DB::commit();

            return response()->json([
                'message' => 'LOP conversion confirmed successfully.',
                'data'    => $leaveRequest
            ]);
        } catch (\Exception $e) {
            DB::rollBack();
            return response()->json(['message' => 'Failed to confirm LOP conversion', 'error' => $e->getMessage()], 500);
        }
    }

    // Admin-initiated leave creation for any employee
    public function storeForEmployee(\App\Http\Requests\StoreAdminLeaveRequest $request)
    {
        \Log::info('=== LEAVE CREATION START ===');

        try {
            $data = $request->validated();
            \Log::info('Validation passed', [
                'user_id' => $data['user_id'] ?? null,
                'leave_type' => $data['leave_type'] ?? null,
                'dates_count' => isset($data['dates']) ? count($data['dates']) : 0,
            ]);
        } catch (\Exception $ve) {
            \Log::error('Validation failed', ['error' => $ve->getMessage()]);
            return response()->json(['message' => 'Validation error: ' . $ve->getMessage(), 'error' => $ve->getMessage()], 422);
        }

        $admin = $request->user();
        \Log::info('Admin user', ['admin_id' => $admin->id ?? null]);

        $targetUser = User::find($data['user_id']);
        \Log::info('Target user lookup', ['target_id' => $data['user_id'], 'found' => $targetUser ? 'yes' : 'no']);

        if (!$targetUser) {
            return response()->json(['message' => 'Employee not found.'], 404);
        }

        // Check for overlapping leaves
        $overlap = LeaveRequest::where('user_id', $targetUser->id)
            ->whereIn('status', ['Pending', 'Approved'])
            ->where('is_auto', false) // an automatic LOP day can still be applied for
            ->where(function($q) use ($data) {
                $q->whereBetween('start_date', [$data['start_date'], $data['end_date']])
                  ->orWhereBetween('end_date', [$data['start_date'], $data['end_date']])
                  ->orWhere(function($sq) use ($data) {
                      $sq->where('start_date', '<=', $data['start_date'])
                         ->where('end_date', '>=', $data['end_date']);
                  });
            })
            ->first();

        if ($overlap) {
            return response()->json([
                'message' => 'Employee already has leave on some dates within this range (' . $overlap->start_date . ' to ' . $overlap->end_date . ').'
            ], 422);
        }

        $durationType = $data['duration_type'] ?? 'Full';
        $impact = $this->calculateLeaveImpact($targetUser, $data['leave_type_id'], $data['start_date'], $data['end_date'], $durationType);
        $days = $impact['actual_leave_days'];
        $isUnpaid = $impact['is_unpaid'];

        $balance = LeaveBalance::where('user_id', $targetUser->id)->first();
        if (!$balance) {
            return response()->json(['message' => 'Leave balance record not found for employee.'], 400);
        }

        // Admin-created leaves are always LOP (non-paid)
        $paidCL = 0;
        $paidSL = 0;
        $totalLOP = $days;

        $leaveRequest = null;
        DB::beginTransaction();
        try {
            $leaveRequest = LeaveRequest::create([
                'user_id'                => $targetUser->id,
                'leave_type_id'          => $data['leave_type_id'],
                'start_date'             => $data['start_date'],
                'end_date'               => $data['end_date'],
                'days'                   => $days,
                'reason'                 => $data['reason'] . ' [Admin-initiated LOP]',
                'attachment_link'        => $data['attachment_link'] ?? null,
                'status'                 => 'Approved',
                'tl_status'              => 'Not Required',
                'admin_status'           => 'Approved',
                'is_unpaid'              => true,
                'unpaid_reason'          => 'Admin-initiated leave (non-paid)',
                'sandwich_leave_days'    => 0,
                'actual_leave_days'      => $days,
                'paid_casual_leave'      => 0,
                'paid_sick_leave'        => 0,
                'lop_days'               => $totalLOP,
                'approver_id'            => $admin->id,
            ]);

            // Log audit entry for admin-initiated LOP
            LeaveBalance::createAuditLog($targetUser->id, $data['leave_type_id'], $totalLOP, 'Admin-initiated LOP leave (non-paid)', $admin->id);

            DB::commit();

            return response()->json([
                'message' => 'Leave created successfully' . ($autoApprove ? ' and auto-approved.' : '.'),
                'data'    => new \App\Http\Resources\LeaveRequestResource($leaveRequest)
            ], 201);
        } catch (\Exception $e) {
            DB::rollBack();
            \Log::error('Leave creation failed', [
                'user_id' => $data['user_id'] ?? null,
                'leave_type_id' => $data['leave_type_id'] ?? null,
                'error' => $e->getMessage(),
                'trace' => $e->getTraceAsString(),
            ]);
            return response()->json([
                'message' => 'Failed to create leave: ' . $e->getMessage(),
                'error' => $e->getMessage(),
                'debug' => config('app.debug') ? $e->getTraceAsString() : null
            ], 500);
        }
    }

    public function rejectLopConversion(Request $request, LeaveRequest $leaveRequest)
    {
        $user = $request->user();
        if (!$user->hasRole('Super Admin') && !$user->hasRole('HR')) {
            return response()->json(['message' => 'Unauthorized.'], 403);
        }

        if (!$leaveRequest->pending_lop_conversion) {
            return response()->json(['message' => 'This request does not have a pending LOP conversion.'], 400);
        }

        $leaveRequest->update([
            'pending_lop_conversion'   => false,
            'lop_conversion_source_id' => null,
        ]);

        return response()->json([
            'message' => 'LOP conversion declined. Leave remains Paid.',
            'data'    => $leaveRequest
        ]);
    }

    /**
     * Cancel a pending leave request by the applicant or Super Admin.
     */
    public function cancel(Request $request, LeaveRequest $leaveRequest)
    {
        $user = $request->user();
        $isApplicant = ($leaveRequest->user_id === $user->id);

        $applicant = $leaveRequest->user;
        $allOverrides = \App\Models\EmailSetting::getByKey('employee_overrides', []);
        
        $isCustomApprover = collect($allOverrides)->contains(function ($item) use ($applicant, $user) {
            return ($item['enabled'] ?? true) &&
                (int)($item['user_id'] ?? 0) === (int)$applicant->id &&
                (
                    (int)($item['approver_user_id'] ?? 0) === (int)$user->id ||
                    (int)($item['approver_user_id_2'] ?? 0) === (int)$user->id
                );
        });

        $hasAnotherApproverDelegated = collect($allOverrides)->contains(function ($item) use ($applicant, $user) {
            return ($item['enabled'] ?? true) &&
                (int)($item['user_id'] ?? 0) === (int)$applicant->id &&
                (!empty($item['approver_user_id']) || !empty($item['approver_user_id_2'])) &&
                (int)($item['approver_user_id'] ?? 0) !== (int)$user->id &&
                (int)($item['approver_user_id_2'] ?? 0) !== (int)$user->id;
        });

        $isAuthorizedManager = false;
        if ($user->hasRole('Super Admin') || $user->hasRole('HR')) {
            $isAuthorizedManager = true;
        } elseif ($isCustomApprover) {
            $isAuthorizedManager = true;
        } elseif ($user->hasRole('Team Lead')) {
            if (!$hasAnotherApproverDelegated && $applicant->team_id === $user->team_id && !$applicant->hasRole('Team Lead')) {
                $isAuthorizedManager = true;
            }
        }

        $isAdmin = $user->hasRole('Super Admin') || $user->hasRole('HR');

        if (!$isApplicant && !$isAuthorizedManager) {
            return response()->json(['message' => 'Unauthorized to cancel this leave request.'], 403);
        }

        // Regular employees can only cancel pending requests; Super Admin/HR can cancel pending or approved requests
        if (!$isAdmin && $leaveRequest->status !== 'Pending') {
            return response()->json(['message' => "Only pending requests can be cancelled. Current status is {$leaveRequest->status}."], 422);
        }

        // Refund leave balance if cancelling an approved leave
        if ($leaveRequest->status === 'Approved') {
            $this->refundApprovedLeaveBalance($leaveRequest);
        }

        $leaveRequest->update([
            'status'       => 'Cancelled',
            'tl_status'    => 'Cancelled',
            'admin_status' => 'Cancelled',
            'approved_by'  => $user->id,
        ]);

        $this->notifyOnCancel($user, $leaveRequest);

        return response()->json([
            'message' => 'Leave request cancelled successfully and leave balance refunded if applicable.',
            'data'    => $leaveRequest->fresh(['user', 'leaveType', 'approver']),
        ]);
    }

    /**
     * Permanently delete a leave request (Super Admin / HR only).
     * Automatically restores the employee's deducted leave balance if the request was approved.
     */
    public function destroy(Request $request, LeaveRequest $leaveRequest)
    {
        $user = $request->user();
        if (!$user->hasRole('Super Admin') && !$user->hasRole('HR')) {
            return response()->json(['message' => 'Unauthorized to delete leave requests.'], 403);
        }

        DB::beginTransaction();
        try {
            if ($leaveRequest->status === 'Approved') {
                $this->refundApprovedLeaveBalance($leaveRequest);
            }

            $leaveRequest->delete();
            DB::commit();

            return response()->json([
                'message' => 'Leave request deleted successfully and leave balance refunded.',
            ]);
        } catch (\Exception $e) {
            DB::rollBack();
            \Log::error('Failed to delete leave request: ' . $e->getMessage(), ['trace' => $e->getTraceAsString()]);
            return response()->json([
                'message' => 'Failed to delete leave request: ' . $e->getMessage(),
            ], 500);
        }
    }

    /**
     * Restore deducted leave balance to the employee when an approved leave is cancelled or deleted.
     */
    public function refundApprovedLeaveBalance(LeaveRequest $leaveRequest): void
    {
        if ($leaveRequest->status !== 'Approved') {
            return;
        }

        try {
            $balance = LeaveBalance::where('user_id', $leaveRequest->user_id)->first();
            if (!$balance) {
                \Log::warning("Refund balance skipped: LeaveBalance record not found for user {$leaveRequest->user_id}");
                return;
            }

            $leaveTypeName = $leaveRequest->leaveType?->name ?? '';
            $daysCount     = floatval($leaveRequest->days_taken ?? $leaveRequest->actual_leave_days ?? $leaveRequest->days ?? 0);

            $oldPaidCF      = floatval($leaveRequest->paid_cl_carry_forward ?? 0);
            $oldPaidCurrent = floatval($leaveRequest->paid_cl_current_year ?? 0);
            $oldPaidCL      = floatval($leaveRequest->paid_casual_leave ?? 0);
            $oldPaidSL      = floatval($leaveRequest->paid_sick_leave ?? 0);

            // Fallback for Casual Leave if granular split wasn't stored
            if ($oldPaidCF == 0 && $oldPaidCurrent == 0) {
                if ($oldPaidCL > 0) {
                    $oldPaidCurrent = $oldPaidCL;
                } elseif (stripos($leaveTypeName, 'Casual') !== false && !$leaveRequest->is_unpaid) {
                    $oldPaidCurrent = $daysCount;
                }
            }

            // Fallback for Sick Leave
            if ($oldPaidSL == 0 && stripos($leaveTypeName, 'Sick') !== false && !$leaveRequest->is_unpaid) {
                $oldPaidSL = $daysCount;
            }

            \Log::info("Refunding approved leave #{$leaveRequest->id}: user={$leaveRequest->user_id}, cf={$oldPaidCF}, current_cl={$oldPaidCurrent}, sl={$oldPaidSL}, days={$daysCount}");

            if ($oldPaidCF > 0) {
                $balance->cl_carry_forward = floatval($balance->cl_carry_forward ?? 0) + $oldPaidCF;
            }
            if ($oldPaidCurrent > 0) {
                $balance->casual_leave_balance = floatval($balance->casual_leave_balance ?? 0) + $oldPaidCurrent;
            }
            if ($oldPaidSL > 0) {
                $balance->sick_leave_balance = floatval($balance->sick_leave_balance ?? 0) + $oldPaidSL;
            }

            $deductedTotal = $oldPaidCF + $oldPaidCurrent + $oldPaidSL;
            if ($deductedTotal <= 0 && !$leaveRequest->is_unpaid) {
                $deductedTotal = $daysCount;
            }

            $balance->total_leaves_taken = max(0, floatval($balance->total_leaves_taken ?? 0) - $deductedTotal);
            $balance->save();

            // Clear the deducted tracking flags on the leave request
            $leaveRequest->update([
                'paid_cl_carry_forward' => 0,
                'paid_cl_current_year'  => 0,
                'paid_casual_leave'     => 0,
                'paid_sick_leave'       => 0,
            ]);

            \Log::info("Leave balance refunded successfully for user {$leaveRequest->user_id}");
        } catch (\Exception $e) {
            \Log::error("Failed to refund leave balance: " . $e->getMessage(), ['trace' => $e->getTraceAsString()]);
        }
    }

    /**
     * Signed e-mail links (approve / reject). They never change anything themselves: the link is checked,
     * then the person is sent to the approvals page where they sign in and decide.
     */
    public function emailApprove(Request $request, LeaveRequest $leaveRequest)
    {
        return $this->emailActionRedirect($request, $leaveRequest, 'approve');
    }

    public function emailReject(Request $request, LeaveRequest $leaveRequest)
    {
        return $this->emailActionRedirect($request, $leaveRequest, 'reject');
    }

    private function emailActionRedirect(Request $request, LeaveRequest $leaveRequest, string $action)
    {
        if (!$request->hasValidSignature()) {
            return response()->json(['message' => 'Invalid or expired link'], 401);
        }

        $frontendUrl = config('app.frontend_url', 'https://www.workplace.intersmart.in');
        if (str_contains($frontendUrl, 'vercel.app')) {
            $frontendUrl = 'https://www.workplace.intersmart.in';
        }

        return redirect("{$frontendUrl}/leaves/approvals?action={$action}&id={$leaveRequest->id}");
    }
}
