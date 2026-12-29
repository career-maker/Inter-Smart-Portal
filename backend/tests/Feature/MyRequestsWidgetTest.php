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

/** Dashboard "My requests": own requests only, open ones first, with the right state for every approval stage. */
class MyRequestsWidgetTest extends TestCase
{
    use RefreshDatabase;

    public function test_stages_follow_the_approval(): void
    {
        foreach (['Super Admin', 'Team Lead', 'Employee'] as $r) {
            Role::findOrCreate($r, 'web');
        }
        $lead = User::factory()->create(['status' => 'Active', 'first_name' => 'Lea', 'last_name' => 'Dent']);
        $lead->assignRole('Team Lead');
        $team = Team::create(['name' => 'QA', 'team_lead_id' => $lead->id]);
        [$me, $other] = User::factory()->count(2)->create(['status' => 'Active', 'team_id' => $team->id])->all();
        $me->assignRole('Employee');

        $type = LeaveType::firstOrCreate(['name' => 'Casual Leave']);
        $n = 0;
        $leave = function (User $u, string $status, string $tl, string $admin, array $more = []) use ($type, &$n) {
            return LeaveRequest::forceCreate(['user_id' => $u->id, 'leave_type_id' => $type->id, 'start_date' => '2027-01-05', 'end_date' => '2027-01-06',
                'days' => 2, 'reason' => 't', 'status' => $status, 'tl_status' => $tl, 'admin_status' => $admin, 'created_at' => now()->subDays(10 - $n++)] + $more);
        };
        $first = $leave($me, 'Pending', 'Pending', 'Pending');
        $second = $leave($me, 'Pending', 'Approved', 'Pending');
        $single = $leave($me, 'Approved', 'Approved', 'Not Required', ['approved_by' => $lead->id]);
        $rejected = $leave($me, 'Rejected', 'Rejected', 'Pending', ['approved_by' => $lead->id]);
        $leave($me, 'Cancelled', 'Pending', 'Pending');
        $leave($other, 'Pending', 'Pending', 'Pending');
        $wfh = WfhRequest::withoutEvents(fn () => WfhRequest::forceCreate(['user_id' => $me->id, 'start_date' => '2027-01-08', 'end_date' => '2027-01-08', 'wfh_date' => '2027-01-08',
            'reason' => 't', 'status' => 'Approved', 'tl_status' => 'Not Required', 'admin_status' => 'Approved', 'created_at' => now()->subDays(20)]));

        $rows = $this->withHeader('Authorization', 'Bearer ' . $me->createToken('t')->plainTextToken)
            ->getJson('/api/dashboard')->assertOk()->json('widgets.my_requests');

        $this->assertSame(["leave-{$second->id}", "leave-{$first->id}", "leave-{$rejected->id}", "leave-{$single->id}", "wfh-{$wfh->id}"], array_column($rows, 'id'));
        $rows = array_column($rows, null, 'id');
        $states = fn (string $id) => array_column($rows[$id]['steps'], 'state');
        $this->assertSame(['completed', 'active', 'pending'], $states("leave-{$first->id}"));
        $this->assertSame('Waiting for Lea Dent', $rows["leave-{$first->id}"]['steps'][1]['detail']);
        $this->assertSame(['completed', 'completed', 'active'], $states("leave-{$second->id}"));
        $this->assertSame(['completed', 'completed'], $states("leave-{$single->id}"));
        $this->assertSame('By Lea Dent', $rows["leave-{$single->id}"]['steps'][1]['detail']);
        $this->assertSame(['completed', 'rejected'], $states("leave-{$rejected->id}"));
        $this->assertSame(['completed', 'completed'], $states("wfh-{$wfh->id}"));
    }
}
