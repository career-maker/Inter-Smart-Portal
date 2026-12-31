<?php

namespace Tests\Feature;

use App\Models\Attendance;
use App\Models\EmployeeLeavePolicy;
use App\Models\LeaveBalance;
use App\Models\LeavePolicySetting;
use App\Models\LeaveRequest;
use App\Models\LeaveType;
use App\Models\User;
use App\Models\WfhRequest;
use App\Services\UnapprovedLeaveService;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Spatie\Permission\Models\Role;
use Tests\TestCase;

/** 29 Dec 2026: no "Absent"; a day without approval is LOP leave or late coming by the arrival time. */
class UnapprovedLeaveTest extends TestCase
{
    use RefreshDatabase;

    private const DAY = '2026-12-30'; // a Wednesday
    private User $admin;

    protected function setUp(): void
    {
        parent::setUp();
        foreach (['Super Admin', 'HR', 'Team Lead', 'Employee'] as $r) {
            Role::firstOrCreate(['name' => $r]);
        }
        foreach (['Casual Leave', 'Sick Leave', 'Half Day Casual Leave (Morning)', 'Half Day Sick Leave (Morning)'] as $t) {
            LeaveType::firstOrCreate(['name' => $t]);
        }
        $this->admin = User::factory()->create(['status' => 'Active']);
        $this->admin->assignRole('Super Admin');
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    private function at(string $ist): void
    {
        Carbon::setTestNow(Carbon::parse($ist, 'Asia/Kolkata')->utc());
    }

    private function person(?string $in = null, string $dir = 'in', float $sick = 5): User
    {
        $u = User::factory()->create(['status' => 'Active', 'joining_date' => '2020-01-01']);
        $u->assignRole('Employee');
        LeaveBalance::updateOrCreate(['user_id' => $u->id], ['casual_leave_balance' => 5, 'sick_leave_balance' => $sick, 'total_leaves_taken' => 0]);
        if ($in) {
            DB::table('biometric_events')->insert(['source_system' => 'essl', 'source_table' => 't', 'source_event_id' => (string) $u->id, 'user_id' => $u->id,
                'employee_code' => (string) $u->employee_code, 'device_id' => '20', 'direction' => $dir, 'local_punch_time' => self::DAY . " $in",
                'source_timezone' => 'Asia/Kolkata', 'utc_punch_time' => self::DAY . " $in"]);
        }

        return $u;
    }

    private function as(User $u): self
    {
        $this->app['auth']->forgetGuards();

        return $this->withHeader('Authorization', 'Bearer ' . $u->createToken('t')->plainTextToken);
    }

    private function day(User $u): array
    {
        return collect($this->as($this->admin)->getJson('/api/reports/attendance-summary?start_date=' . self::DAY . '&end_date=' . self::DAY)->assertOk()->json('data'))
            ->firstWhere('id', $u->id)['daily_status'][0];
    }

    public function test_verdict_limits(): void
    {
        $noon = Carbon::parse(self::DAY . ' 18:00', 'Asia/Kolkata');
        $v = fn ($t, $d = self::DAY) => UnapprovedLeaveService::verdict($t, $d, $noon);
        $this->assertSame([null, null, 'half', 'half', 'half', 'full'], [$v('09:35:00'), $v('11:00:59'), $v('11:01:00'), $v('14:45:00'), $v('15:00:20'), $v('15:01:00')]);
        $this->assertSame(['full', null, null, null], [$v(null), $v(''), $v('16:00:00', '2026-12-28'), $v(null, '2026-12-31')]);
        $this->assertSame('waiting', UnapprovedLeaveService::verdict(null, self::DAY, Carbon::parse(self::DAY . ' 09:29', 'Asia/Kolkata')));
        $this->assertSame('full', UnapprovedLeaveService::verdict(null, self::DAY, Carbon::parse(self::DAY . ' 09:30', 'Asia/Kolkata')));
    }

    public function test_every_screen_follows_the_arrival_time(): void
    {
        $this->at(self::DAY . ' 09:20');
        $none = $this->person();
        $this->assertSame('N', $this->day($none)['status']);
        $this->as($this->admin)->getJson('/api/dashboard')->assertOk()->assertJsonPath('admin_data.kpis.on_leave_today', 0);

        $this->at(self::DAY . ' 18:00');
        $late = $this->person('10:30:00');
        $half = $this->person('11:20:00');
        $full = $this->person('15:30:00');
        $outOnly = $this->person('18:00:00', 'out');
        $pending = $this->person();
        LeaveRequest::create(['user_id' => $pending->id, 'leave_type_id' => LeaveType::where('name', 'Casual Leave')->value('id'), 'start_date' => self::DAY, 'end_date' => self::DAY, 'days' => 1, 'reason' => 'x', 'status' => 'Pending']);
        $home = $this->person();
        WfhRequest::forceCreate(['user_id' => $home->id, 'start_date' => self::DAY, 'end_date' => self::DAY, 'duration_type' => 'Full', 'reason' => 'x', 'status' => 'Approved']);
        $exempt = $this->person();
        EmployeeLeavePolicy::updateOrCreate(['user_id' => $exempt->id], ['auto_leave_exempt' => true]);

        $got = fn (User $u) => [($d = $this->day($u))['status'], $d['leave_type'], $d['is_late'], $d['unapproved']];
        $this->assertSame(['L', 'LOP', false, true], $got($none));
        $this->assertSame(['P', null, true, false], $got($late));
        $this->assertSame(['H', 'LOP', false, true], $got($half));
        $this->assertSame(['L', 'LOP', false, true], $got($full));
        $this->assertSame('P', $got($outOnly)[0]);
        $this->assertSame('L', $got($pending)[0]);
        $this->assertSame('W', $got($home)[0]);
        $this->assertSame('N', $got($exempt)[0]);

        // none, full and pending are on leave
        $this->as($this->admin)->getJson('/api/dashboard')->assertOk()->assertJsonPath('admin_data.kpis.on_leave_today', 3)
            ->assertJsonPath('admin_data.kpis.on_leave_today_list.0.leave_type', 'Leave (LOP)');
        $hall = collect($this->as($this->admin)->getJson('/api/hall')->assertOk()->json('employees'))->pluck('status', 'id');
        $this->assertSame(['Leave (LOP)', 'Working', 'Half Day Leave', 'Not Checked In'], [$hall[$none->id], $hall[$late->id], $hall[$half->id], $hall[$exempt->id]]);
        $daily = collect($this->as($this->admin)->getJson('/api/reports/daily-attendance?start_date=' . self::DAY . '&end_date=' . self::DAY)->assertOk()->json('data'))->keyBy('id');
        $this->assertSame('On Leave (LOP)', $daily[$none->id]['rows'][0]['status']);
        $this->assertStringContainsString('(Half day LOP)', $daily[$half->id]['rows'][0]['status']);
        $this->assertEquals([0.5, 0.5], [$daily[$half->id]['totals']['present'], $daily[$half->id]['totals']['absent']]);
    }

    public function test_late_comers_carry_arrival_time_and_minutes_late(): void
    {
        LeavePolicySetting::current()->update(['late_threshold_time' => '09:30']);
        $this->at(self::DAY . ' 18:00');
        $got = fn (User $u) => [($d = $this->day($u))['is_late'], $d['late_arrival'], $d['late_minutes']];
        $this->assertSame([true, '10:12', 42], $got($this->person('10:12:40')));
        $this->assertSame([true, '09:30', 0], $got($this->person('09:30:20')));
        $this->assertSame([false, null, null], $got($this->person('09:30:00')));
        $this->assertSame([false, null, null], $got($this->person('11:20:00'))); // half day LOP, not late coming
        $this->as($this->admin)->getJson('/api/reports/attendance-summary?start_date=' . self::DAY . '&end_date=' . self::DAY)->assertJsonPath('late_limit', '09:30');
    }

    public function test_community_lists_the_same_people_on_leave_and_wfh_as_the_hall(): void
    {
        $this->at(self::DAY . ' 16:00');
        $absent = $this->person();
        $half = $this->person('11:30:00');
        $present = $this->person('09:10:00');
        $home = $this->person();
        WfhRequest::create(['user_id' => $home->id, 'wfh_date' => self::DAY, 'start_date' => self::DAY, 'end_date' => self::DAY, 'reason' => 'x', 'status' => 'Approved']);

        $hall = $this->as($present)->getJson('/api/hall')->assertOk()->json('summary');
        $summary = $this->as($present)->getJson('/api/community/summary')->assertOk()->json();

        $leave = array_column($summary['on_leave_today'], 'leave_type', 'id');
        $this->assertSame('Leave (LOP)', $leave[$absent->id]);
        $this->assertArrayNotHasKey($half->id, $leave);
        $this->assertArrayNotHasKey($present->id, $leave);
        $this->assertCount($hall['on_leave'], $leave);
        $this->assertSame([$home->id], array_column($summary['wfh_today'], 'id'));
        $this->assertSame(1, $hall['wfh']);
    }

    public function test_command_adds_lop_once_and_leaves_balances_alone(): void
    {
        $this->at('2026-12-31 07:00');
        $none = $this->person();
        $this->artisan('leave:auto-lop')->assertFailed(); // no punch from anybody: device problem
        $late = $this->person('10:59:00');
        $half = $this->person('11:20:00');
        $this->artisan('leave:auto-lop', ['--dry-run' => true])->assertSuccessful();
        $this->assertSame(0, LeaveRequest::count());
        $this->artisan('leave:auto-lop')->assertSuccessful();
        $this->artisan('leave:auto-lop')->assertSuccessful();
        $this->artisan('leave:auto-lop', ['--date' => '2026-12-28'])->assertFailed();

        $this->assertSame(2, LeaveRequest::where('is_auto', true)->count());
        $this->assertEquals([1, 0.5, 0], [LeaveRequest::where('user_id', $none->id)->sum('lop_days'), LeaveRequest::where('user_id', $half->id)->sum('lop_days'), LeaveRequest::where('user_id', $late->id)->count()]);
        $this->assertEquals([5, 5], array_values(LeaveBalance::where('user_id', $none->id)->first()->only(['casual_leave_balance', 'sick_leave_balance'])));
        $d = $this->day($none);
        $this->assertSame(['L', 'LOP', true], [$d['status'], $d['leave_type'], $d['unapproved']]);
    }

    public function test_approved_sick_leave_replaces_the_automatic_lop(): void
    {
        $this->at('2026-12-31 07:00');
        $this->person('09:30:00');
        [$paid, $empty] = [$this->person(), $this->person(null, 'in', 0)];
        $this->artisan('leave:auto-lop')->assertSuccessful();
        $sick = LeaveType::where('name', 'Sick Leave')->value('id');
        $casual = LeaveType::where('name', 'Casual Leave')->value('id');
        $body = ['start_date' => self::DAY, 'end_date' => self::DAY, 'reason' => 'Fever'];
        $this->as($paid)->postJson('/api/leave-requests', $body + ['leave_type_id' => $casual])->assertStatus(422);

        foreach ([[$paid, 1, 0, 4], [$empty, 0, 1, 0]] as [$u, $paidDays, $lop, $left]) {
            // joined 2020: out of probation unless the policy says otherwise
            $id = $this->as($u)->postJson('/api/leave-requests', $body + ['leave_type_id' => $sick])->assertCreated()->json('data.id');
            $this->assertSame(1, LeaveRequest::where('user_id', $u->id)->where('is_auto', true)->count()); // still LOP until approved
            $this->as($this->admin)->postJson("/api/leave-requests/$id/status", ['status' => 'Approved'])->assertOk();
            $row = LeaveRequest::where('user_id', $u->id)->sole();
            $this->assertEquals([$paidDays, $lop, 'Approved'], [$row->paid_sick_leave, $row->lop_days, $row->status]);
            $this->assertEquals($left, LeaveBalance::where('user_id', $u->id)->value('sick_leave_balance'));
        }
    }

    public function test_super_admin_overrides_the_automatic_lop(): void
    {
        $this->at('2026-12-31 07:00');
        $this->person('09:30:00');
        $u = $this->person();
        $broke = $this->person(null, 'in', 0);
        $this->artisan('leave:auto-lop')->assertSuccessful();
        $id = LeaveRequest::where('user_id', $u->id)->value('id');
        $put = fn (User $by, int $id, $cl, $sl, $lop) => $this->as($by)->putJson("/api/leave-requests/$id/override",
            ['start_date' => self::DAY, 'end_date' => self::DAY, 'paid_casual_leave' => $cl, 'paid_sick_leave' => $sl, 'lop_days' => $lop, 'remarks' => 'x']);
        $balance = fn () => array_map('floatval', array_values(LeaveBalance::where('user_id', $u->id)->first()->only(['casual_leave_balance', 'sick_leave_balance', 'total_leaves_taken'])));

        $put($u, $id, 0, 0, 0)->assertForbidden();
        $put($this->admin, $id, 1, 1, 0)->assertStatus(422);
        $put($this->admin, LeaveRequest::where('user_id', $broke->id)->value('id'), 0, 1, 0)->assertStatus(422);

        // removed: no screen and no later run brings it back
        $put($this->admin, $id, 0, 0, 0)->assertOk();
        $this->assertSame(['N', false], [$this->day($u)['status'], $this->day($u)['unapproved']]);
        $this->artisan('leave:auto-lop')->assertSuccessful();
        $this->assertSame('Cancelled', LeaveRequest::where('user_id', $u->id)->sole()->status);

        $put($this->admin, $id, 0, 0, 0.5)->assertOk();
        $this->assertSame(['H', 'LOP'], [$this->day($u)['status'], $this->day($u)['leave_type']]);
        $this->assertSame([5.0, 5.0, 0.0], $balance());

        $put($this->admin, $id, 0, 1, 0)->assertOk();
        $row = LeaveRequest::where('user_id', $u->id)->sole();
        $this->assertSame(['Sick Leave', 'Approved', false], [$row->leaveType->name, $row->status, (bool) $row->is_auto]);
        $this->assertSame([5.0, 4.0, 1.0], $balance());
        $this->assertSame(['L', false], [$this->day($u)['status'], $this->day($u)['unapproved']]);
    }

    public function test_early_departure_and_short_half_day(): void
    {
        $out = fn (User $u, string $t, string $dir = 'out') => DB::table('biometric_events')->insert(['source_system' => 'essl', 'source_table' => 't', 'source_event_id' => "$u->id-$t",
            'user_id' => $u->id, 'employee_code' => (string) $u->employee_code, 'device_id' => '20', 'direction' => $dir, 'local_punch_time' => self::DAY . " $t",
            'source_timezone' => 'Asia/Kolkata', 'utc_punch_time' => self::DAY . " $t"]);
        LeaveType::firstOrCreate(['name' => 'Half Day Casual Leave (Afternoon)']);
        $half = function (User $u, string $part) {
            LeaveRequest::create(['user_id' => $u->id, 'leave_type_id' => LeaveType::where('name', "Half Day Casual Leave ($part)")->value('id'), 'start_date' => self::DAY, 'end_date' => self::DAY, 'days' => 0.5, 'reason' => 'x', 'status' => 'Approved']);
        };
        $this->at(self::DAY . ' 18:25');
        // [in, out, half day leave] => [early, below 4 hours]
        $cases = [
            ['09:22:00', '18:19:00', null, [true, false]],
            ['09:22:00', '18:30:00', null, [false, false]],
            ['14:00:00', '18:10:00', 'Morning', [true, false]],
            ['09:10:00', '13:35:00', 'Afternoon', [false, false]],
            ['09:10:00', '13:20:00', 'Afternoon', [true, false]],
            ['09:50:00', '13:32:00', 'Afternoon', [false, true]],
        ];
        $people = [];
        foreach ($cases as $i => [$in, $left, $part]) {
            $people[$i] = $this->person($in);
            $out($people[$i], $left);
            $part && $half($people[$i], $part);
        }
        $inside = $this->person('09:22:00'); // came back in, never punched out
        $out($inside, '13:00:00');
        $out($inside, '14:00:00', 'in');
        $notes = fn (User $u) => array_values(array_intersect_key($this->day($u), ['early_departure' => 1, 'short_hours' => 1]));

        $this->assertSame([false, false], $notes($people[0])); // the shift is not over yet
        $this->at(self::DAY . ' 19:00');
        foreach ($cases as $i => $case) {
            $this->assertSame($case[3], $notes($people[$i]), "case $i");
        }
        $this->assertSame([false, false], $notes($inside));
    }

    public function test_leave_list_filters_by_employee_department_and_source(): void
    {
        $this->at('2026-12-31 07:00');
        $this->person('09:30:00');
        [$a, $b] = [$this->person(), $this->person()];
        $team = \App\Models\Team::create(['name' => 'SEO', 'code' => 'SEO-1', 'created_by' => $this->admin->id]);
        $b->update(['team_id' => $team->id]);
        $this->artisan('leave:auto-lop')->assertSuccessful();
        LeaveRequest::create(['user_id' => $a->id, 'leave_type_id' => LeaveType::where('name', 'Sick Leave')->value('id'), 'start_date' => '2027-01-05', 'end_date' => '2027-01-05', 'days' => 1, 'reason' => 'x', 'status' => 'Pending']);
        $count = fn (User $by, string $q) => $this->as($by)->getJson("/api/leave-requests?$q")->assertOk()->json('data.total');

        $this->assertSame([3, 2, 1, 2, 1, 1], array_map(fn ($q) => $count($this->admin, $q),
            ['', "employee_id={$a->id}", "team_id={$team->id}", 'source=auto', 'source=applied', "employee_id={$a->id}&source=auto"]));
        $this->assertSame(0, $count($a, "employee_id={$b->id}")); // never widens what a person may see
    }

    public function test_punches_that_arrive_late_withdraw_the_entry(): void
    {
        $this->at('2026-12-31 07:00');
        $this->person('09:30:00');
        [$u, $kept] = [$this->person(), $this->person()];
        $this->artisan('leave:auto-lop')->assertSuccessful();
        DB::table('biometric_events')->insert(['source_system' => 'essl', 'source_table' => 't', 'source_event_id' => 'late', 'user_id' => $u->id,
            'employee_code' => (string) $u->employee_code, 'device_id' => '20', 'direction' => 'in', 'local_punch_time' => self::DAY . ' 09:35:00',
            'source_timezone' => 'Asia/Kolkata', 'utc_punch_time' => self::DAY . ' 09:35:00']);
        $this->at('2027-01-01 07:00'); // the next night still looks back
        $this->artisan('leave:auto-lop');
        $this->assertSame([0, 1], [LeaveRequest::where('user_id', $u->id)->whereDate('start_date', self::DAY)->count(), LeaveRequest::where('user_id', $kept->id)->whereDate('start_date', self::DAY)->count()]);
    }

    public function test_approved_wfh_replaces_the_automatic_lop(): void
    {
        $this->at('2026-12-31 07:00');
        $this->person('09:30:00');
        $u = $this->person();
        $this->artisan('leave:auto-lop')->assertSuccessful();
        $wfh = WfhRequest::forceCreate(['user_id' => $u->id, 'start_date' => self::DAY, 'end_date' => self::DAY, 'duration_type' => 'Full', 'reason' => 'x', 'status' => 'Pending']);
        $this->assertSame(1, LeaveRequest::where('user_id', $u->id)->count());
        $wfh->update(['status' => 'Approved']);
        $this->assertSame(0, LeaveRequest::where('user_id', $u->id)->count());
    }
}
