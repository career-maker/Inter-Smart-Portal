<?php

namespace Tests\Feature;

use App\Models\User;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Spatie\Permission\Models\Role;
use Tests\TestCase;

class DashboardAnalyticsTest extends TestCase
{
    use RefreshDatabase;

    public function test_cards_use_real_punches_and_leaves_and_only_the_super_admin_sees_them(): void
    {
        $this->travelTo(Carbon::parse('2026-12-23 12:00', 'Asia/Kolkata')); // a Wednesday
        foreach (['Super Admin', 'Employee'] as $r) {
            Role::findOrCreate($r, 'web');
        }
        [$admin, $a, $b] = User::factory()->count(3)->create(['status' => 'Active'])->all();
        $admin->assignRole('Super Admin');
        $a->assignRole('Employee');

        $punch = fn (User $u, string $at) => DB::table('biometric_events')->insert([
            'source_system' => 't', 'source_table' => 't', 'source_event_id' => uniqid('', true), 'employee_code' => 'x', 'user_id' => $u->id,
            'device_id' => '1', 'direction' => 'in', 'local_punch_time' => $at, 'source_timezone' => 'Asia/Kolkata', 'utc_punch_time' => $at,
        ]);
        foreach (['2026-12-22 09:35:00', '2026-12-22 13:00:00', '2026-12-22 18:40:00', '2026-12-23 09:20:00', '2026-12-20 11:00:00'] as $at) {
            $punch($a, $at);
        }
        $punch($b, '2026-12-22 10:05:00'); // one punch: came in, no way out recorded

        $type = fn (string $n) => DB::table('leave_types')->where('name', $n)->value('id') ?? DB::table('leave_types')->insertGetId(['name' => $n]);
        foreach ([['Casual Leave', 'Approved', 2], ['Casual Leave', 'Pending', 5], ['WFH Full Day', 'Approved', 3]] as [$name, $status, $days]) {
            DB::table('leave_requests')->insert(['user_id' => $a->id, 'leave_type_id' => $type($name), 'start_date' => '2026-03-10', 'end_date' => '2026-03-11', 'reason' => 'x', 'status' => $status, 'days' => $days]);
        }

        $this->actingAs($a, 'sanctum')->getJson('/api/dashboard/analytics')->assertForbidden();
        $d = $this->actingAs($admin, 'sanctum')->getJson('/api/dashboard/analytics')->assertOk()->json();

        $last = end($d['daily']['series']);
        $this->assertSame(['date' => '2026-12-22', 'value' => 2], $last);
        $this->assertNotContains('2026-12-20', array_column($d['daily']['series'], 'date')); // Sunday
        $this->assertSame([1, 1, 1], [$d['weeks'][0]['in'][9], $d['weeks'][0]['in'][10], $d['weeks'][0]['in'][11]]);
        $this->assertSame([1, 1], [$d['weeks'][0]['out'][18], array_sum($d['weeks'][0]['out'])]);
        $this->assertSame([['total' => 1, 'previous' => 2], ['total' => 3, 'previous' => 0]], array_slice($d['departments']['periods'], 0, 2));
        $this->assertCount(1, $d['leave_years']);
        $this->assertEquals([2, 2, 2], [$d['leave_years'][0]['months'][2], array_sum($d['leave_years'][0]['months']), $d['leave_years'][0]['casual']]);
    }
}
