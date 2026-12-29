<?php

namespace Tests\Feature;

use App\Models\LeaveRequest;
use App\Models\LeaveType;
use App\Models\Team;
use App\Models\User;
use App\Models\WfhRequest;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Spatie\Permission\Models\Role;
use Tests\TestCase;

/** Secondary leads see the data of their teams, for several teams at once, and never decide or manage. */
class SecondaryTeamLeadTest extends TestCase
{
    use RefreshDatabase;

    private function as(User $user): self
    {
        $this->app['auth']->forgetGuards();

        return $this->withHeader('Authorization', 'Bearer ' . $user->createToken('t')->plainTextToken);
    }

    public function test_secondary_lead_sees_teams_but_does_not_approve(): void
    {
        foreach (['Super Admin', 'Team Lead', 'Employee'] as $r) {
            Role::findOrCreate($r, 'web');
        }
        $make = function (string $role, ?Team $team = null) {
            $u = User::factory()->create(['status' => 'Active', 'joining_date' => '2020-01-01', 'team_id' => $team?->id]);
            $u->assignRole($role);

            return $u;
        };
        [$a, $b, $c] = array_map(fn ($n) => Team::create(['name' => $n]), ['Alpha', 'Beta', 'Gamma']);
        $admin = $make('Super Admin');
        $leadA = $make('Team Lead', $a);
        $sam = $make('Employee', $c); // member of Gamma, secondary lead of Alpha and Beta
        $mateC = $make('Employee', $c);
        $annA = $make('Employee', $a);
        $bobB = $make('Employee', $b);

        // Saved from the department form; the primary lead is dropped from the secondary list.
        $this->as($admin)->putJson("/api/teams/{$a->id}", ['name' => 'Alpha', 'team_lead_id' => $leadA->id, 'secondary_lead_ids' => [$sam->id, $leadA->id]])
            ->assertOk()->assertJsonCount(1, 'data.secondary_leads')->assertJsonPath('data.secondary_leads.0.id', $sam->id);
        $this->as($admin)->putJson("/api/teams/{$b->id}", ['name' => 'Beta', 'secondary_lead_ids' => [$sam->id, $leadA->id]])->assertOk();
        $this->as($admin)->putJson("/api/teams/{$b->id}", ['name' => 'Beta'])->assertOk()->assertJsonCount(2, 'data.secondary_leads'); // left out: kept
        $this->as($admin)->postJson('/api/teams', ['name' => 'Delta', 'secondary_lead_ids' => [$mateC->id]])->assertSuccessful()->assertJsonCount(1, 'data.secondary_leads');
        $this->assertSame('Employee', $sam->fresh()->primaryRoleName());
        $this->as($sam)->getJson('/api/me')->assertOk()->assertJsonPath('user.is_secondary_lead', true);

        $type = LeaveType::firstOrCreate(['name' => 'Casual Leave']);
        $leave = fn (User $u) => LeaveRequest::forceCreate(['user_id' => $u->id, 'leave_type_id' => $type->id, 'start_date' => '2027-01-05', 'end_date' => '2027-01-05', 'reason' => 't', 'status' => 'Pending', 'tl_status' => 'Pending', 'admin_status' => 'Pending']);
        [$leaveA, $leaveB] = [$leave($annA), $leave($bobB)];
        $wfhA = WfhRequest::forceCreate(['user_id' => $annA->id, 'start_date' => '2027-01-06', 'end_date' => '2027-01-06', 'wfh_date' => '2027-01-06', 'reason' => 't', 'status' => 'Pending', 'tl_status' => 'Pending', 'admin_status' => 'Pending']);

        // Dashboard: both teams, each with its own people and open requests.
        $teams = collect($this->as($sam)->getJson('/api/dashboard')->assertOk()->json('widgets.teams'))->keyBy('name');
        $this->assertEqualsCanonicalizing(['Alpha', 'Beta'], $teams->keys()->all());
        $this->assertFalse($teams['Alpha']['is_primary']);
        $this->assertSame(2, $teams['Alpha']['pending_count']);
        $this->assertSame([$bobB->id], array_column($teams['Beta']['team_members'], 'id'));

        // The primary lead of Alpha, secondary in Beta: Alpha first, and only Alpha's requests count as theirs.
        $lead = $this->as($leadA)->getJson('/api/dashboard')->assertOk()->json('widgets');
        $this->assertSame([['Alpha', true], ['Beta', false]], array_map(fn ($t) => [$t['name'], $t['is_primary']], $lead['teams']));
        $this->assertContains($annA->id, array_column($lead['team_members'], 'id'));
        $this->assertNotContains($bobB->id, array_column($lead['team_members'], 'id'));

        // Reading: people of the given teams, not colleagues of the own team.
        $list = array_column($this->as($sam)->getJson('/api/reports/employee-list')->assertOk()->json('data'), 'id');
        $this->assertEqualsCanonicalizing([$sam->id, $leadA->id, $annA->id, $bobB->id], $list);
        $this->as($sam)->getJson("/api/attendance/details?date=2026-12-01&user_id={$bobB->id}")->assertOk();
        $this->as($sam)->getJson("/api/attendance/details?date=2026-12-01&user_id={$mateC->id}")->assertStatus(403);
        $this->as($annA)->getJson('/api/reports/employee-list')->assertStatus(403);
        $this->as($annA)->getJson('/api/dashboard')->assertOk()->assertJsonCount(0, 'widgets.teams');
        $this->as($sam)->getJson('/api/calendar?month=1&year=2027')->assertOk()->assertJsonPath('meta.team_name', 'Alpha, Beta');
        $this->as($sam)->getJson('/api/project-tasks')->assertOk();

        // Holiday Calendar: approved leave and WFH of the teams they lead, nobody else's.
        foreach ([$annA, $bobB, $mateC] as $u) {
            LeaveRequest::forceCreate(['user_id' => $u->id, 'leave_type_id' => $type->id, 'start_date' => '2027-02-09', 'end_date' => '2027-02-09', 'reason' => 'private', 'status' => 'Approved']);
        }
        WfhRequest::forceCreate(['user_id' => $annA->id, 'start_date' => '2027-02-10', 'end_date' => '2027-02-10', 'wfh_date' => '2027-02-10', 'reason' => 't', 'status' => 'Approved']);
        $away = fn (User $u) => collect($this->as($u)->getJson('/api/calendar/overview?month=2&year=2027')->assertOk()->json('data'));
        $this->assertEqualsCanonicalizing([$annA->id, $annA->id, $bobB->id], $away($sam)->pluck('user.id')->all());
        $this->assertSame([null], $away($sam)->pluck('reason')->unique()->all());
        $this->assertCount(4, $away($admin));
        $this->as($annA)->getJson('/api/calendar/overview?month=2&year=2027')->assertStatus(403);

        // Deciding stays with the primary lead.
        foreach ([$sam, $leadA] as $viewer) {
            $this->as($viewer)->postJson("/api/leave-requests/{$leaveB->id}/status", ['status' => 'Approved'])->assertStatus(403);
        }
        $this->as($sam)->postJson("/api/leave-requests/{$leaveA->id}/status", ['status' => 'Approved'])->assertStatus(403);
        $this->as($sam)->postJson("/api/wfh-requests/{$wfhA->id}/status", ['status' => 'Approved'])->assertStatus(403);
        $this->as($leadA)->postJson("/api/leave-requests/{$leaveA->id}/status", ['status' => 'Approved'])->assertOk();
        $this->as($sam)->putJson("/api/teams/{$a->id}", ['name' => 'X'])->assertStatus(403);
    }
}
