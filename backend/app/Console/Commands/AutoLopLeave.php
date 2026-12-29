<?php

namespace App\Console\Commands;

use App\Models\BiometricEvent;
use App\Models\LeaveAuditLog;
use App\Models\LeaveRequest;
use App\Models\LeaveType;
use App\Models\User;
use App\Services\UnapprovedLeaveService;
use Carbon\Carbon;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

/**
 * Writes the automatic LOP entries for a COMPLETED working day (rules: UnapprovedLeaveService). Always unpaid: no leave
 * balance is touched. A leave or WFH approved later replaces the entry. Safe to run twice: people with an entry are skipped.
 * Without --date it goes over the last 5 days, so a missed night is caught up and punches that synced late correct the entry.
 */
class AutoLopLeave extends Command
{
    protected $signature = 'leave:auto-lop {--date= : Day to process (YYYY-MM-DD), must be before today} {--user= : Only this user id} {--dry-run : List only, change nothing}';
    protected $description = 'Add automatic LOP (full or half day) for people who did not come, or came after 11:00, without approved leave.';

    public function handle(UnapprovedLeaveService $rules): int
    {
        if ($this->option('date')) {
            return $this->day($rules, Carbon::parse($this->option('date'))->toDateString());
        }
        $result = self::SUCCESS;
        foreach (range(5, 1) as $back) {
            $d = Carbon::today('Asia/Kolkata')->subDays($back)->toDateString();
            if ($d >= UnapprovedLeaveService::START) {
                $result = $this->day($rules, $d); // yesterday comes last and decides the exit code
            }
        }

        return $result;
    }

    private function day(UnapprovedLeaveService $rules, string $d): int
    {
        $today = Carbon::today('Asia/Kolkata')->toDateString();
        $dry = (bool) $this->option('dry-run');
        if ($d >= $today) {
            $this->error('Only completed days can be processed.');
            return self::FAILURE;
        }
        if (!$dry && $d < UnapprovedLeaveService::START) {
            $this->error('Days before ' . UnapprovedLeaveService::START . ' are never changed.');
            return self::FAILURE;
        }
        // A silent device would mark the whole company.
        if (UnapprovedLeaveService::isWorkingDay($d) && !BiometricEvent::whereDate('local_punch_time', $d)->exists()) {
            $this->error("No biometric punches at all on $d: device or sync problem, nothing marked.");
            return self::FAILURE;
        }

        $types = LeaveType::whereIn('name', ['Casual Leave', 'Half Day Casual Leave (Morning)'])->pluck('id', 'name');
        $adminId = User::role('Super Admin')->orderBy('id')->value('id');
        if ($types->count() < 2 || !$adminId) {
            $this->error('A Casual Leave type or a Super Admin is missing.');
            return self::FAILURE;
        }

        if (!$dry) {
            $this->dropOutdated($rules, $d);
        }
        $marks = $rules->forDate($d, $this->option('user') ? [(int) $this->option('user')] : null);
        $users = User::whereIn('id', array_keys($marks))->orderBy('first_name')->get();
        $arrivals = $rules->arrivals($users, $d, $d);
        foreach ($users as $u) {
            $half = $marks[$u->id] === 'half';
            $days = $half ? 0.5 : 1;
            $at = $arrivals[$u->id][$d] ?? null;
            $why = $at ? 'arrived at ' . Carbon::parse($at)->format('g:i A') : 'no biometric punch';
            $note = 'Automatically added: ' . ($half ? 'half day' : 'full day') . " LOP, $why and no approved leave or WFH.";
            if ($dry) {
                $this->line("{$u->employee_code} {$u->first_name} {$u->last_name}: $days day LOP, $why");
                continue;
            }
            DB::transaction(function () use ($u, $d, $days, $half, $note, $types, $adminId) {
                $leave = LeaveRequest::create([
                    'user_id' => $u->id,
                    'leave_type_id' => $types[$half ? 'Half Day Casual Leave (Morning)' : 'Casual Leave'],
                    'start_date' => $d, 'end_date' => $d,
                    'days' => $days, 'actual_leave_days' => $days, 'lop_days' => $days,
                    'reason' => $note, 'is_unpaid' => true, 'unpaid_reason' => $note, 'is_auto' => true,
                    'status' => 'Approved', 'tl_status' => 'Not Required', 'admin_status' => 'Approved', 'approved_by' => $adminId,
                ]);
                LeaveAuditLog::create([
                    'leave_request_id' => $leave->id, 'modified_by' => $adminId, 'previous_value' => null,
                    'new_value' => ['lop_days' => $days, 'date' => $d], 'remarks' => $note,
                ]);
            });
        }
        $this->info(($dry ? '[dry-run] ' : '') . "$d: {$users->count()} employee(s) " . ($dry ? 'would be' : 'were') . ' marked.');

        return self::SUCCESS;
    }

    /** "No punch" entries whose punches arrived from the device afterwards. Entries a Super Admin changed are left alone. */
    private function dropOutdated(UnapprovedLeaveService $rules, string $d): void
    {
        $entries = LeaveRequest::where('is_auto', true)->where('status', 'Approved')->whereDate('start_date', $d)
            ->whereColumn('unpaid_reason', 'reason')->where('reason', 'like', '%no biometric punch%')->get();
        $arrivals = $rules->arrivals(User::whereIn('id', $entries->pluck('user_id'))->get(['id', 'employee_code']), $d, $d);
        foreach ($entries as $entry) {
            if (isset($arrivals[$entry->user_id][$d])) {
                $entry->delete();
                $this->line("$d: entry of user {$entry->user_id} withdrawn, punches arrived later.");
            }
        }
    }
}
