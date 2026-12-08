<?php

namespace App\Console\Commands;

use App\Models\BiometricEvent;
use App\Models\Attendance;
use App\Models\Holiday;
use App\Models\LeaveAuditLog;
use App\Models\LeaveBalance;
use App\Models\LeaveRequest;
use App\Models\LeaveType;
use App\Models\User;
use App\Models\WfhRequest;
use App\Models\WorkingDaysOverride;
use Carbon\Carbon;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

/**
 * An employee who did not come in (no punch, no attendance) on a COMPLETED working day, with no leave or
 * WFH applied/approved, gets one auto Casual Leave day: paid from CL balance when there is any, otherwise LOP.
 * Runs next morning only, so late arrivals are never marked. Super Admin can edit/delete the entry afterwards
 * (override / destroy already refund and re-deduct balances).
 */
class AutoDeductAbsentLeave extends Command
{
    protected $signature = 'leave:auto-deduct-absent {--date= : Day to process (YYYY-MM-DD), must be before today} {--dry-run : List only, change nothing}';
    protected $description = 'Auto-deduct a Casual Leave (or LOP) day for employees absent on a completed working day without applying.';

    public function handle(): int
    {
        $today = Carbon::today('Asia/Kolkata');
        $date = $this->option('date') ? Carbon::parse($this->option('date'), 'Asia/Kolkata')->startOfDay() : $today->copy()->subDay();
        if ($date->gte($today)) {
            $this->error('Only completed days can be processed.');
            return self::FAILURE;
        }
        $d = $date->toDateString();
        $dry = (bool) $this->option('dry-run');

        $isWorking = WorkingDaysOverride::whereDate('date', $d)->exists()
            || (!$date->isWeekend() && !Holiday::whereDate('date', $d)->exists());
        if (!$isWorking) {
            $this->info("$d is not a working day. Nothing to do.");
            return self::SUCCESS;
        }

        $leaveType = LeaveType::where('name', 'Casual Leave')->first();
        $systemUserId = User::role('Super Admin')->orderBy('id')->value('id');
        if (!$leaveType || !$systemUserId) {
            $this->error('Casual Leave type or a Super Admin is missing.');
            return self::FAILURE;
        }

        $users = User::where('status', 'Active')
            ->whereDoesntHave('roles', fn ($q) => $q->where('name', 'Super Admin'))
            ->whereDoesntHave('employeeLeavePolicy', fn ($q) => $q->where('auto_leave_exempt', true))
            ->where(fn ($q) => $q->whereNull('joining_date')->orWhereDate('joining_date', '<=', $d))
            ->get();

        $count = 0;
        foreach ($users as $u) {
            $punched = BiometricEvent::where(fn ($q) => $q->where('user_id', $u->id)
                    ->when($u->employee_code, fn ($q2) => $q2->orWhere('employee_code', $u->employee_code)))
                ->whereDate('local_punch_time', $d)->exists();
            if ($punched) continue;

            if (Attendance::where('user_id', $u->id)->whereDate('date', $d)->whereNotNull('check_in_time')->exists()) continue;

            // Any leave (pending or approved) or WFH (pending or approved) covering the day = employee applied.
            $hasLeave = LeaveRequest::where('user_id', $u->id)->whereIn('status', ['Pending', 'Approved'])
                ->whereDate('start_date', '<=', $d)->whereDate('end_date', '>=', $d)->exists();
            if ($hasLeave) continue;
            $hasWfh = WfhRequest::where('user_id', $u->id)->whereIn('status', ['Pending', 'Approved'])
                ->whereDate('start_date', '<=', $d)->whereDate('end_date', '>=', $d)->exists();
            if ($hasWfh) continue;

            $count++;
            if ($dry) { $this->line("would deduct: #{$u->id} {$u->first_name} {$u->last_name}"); continue; }

            DB::transaction(function () use ($u, $d, $leaveType, $systemUserId) {
                $balance = LeaveBalance::where('user_id', $u->id)->lockForUpdate()->first();
                $cf = max(0, (float) ($balance->cl_carry_forward ?? 0));
                $cur = max(0, (float) ($balance->casual_leave_balance ?? 0));
                $fromCF = $cf >= 1 ? 1 : 0;
                $fromCur = (!$fromCF && $cur >= 1) ? 1 : 0;
                $paid = $fromCF + $fromCur;
                $lop = $paid ? 0 : 1;

                if ($balance) {
                    $balance->cl_carry_forward = (float) ($balance->cl_carry_forward ?? 0) - $fromCF;
                    $balance->casual_leave_balance = (float) ($balance->casual_leave_balance ?? 0) - $fromCur;
                    $balance->total_leaves_taken = (float) ($balance->total_leaves_taken ?? 0) + 1;
                    $balance->save();
                }

                $note = 'Auto-deducted: employee was absent and did not apply for leave or WFH.';
                $lr = LeaveRequest::create([
                    'user_id' => $u->id,
                    'leave_type_id' => $leaveType->id,
                    'start_date' => $d,
                    'end_date' => $d,
                    'days' => 1,
                    'actual_leave_days' => 1,
                    'reason' => $note,
                    'status' => 'Approved',
                    'tl_status' => 'Not Required',
                    'admin_status' => 'Approved',
                    'approved_by' => $systemUserId,
                    'is_unpaid' => (bool) $lop,
                    'unpaid_reason' => $lop ? $note . ' No CL balance, so counted as LOP.' : null,
                    'sandwich_leave_days' => 0,
                    'paid_casual_leave' => $paid,
                    'paid_cl_carry_forward' => $fromCF,
                    'paid_cl_current_year' => $fromCur,
                    'paid_sick_leave' => 0,
                    'lop_days' => $lop,
                ]);

                LeaveAuditLog::create([
                    'leave_request_id' => $lr->id,
                    'modified_by' => $systemUserId,
                    'previous_value' => null,
                    'new_value' => ['paid_casual_leave' => $paid, 'lop_days' => $lop, 'date' => $d],
                    'remarks' => $note,
                ]);
            });
        }

        $this->info(($dry ? '[dry-run] ' : '') . "$d: $count employee(s) " . ($dry ? 'would be' : 'were') . ' marked.');
        return self::SUCCESS;
    }
}
