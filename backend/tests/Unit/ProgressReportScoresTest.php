<?php

namespace Tests\Unit;

use App\Http\Controllers\Api\ProgressReportController;
use App\Services\WorkTimeStats;
use PHPUnit\Framework\TestCase;

/** Scoring rules of the progress report that need no database. */
class ProgressReportScoresTest extends TestCase
{
    private function call(string $method, ...$args)
    {
        $ref = new \ReflectionClass(ProgressReportController::class);
        $m = $ref->getMethod($method);
        $m->setAccessible(true);

        return $m->invoke($ref->newInstanceWithoutConstructor(), ...$args);
    }

    private function day(string $date, string $status, ?int $minutes = null, bool $late = false): array
    {
        return ['date' => $date, 'status' => $status, 'total_working_minutes' => $minutes, 'is_late' => $late];
    }

    public function test_attendance_ignores_leave_and_days_after_last_full_day(): void
    {
        $days = [
            $this->day('2026-11-02', 'P', 500, true),
            $this->day('2026-11-03', 'W'),
            $this->day('2026-11-04', 'L'),
            $this->day('2026-11-05', 'A'),
            $this->day('2026-11-06', 'OFF'),
            $this->day('2026-11-09', 'A'), // after the last full day: not counted
        ];
        $a = $this->call('attendanceFigures', $days, '2026-11-06');

        $this->assertSame(1, $a['absent']);
        $this->assertSame(1, $a['leave']);
        $this->assertSame(1, $a['late']);
        $this->assertEquals(66.7, $a['score']); // 2 attended of 3 expected; leave not counted
    }

    public function test_floor_time_judges_only_full_office_days(): void
    {
        $days = [
            $this->day('2026-11-02', 'P', 480),
            $this->day('2026-11-03', 'P', 420),
            $this->day('2026-11-04', 'W', 100), // WFH: not judged
            $this->day('2026-11-05', 'H', 200), // half day: not judged
            $this->day('2026-11-06', 'P', null), // no punches: not judged
        ];
        $f = $this->call('floorFigures', $days, '2026-11-30');

        $this->assertSame(2, $f['days_judged']);
        $this->assertSame(1, $f['days_short']);
        $this->assertEquals(50.0, $f['score']);
    }

    public function test_no_floor_days_gives_null_score(): void
    {
        $this->assertNull($this->call('floorFigures', [], '2026-11-30')['score']);
    }

    public function test_hubstaff_activity_normalisation(): void
    {
        $this->assertEquals([3600, 72.0, 3600], WorkTimeStats::activityOf(['tracked' => 3600, 'activity' => 0.72]));
        $this->assertEquals([3600, 72.0, 3600], WorkTimeStats::activityOf(['tracked' => 3600, 'activity' => 72]));
        $this->assertEquals([3600, 50.0, 3600], WorkTimeStats::activityOf(['tracked' => 3600, 'overall' => 1800]));

        // Hubstaff leaves time without keyboard/mouse tracking (meetings) out of the activity average:
        // 30 Nov 2026, 8:00 worked, Hubstaff shows 63%.
        $rows = [
            ['tracked' => 2397, 'input_tracked' => 0, 'overall' => 0],
            ['tracked' => 23293, 'input_tracked' => 23293, 'overall' => 14274],
            ['tracked' => 3155, 'input_tracked' => 3155, 'overall' => 2300],
        ];
        $sec = $basis = 0;
        $weighted = 0.0;
        foreach ($rows as $r) {
            [$t, $pct, $b] = WorkTimeStats::activityOf($r);
            $sec += $t;
            $basis += $b;
            $weighted += $pct * $b;
        }
        $this->assertSame(28845, $sec);
        $this->assertSame(63, (int) round($weighted / $basis));
    }
}
