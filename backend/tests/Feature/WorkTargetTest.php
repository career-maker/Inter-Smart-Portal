<?php

namespace Tests\Feature;

use App\Models\Attendance;
use App\Models\Holiday;
use App\Models\LeaveRequest;
use App\Models\LeaveType;
use App\Models\Team;
use App\Models\User;
use App\Models\WorkingDaysOverride;
use App\Services\ProjectManagement\HubstaffService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Spatie\Permission\Models\Role;
use Tests\TestCase;

/** Mandatory hours: 8 a working day, holiday and leave off, extra working day on; people see only what they may. */
class WorkTargetTest extends TestCase
{
    use RefreshDatabase;

    private function as(User $user): self
    {
        $this->app['auth']->forgetGuards();

        return $this->withHeader('Authorization', 'Bearer ' . $user->createToken('t')->plainTextToken);
    }

    public function test_targets_and_visibility(): void
    {
        $this->travelTo('2026-12-23 12:00:00'); // Wednesday
        foreach (['Super Admin', 'Team Lead', 'Employee'] as $r) {
            Role::findOrCreate($r, 'web');
        }
        $make = function (string $role, array $a = []) {
            $u = User::factory()->create(['status' => 'Active', 'joining_date' => '2020-01-01'] + $a);
            $u->assignRole($role);

            return $u;
        };
        $team = Team::create(['name' => 'QA', 'code' => 'QA-1']);
        $admin = $make('Super Admin');
        $lead = $make('Team Lead', ['team_id' => $team->id, 'email' => 'lead@example.test']);
        $ana = $make('Employee', ['team_id' => $team->id, 'email' => 'ana@example.test']);
        $ben = $make('Employee', ['team_id' => $team->id, 'email' => 'ben@example.test']);
        $other = $make('Employee');

        // Week 21 to 27 Dec: Friday is a holiday, Saturday an extra working day, Ana has half a day's leave on Tuesday.
        Holiday::create(['name' => 'Christmas', 'date' => '2026-12-25', 'type' => 'Public']);
        WorkingDaysOverride::create(['date' => '2026-12-26']);
        $type = LeaveType::firstOrCreate(['name' => 'Half Day Casual Leave (Morning)']);
        LeaveRequest::forceCreate(['user_id' => $ana->id, 'leave_type_id' => $type->id, 'start_date' => '2026-12-22', 'end_date' => '2026-12-22', 'reason' => 't', 'status' => 'Approved']);
        Attendance::create(['user_id' => $ana->id, 'date' => '2026-12-21', 'check_in_time' => '2026-12-21 04:00:00', 'check_out_time' => '2026-12-21 12:30:00', 'total_working_minutes' => 480, 'status' => 'Present']);

        $hs = $this->createMock(HubstaffService::class);
        $hs->method('getDailyActivities')->willReturn(['activities' => [
            ['id' => 1, 'user_id' => 71, 'project_id' => 1, 'date' => '2026-12-21', 'tracked' => 7 * 3600, 'overall' => 3600, 'input_tracked' => 7 * 3600],
            ['id' => 2, 'user_id' => 72, 'project_id' => 1, 'date' => '2026-12-21', 'tracked' => 3600, 'overall' => 1800, 'input_tracked' => 3600],
        ]]);
        $hs->method('getMembersWithUsers')->willReturn(['users' => [
            ['hubstaff_user_id' => 73, 'email' => 'lead@example.test', 'name' => 'Lead'], ['hubstaff_user_id' => 71, 'email' => 'ana@example.test', 'name' => 'Ana'], ['hubstaff_user_id' => 72, 'email' => 'ben@example.test', 'name' => 'Ben'],
        ]]);
        $hs->method('getProjects')->willReturn(['projects' => []]);
        $this->app->instance(HubstaffService::class, $hs);

        $week = $this->as($ana)->getJson('/api/hubstaff/targets')->assertOk()->assertJsonCount(1, 'data')->json('data.0.periods.week');
        $this->assertSame(['2026-12-21', '2026-12-27'], [$week['start'], $week['end']]);
        $this->assertSame(36 * 3600, $week['required_seconds']); // 40 - 8 holiday + 8 extra day - 4 leave
        $this->assertSame(12 * 3600, $week['due_seconds']);      // Monday 8, Tuesday 4
        $this->assertSame(7 * 3600, $week['tracked_seconds']);
        $this->assertSame(8 * 3600, $week['floor_seconds']);
        $this->assertSame(['seconds' => 7 * 3600, 'days' => 1], $week['tracked_average']);
        $this->assertSame(['seconds' => 8 * 3600, 'days' => 1], $week['floor_average']); // days without work do not count

        // Hubstaff not answering means "unknown", never "0 hours done".
        \Illuminate\Support\Facades\Cache::flush();
        $down = $this->createMock(HubstaffService::class);
        $down->method('getDailyActivities')->willReturn(['configured' => true, 'activities' => [], 'error' => 'x']);
        $this->app->instance(HubstaffService::class, $down);
        $this->assertNull($this->as($ana)->getJson('/api/hubstaff/targets')->assertOk()->json('data.0.periods.week.tracked_seconds'));
        \Illuminate\Support\Facades\Cache::flush();
        $this->app->instance(HubstaffService::class, $hs);

        // A plain employee: own row only, in both endpoints.
        $this->as($ana)->getJson("/api/hubstaff/targets?user_id={$ben->id}")->assertStatus(403);
        $this->as($ana)->getJson('/api/hubstaff/targets?scope=team')->assertOk()->assertJsonCount(1, 'data');
        $own = $this->as($ana)->getJson('/api/hubstaff/analytics?date=2026-12-21')->assertOk()->json();
        $this->assertSame([$ana->id], array_column($own['users'], 'user_id'));
        $this->assertSame([$ana->id], array_column($own['projects'][0]['members'], 'user_id'));
        $this->assertSame(7 * 3600, $own['summary']['total_tracked_seconds']);
        $this->assertSame(8 * 3600, $own['users'][0]['required_seconds']);

        // Lead: the team, not other people. Admin: everyone except Super Admins; no Hubstaff account gives null.
        $ids = fn (User $u) => collect($this->as($u)->getJson('/api/hubstaff/targets?scope=team')->assertOk()->json('data'))->keyBy('user_id');
        $this->assertEqualsCanonicalizing([$lead->id, $ana->id, $ben->id], $ids($lead)->keys()->all());
        $all = $ids($admin);
        $this->assertEqualsCanonicalizing([$lead->id, $ana->id, $ben->id, $other->id], $all->keys()->all());
        $this->assertFalse($all[$other->id]['hubstaff_linked']);
        $this->assertNull($all[$other->id]['periods']['week']['tracked_seconds']);
        // The lead has an account that never tracked anything: the same as no Hubstaff.
        $this->assertFalse($all[$lead->id]['hubstaff_linked']);
        $this->assertNull($all[$lead->id]['periods']['week']['tracked_seconds']);
        $this->assertTrue($all[$ben->id]['hubstaff_linked']);
        $this->assertCount(2, $this->as($admin)->getJson('/api/hubstaff/analytics?date=2026-12-21')->assertOk()->json('users'));
    }
}
