<?php

namespace Tests\Feature;

use App\Models\Attendance;
use App\Models\User;
use App\Models\WfhRequest;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Spatie\Permission\Models\Role;
use Tests\TestCase;

/** 29 Dec 2026: a WFH day clocked by hand is reported as manual and WFH, an office day is not. */
class WfhManualEntryTest extends TestCase
{
    use RefreshDatabase;

    public function test_wfh_day_is_marked_manual_and_wfh(): void
    {
        foreach (['Super Admin', 'Employee'] as $r) {
            Role::firstOrCreate(['name' => $r]);
        }
        $admin = User::factory()->create(['status' => 'Active']);
        $admin->assignRole('Super Admin');
        $home = User::factory()->create(['status' => 'Active']);
        $home->assignRole('Employee');
        $office = User::factory()->create(['status' => 'Active']);
        $office->assignRole('Employee');

        WfhRequest::forceCreate(['user_id' => $home->id, 'start_date' => '2026-12-15', 'end_date' => '2026-12-15', 'duration_type' => 'Half-Afternoon', 'reason' => 'Test', 'status' => 'Approved']);
        foreach ([[$home, 'wfh_manual'], [$office, 'biometric']] as [$u, $source]) {
            Attendance::create(['user_id' => $u->id, 'date' => '2026-12-15', 'check_in_time' => '2026-12-15 09:10:00', 'check_out_time' => '2026-12-15 13:00:00', 'status' => 'Present', 'source' => $source]);
        }

        $this->withHeader('Authorization', 'Bearer ' . $admin->createToken('t')->plainTextToken);
        $days = collect($this->getJson('/api/reports/attendance-summary?start_date=2026-12-15&end_date=2026-12-15')->assertOk()->json('data'))
            ->mapWithKeys(fn ($e) => [$e['id'] => $e['daily_status'][0]]);
        $this->assertSame('W', $days[$home->id]['status']);
        $this->assertSame('Half-Afternoon', $days[$home->id]['wfh_type']);
        $this->assertTrue($days[$home->id]['is_manual']);
        $this->assertNull($days[$office->id]['wfh_type']);
        $this->assertFalse($days[$office->id]['is_manual']);

        $detail = $this->getJson("/api/attendance/details?date=2026-12-15&user_id={$home->id}")->assertOk();
        $detail->assertJsonPath('wfh_type', 'Half-Afternoon')->assertJsonPath('is_manual', true);
        $this->assertSame([true, true], array_column($detail->json('raw_punches'), 'is_manual'));
    }
}
