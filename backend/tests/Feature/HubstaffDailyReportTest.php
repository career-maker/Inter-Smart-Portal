<?php

namespace Tests\Feature;

use App\Models\Attendance;
use App\Models\Team;
use App\Models\User;
use App\Models\WfhRequest;
use App\Services\ProjectManagement\HubstaffService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Spatie\Permission\Models\Role;
use Tests\TestCase;

/** Half-day WFH codes, a lead of several teams, and ESSL floor time in Hubstaff analytics. */
class HubstaffDailyReportTest extends TestCase
{
    use RefreshDatabase;

    private function user(string $role, array $attributes = []): User
    {
        Role::findOrCreate($role, 'web');
        $user = User::factory()->create(['status' => 'Active'] + $attributes);
        $user->assignRole($role);

        return $user;
    }

    public function test_daily_report_and_analytics(): void
    {
        $date = '2026-12-10';
        $admin = $this->user('Super Admin');
        $lead = $this->user('Team Lead', ['first_name' => 'Lena', 'email' => 'lena@example.test']);
        $morning = $this->user('Employee', ['first_name' => 'Mia']);
        $afternoon = $this->user('Employee', ['first_name' => 'Ana']);

        $qa = Team::create(['name' => 'QA', 'code' => 'QA-1', 'team_lead_id' => $lead->id]);
        $web = Team::create(['name' => 'Web', 'code' => 'WEB-1', 'team_lead_id' => $lead->id]);
        $lead->update(['team_id' => $qa->id]);
        $morning->update(['team_id' => $qa->id]);
        $afternoon->update(['team_id' => $web->id]);

        foreach ([[$morning, 'Half-Morning'], [$afternoon, 'Half-Afternoon']] as [$u, $type]) {
            WfhRequest::create(['user_id' => $u->id, 'wfh_date' => $date, 'start_date' => $date, 'end_date' => $date,
                'duration_type' => $type, 'reason' => 't', 'status' => 'Approved']);
        }
        Attendance::create(['user_id' => $lead->id, 'date' => $date, 'check_in_time' => "$date 09:00:00", 'total_working_minutes' => 480]);

        $hs = $this->createMock(HubstaffService::class);
        $hs->method('getDailyActivities')->willReturn(['activities' => [
            ['user_id' => 77, 'project_id' => 1, 'date' => $date, 'tracked' => 3600, 'overall' => 1800, 'input_tracked' => 3600],
        ]]);
        $hs->method('getMembersWithUsers')->willReturn(['users' => [['hubstaff_user_id' => 77, 'email' => 'lena@example.test', 'name' => 'Lena']]]);
        $hs->method('getProjects')->willReturn(['projects' => []]);
        $this->app->instance(HubstaffService::class, $hs);

        $token = ['Authorization' => 'Bearer ' . $admin->createToken('t')->plainTextToken];
        $report = $this->getJson("/api/hubstaff/daily-report?date=$date", $token)->assertOk()->json('departments');
        $byTeam = collect($report)->keyBy('name');

        // Lead is listed first in both teams they lead, and not in GENERAL.
        $this->assertSame($lead->id, $byTeam['QA']['members'][0]['user_id']);
        $this->assertSame($lead->id, $byTeam['WEB']['members'][0]['user_id']);
        $this->assertFalse($byTeam->has('GENERAL') && collect($byTeam['GENERAL']['members'])->contains('user_id', $lead->id));

        $floor = fn ($team, $u) => collect($byTeam[$team]['members'])->firstWhere('user_id', $u->id)['floor_time'];
        $this->assertSame('W1', $floor('QA', $morning));
        $this->assertSame('W2', $floor('WEB', $afternoon));

        // Today's report reads live punches (29 Dec 2026: it crashed for today only).
        $today = now('Asia/Kolkata')->toDateString();
        Attendance::create(['user_id' => $lead->id, 'date' => $today, 'check_in_time' => now(), 'total_working_minutes' => 120]);
        $live = $this->getJson("/api/hubstaff/daily-report?date=$today", $token)->assertOk()->json('departments');
        $this->assertSame('2:00:00', collect(collect($live)->firstWhere('name', 'QA')['members'])->firstWhere('user_id', $lead->id)['floor_time']);

        // Analytics: lead counts under both teams, ESSL floor time is returned.
        $users = $this->getJson("/api/hubstaff/analytics?date=$date&team_id={$web->id}", $token)->assertOk()->json('users');
        $this->assertCount(1, $users);
        $this->assertSame('8h 00m', $users[0]['floor_formatted']);
        $this->assertEqualsCanonicalizing([$qa->id, $web->id], $users[0]['team_ids']);
    }
}
