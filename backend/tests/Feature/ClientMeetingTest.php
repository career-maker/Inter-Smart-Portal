<?php

namespace Tests\Feature;

use App\Models\Attendance;
use App\Models\LeaveRequest;
use App\Models\LeaveType;
use App\Models\Team;
use App\Models\User;
use App\Services\UnapprovedLeaveService;
use App\Services\WorkTargetService;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Spatie\Permission\Models\Role;
use Tests\TestCase;

/** Owner's rules of 30 Dec 2026: approved client meetings are working time, everything else stays as it was. */
class ClientMeetingTest extends TestCase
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
        foreach (['Casual Leave', 'Half Day Casual Leave (Morning)'] as $t) {
            LeaveType::firstOrCreate(['name' => $t]);
        }
        $this->admin = User::factory()->create(['status' => 'Active']);
        $this->admin->assignRole('Super Admin');
        $this->at(self::DAY . ' 20:00');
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

    /** @param array<string> $punches times, IN first, then alternating */
    private function person(array $punches = [], ?int $team = null, string $role = 'Employee'): User
    {
        $u = User::factory()->create(['status' => 'Active', 'joining_date' => '2020-01-01', 'team_id' => $team]);
        $u->assignRole($role);
        foreach ($punches as $i => $t) {
            DB::table('biometric_events')->insert(['source_system' => 'essl', 'source_table' => 't', 'source_event_id' => "$u->id-$i", 'user_id' => $u->id,
                'employee_code' => (string) $u->employee_code, 'device_id' => '20', 'direction' => $i % 2 ? 'out' : 'in', 'local_punch_time' => self::DAY . " $t",
                'source_timezone' => 'Asia/Kolkata', 'utc_punch_time' => Carbon::parse(self::DAY . " $t", 'Asia/Kolkata')->utc()]);
        }
        if ($punches) {
            app(\App\Services\BiometricProcessorService::class)->processEvents(DB::table('biometric_events')->where('user_id', $u->id)->pluck('id')->all());
        }

        return $u;
    }

    private function as(User $u): self
    {
        $this->app['auth']->forgetGuards();

        return $this->withHeader('Authorization', 'Bearer ' . $u->createToken('t')->plainTextToken);
    }

    private function ask(User $u, string $from, ?string $to, string $date = self::DAY)
    {
        return $this->as($u)->postJson('/api/client-meetings', ['date' => $date, 'start_time' => $from, 'end_time' => $to, 'client_name' => 'Acme', 'purpose' => 'Demo']);
    }

    private function approved(User $u, string $from, ?string $to): int
    {
        $id = $this->ask($u, $from, $to)->assertCreated()->json('data.id');
        $this->as($this->admin)->postJson("/api/client-meetings/$id/status", ['status' => 'Approved'])->assertOk();

        return $id;
    }

    private function day(User $u, bool $alone = false): array
    {
        return collect($this->as($this->admin)->getJson('/api/reports/attendance-summary?start_date=' . self::DAY . '&end_date=' . self::DAY . ($alone ? "&user_id=$u->id" : ''))
            ->assertOk()->json('data'))->firstWhere('id', $u->id)['daily_status'][0];
    }

    public function test_only_a_super_admin_decides(): void
    {
        $lead = $this->person([], null, 'Team Lead');
        $team = Team::create(['name' => 'Alpha', 'code' => 'A1', 'team_lead_id' => $lead->id]);
        $ann = $this->person([], $team->id);
        $bob = $this->person();
        $id = $this->ask($ann, '15:00', null)->assertCreated()->json('data.id');
        $this->assertSame(1, $this->admin->notifications()->count());
        $this->assertSame('/client-meetings', $this->admin->notifications()->first()->data['action_url']);

        foreach ([$ann, $bob, $lead] as $u) {
            $this->as($u)->postJson("/api/client-meetings/$id/status", ['status' => 'Approved'])->assertStatus(403);
        }
        foreach ([$bob, $lead] as $u) {
            $this->as($u)->postJson("/api/client-meetings/$id/cancel")->assertStatus(403);
        }
        $this->as($bob)->getJson('/api/client-meetings?scope=team')->assertOk()->assertJsonCount(0, 'data.data');
        $this->as($lead)->getJson('/api/client-meetings?scope=team')->assertOk()->assertJsonPath('data.data.0.id', $id)->assertJsonPath('leads_teams', true);
        $this->as($lead)->getJson('/api/client-meetings')->assertOk()->assertJsonCount(0, 'data.data');
        $this->as($this->admin)->getJson('/api/client-meetings?status=Pending')->assertOk()->assertJsonPath('pending', 1)->assertJsonPath('data.data.0.date', self::DAY);

        $this->as($this->admin)->postJson("/api/client-meetings/$id/status", ['status' => 'Rejected'])->assertStatus(422);
        $this->as($this->admin)->postJson("/api/client-meetings/$id/status", ['status' => 'Rejected', 'remarks' => 'No'])->assertOk();
        $this->as($this->admin)->postJson("/api/client-meetings/$id/status", ['status' => 'Approved'])->assertStatus(422);
        $this->assertSame(1, $ann->notifications()->count());
        $this->ask($this->admin, '15:00', null)->assertStatus(403);

        // the employee withdraws a pending request, not an approved one
        $own = $this->ask($ann, '10:00', '11:00')->json('data.id');
        $this->as($ann)->postJson("/api/client-meetings/$own/cancel")->assertOk();
        $done = $this->approved($ann, '10:00', '11:00');
        $this->as($ann)->postJson("/api/client-meetings/$done/cancel")->assertStatus(422);
    }

    public function test_request_limits(): void
    {
        $u = $this->person();
        $this->ask($u, '10:00', '11:00', '2026-12-23')->assertCreated();
        $this->ask($u, '10:00', '11:00', '2026-12-22')->assertStatus(422);
        $this->ask($u, '10:00', '11:00', '2027-01-20')->assertCreated();
        $this->ask($u, '11:00', '10:00')->assertStatus(422);
        $this->ask($u, '18:30', null)->assertStatus(422);
        $this->ask($u, '14:00', null)->assertCreated();
        $this->ask($u, '17:00', '19:00')->assertStatus(422); // overlaps "until 18:30"
        $this->ask($u, '12:00', '14:00')->assertCreated();
    }

    public function test_time_outside_counts_once_and_only_when_approved(): void
    {
        // in 9:00, out 12:00 to 16:00, left 18:30: 5.5 hours in the office
        $u = $this->person(['09:00:00', '12:00:00', '16:00:00', '18:30:00']);
        $id = $this->ask($u, '11:30', '15:00')->assertCreated()->json('data.id'); // half an hour of it still inside
        $this->assertSame([330, []], [$this->day($u)['total_working_minutes'], $this->day($u)['client_meetings']]);
        $this->as($this->admin)->postJson("/api/client-meetings/$id/status", ['status' => 'Approved'])->assertOk();

        $this->assertSame(510, $this->day($u)['total_working_minutes']); // 12:00 to 15:00 added, 15:00 to 16:00 stays a break
        $this->assertSame(510, $this->day($u, true)['total_working_minutes']);
        $this->assertSame([['from' => '11:30', 'to' => '15:00']], $this->day($u)['client_meetings']);
        $this->as($u)->getJson('/api/attendance/details?date=' . self::DAY)->assertOk()->assertJsonPath('total_working_minutes', 510)
            ->assertJsonPath('total_completed_break_minutes', 60)->assertJsonPath('working_sessions.1.label', 'Client meeting');
        $this->as($u)->getJson('/api/attendance/status')->assertOk()->assertJsonPath('client_meeting', ['minutes' => 180, 'break_minutes' => 180]);
        $row = collect($this->as($this->admin)->getJson('/api/reports/daily-attendance?start_date=' . self::DAY . '&end_date=' . self::DAY)->assertOk()->json('data'))->firstWhere('id', $u->id)['rows'][0];
        $this->assertSame([510, 'Present (Client meeting)'], [$row['minutes'], $row['status']]);
        $floor = (new \ReflectionMethod(WorkTargetService::class, 'floorPerDay'))->invoke(app(WorkTargetService::class), [$u->id], self::DAY, self::DAY, self::DAY);
        $this->assertSame(510 * 60, $floor[$u->id][self::DAY]);
        $this->assertSame(330, (int) Attendance::where('user_id', $u->id)->value('total_working_minutes')); // machine figures untouched

        $this->as($this->admin)->postJson("/api/client-meetings/$id/cancel", ['remarks' => 'x'])->assertOk();
        $this->assertSame(330, $this->day($u)['total_working_minutes']);
    }

    public function test_a_running_meeting_counts_up_to_now(): void
    {
        $u = $this->person(['09:00:00', '12:00:00']);
        $this->approved($u, '12:00', null);
        $this->at(self::DAY . ' 13:00');
        $this->assertSame(240, $this->day($u)['total_working_minutes']);
        $inside = $this->person(['09:00:00']);
        $this->approved($inside, '11:00', '12:30'); // never left the office
        $this->as($inside)->getJson('/api/attendance/status')->assertOk()->assertJsonPath('client_meeting.minutes', 0);
    }

    public function test_departure_and_arrival(): void
    {
        $gone = $this->person(['09:00:00', '15:00:00']);
        $this->assertTrue($this->day($gone)['early_departure']);
        $this->approved($gone, '15:00', null);
        $d = $this->day($gone);
        $this->assertSame([false, 'P', 570], [$d['early_departure'], $d['status'], $d['total_working_minutes']]);

        $back = $this->person(['09:00:00', '15:00:00']);
        $this->approved($back, '15:00', '16:00'); // said they would be back, and were not
        $this->assertTrue($this->day($back)['early_departure']);

        $morning = $this->person(['13:00:00', '18:30:00']);
        $this->assertSame('H', $this->day($morning)['status']);
        $this->approved($morning, '09:30', '12:30');
        $d = $this->day($morning);
        $this->assertSame(['P', false, false], [$d['status'], $d['is_late'], $d['unapproved']]);

        $away = $this->person();
        $this->assertSame('L', $this->day($away)['status']);
        $this->approved($away, '09:30', null);
        $d = $this->day($away);
        $this->assertSame(['P', false, false, 540], [$d['status'], $d['is_late'], $d['early_departure'], $d['total_working_minutes']]);
        $this->assertSame(540, $this->day($away, true)['total_working_minutes']);
        $hall = collect($this->as($this->admin)->getJson('/api/hall')->assertOk()->json('employees'))->pluck('status', 'id');
        $this->assertSame('Working', $hall[$away->id]);
        $this->as($this->admin)->getJson('/api/dashboard')->assertOk()->assertJsonPath('admin_data.kpis.on_leave_today', 0);

        $late = $this->person(); // only an afternoon meeting
        $this->approved($late, '14:00', null);
        $this->assertSame('H', $this->day($late)['status']);
        $this->assertSame([$late->id => 'half'], app(UnapprovedLeaveService::class)->forDate(self::DAY));
    }

    public function test_before_the_meeting_starts(): void
    {
        $morning = $this->person();
        $afternoon = $this->person();
        $this->approved($morning, '10:30', null);
        $this->approved($afternoon, '15:30', null);
        $this->at(self::DAY . ' 09:20');
        $this->assertSame(['N', 'N'], [$this->day($morning)['status'], $this->day($afternoon)['status']]);
        $this->at(self::DAY . ' 09:45');
        $this->assertSame(['N', 'L'], [$this->day($morning)['status'], $this->day($afternoon)['status']]);
        $this->assertSame(0, (int) $this->day($morning)['total_working_minutes']);
    }

    public function test_automatic_lop_follows_the_decision(): void
    {
        $this->person(['09:00:00', '18:30:00']);
        $away = $this->person();
        $part = $this->person();
        $other = $this->person();
        $set = $this->person();
        $this->at('2026-12-31 12:30');
        $this->artisan('leave:auto-lop')->assertSuccessful();
        $lop = fn (User $u) => (float) LeaveRequest::where('user_id', $u->id)->where('status', 'Approved')->sum('lop_days');
        $this->assertSame([1.0, 1.0, 1.0], [$lop($away), $lop($part), $lop($other)]);

        $id = $this->approved($away, '09:30', null);
        $this->approved($part, '12:00', null);
        $this->assertSame([0.0, 0.5, 1.0], [$lop($away), $lop($part), $lop($other)]);
        $this->artisan('leave:auto-lop')->assertSuccessful();
        $this->assertSame([0.0, 0.5, 1.0], [$lop($away), $lop($part), $lop($other)]);
        $this->as($this->admin)->postJson("/api/client-meetings/$id/cancel")->assertOk();
        $this->assertSame([1.0, 1], [$lop($away), LeaveRequest::where('user_id', $away->id)->count()]);

        // an entry a Super Admin set by hand stays
        LeaveRequest::where('user_id', $set->id)->update(['unpaid_reason' => 'Set by Super Admin: x']);
        $this->approved($set, '09:30', null);
        $this->assertSame(1.0, $lop($set));
    }
}
