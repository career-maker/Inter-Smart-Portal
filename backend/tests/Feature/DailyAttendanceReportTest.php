<?php

namespace Tests\Feature;

use App\Http\Controllers\Api\DailyAttendanceReportController;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Spatie\Permission\Models\Role;
use Tests\TestCase;

/** 28 Dec 2026: the portal prints the same Daily Attendance Report as the eSSL software. */
class DailyAttendanceReportTest extends TestCase
{
    use RefreshDatabase;

    // One real day with repeated punches: Attendance Management shows 8h 10m (eSSL's own printout said 4:38).
    private const DAY = '09:35:02i 10:11:36i 10:11:37i 10:28:22o 10:28:23o 10:28:24i 10:46:37o 10:46:40i 12:42:50i 12:42:51i 12:42:54o 12:42:56o 12:46:29o 13:32:34i 13:58:20o 14:06:29i 16:02:26o 16:02:28o 16:10:08i 16:10:10i 16:16:34o 16:16:35o 16:52:35i 17:47:38o 17:47:39o 17:56:26i 19:32:02i 19:32:03o 19:32:04o 19:32:05o 19:32:12i 19:32:29o';

    private function punches(string $s): array
    {
        return array_map(fn ($p) => [substr($p, 0, 8), $p[8] === 'i' ? 'in' : 'out'], explode(' ', $s));
    }

    public function test_duration_matches_attendance_management(): void
    {
        $this->assertSame(['in' => '09:35:02', 'out' => '19:32:29', 'minutes' => 490, 'late' => 0, 'early' => 0],
            DailyAttendanceReportController::calculate($this->punches(self::DAY)));
        $this->assertSame(['in' => '10:00:00', 'out' => '18:30:10', 'minutes' => 450, 'late' => 30, 'early' => 0],
            DailyAttendanceReportController::calculate($this->punches('10:00:00i 13:00:00o 14:00:00i 18:30:10o')));
        $open = DailyAttendanceReportController::calculate($this->punches('09:30:00i 13:00:00o 14:00:00i'));
        $this->assertSame(['', 210, 0], [$open['out'], $open['minutes'], $open['early']]);
        $this->assertSame(0, DailyAttendanceReportController::calculate([])['minutes']);
    }

    public function test_only_super_admin_gets_the_report(): void
    {
        foreach (['Super Admin', 'Employee'] as $r) {
            Role::firstOrCreate(['name' => $r]);
        }
        $admin = User::factory()->create(['status' => 'Active']);
        $admin->assignRole('Super Admin');
        $emp = User::factory()->create(['status' => 'Active', 'employee_code' => '263', 'first_name' => 'K', 'last_name' => 'Abish']);
        $emp->assignRole('Employee');
        foreach ($this->punches(self::DAY) as $i => [$t, $dir]) {
            DB::table('biometric_events')->insert(['source_system' => 'essl', 'source_table' => 't', 'source_event_id' => (string) $i,
                'employee_code' => '263', 'device_id' => '20', 'direction' => $dir, 'local_punch_time' => "2026-12-22 $t",
                'source_timezone' => 'Asia/Kolkata', 'utc_punch_time' => "2026-12-22 $t"]);
        }
        $get = function (User $u, string $q) {
            $this->app['auth']->forgetGuards();

            return $this->withHeader('Authorization', 'Bearer ' . $u->createToken('t')->plainTextToken)->getJson("/api/reports/daily-attendance?$q");
        };
        $day = 'start_date=2026-12-22&end_date=2026-12-22';
        $get($emp, $day)->assertForbidden();
        $get($admin, 'start_date=2026-01-01&end_date=2026-12-22')->assertStatus(422);
        $get($admin, 'start_date=2026-12-22&end_date=2026-12-21')->assertStatus(422);

        $res = $get($admin, $day)->assertOk()->assertJsonPath('range', 'Dec 22 2026  To  Dec 22 2026')->assertJsonCount(1, 'data');
        $row = $res->json('data.0.rows.0');
        $this->assertSame('K ABISH', $res->json('data.0.name'));
        $this->assertSame('22-Dec-2026', $row['date']);
        $this->assertSame('Present', $row['status']);
        $this->assertStringStartsWith('09:35:in(ISE),10:11:in(ISE),10:11:in(ISE),10:28:out(ISO),', $row['punches']);
        $this->assertEquals(['minutes' => 490, 'present' => 1, 'leaves' => 0, 'holiday' => 0, 'absent' => 0, 'weekly_off' => 0], $res->json('data.0.totals'));
        // Next day has no punches, the Saturday is a weekly off.
        $t = $get($admin, 'start_date=2026-12-23&end_date=2026-12-26')->assertOk()->json('data.0.totals');
        $this->assertSame(1, $t['weekly_off']);
    }
}
