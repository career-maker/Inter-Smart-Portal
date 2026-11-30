<?php

namespace Tests\Unit;

use App\Services\BadgeService;
use PHPUnit\Framework\TestCase;

/** Badge rules: pro-rated hours, WFH asks for Hubstaff time only, activity thresholds. */
class BadgeRulesTest extends TestCase
{
    /** Five working days with the given status and ESSL minutes, Hubstaff hours and activity each day. */
    private function week(array $statuses, int $esslMin, int $hubMin, float $activity): array
    {
        $days = [];
        $hs = [];
        foreach ($statuses as $i => $st) {
            $date = sprintf('2026-11-%02d', 23 + $i);
            $days[] = ['date' => $date, 'status' => $st, 'is_working_day' => true, 'total_working_minutes' => in_array($st, ['P', 'H']) ? $esslMin : null];
            if ($st !== 'L') {
                $hs[$date] = ['sec' => $hubMin * 60, 'weighted' => $activity * $hubMin * 60];
            }
        }
        // weekend, not a working day
        $days[] = ['date' => '2026-11-28', 'status' => 'OFF', 'is_working_day' => false, 'total_working_minutes' => null];

        return BadgeService::figures($days, $hs);
    }

    public function test_full_week_at_eight_hours_and_good_activity_earns_both_weekly_badges(): void
    {
        $f = $this->week(['P', 'P', 'P', 'P', 'P'], 480, 480, 70);
        $this->assertSame(2400, $f['required_office_minutes']);
        $this->assertSame(['time_star', 'activity_star'], BadgeService::earned('week', $f));
    }

    public function test_short_essl_time_loses_time_star_only(): void
    {
        $f = $this->week(['P', 'P', 'P', 'P', 'P'], 470, 480, 70);
        $this->assertSame(['activity_star'], BadgeService::earned('week', $f));
    }

    public function test_low_activity_loses_activity_star(): void
    {
        $f = $this->week(['P', 'P', 'P', 'P', 'P'], 480, 480, 64.9);
        $this->assertSame(['time_star'], BadgeService::earned('week', $f));
    }

    public function test_leave_day_is_pro_rated(): void
    {
        $f = $this->week(['P', 'P', 'P', 'P', 'L'], 480, 480, 70);
        $this->assertSame(1920, $f['required_hubstaff_minutes']);
        $this->assertSame(['time_star', 'activity_star'], BadgeService::earned('week', $f));
    }

    public function test_wfh_day_needs_hubstaff_but_no_essl(): void
    {
        $f = $this->week(['P', 'P', 'P', 'P', 'W'], 480, 480, 70);
        $this->assertSame(1920, $f['required_office_minutes']);
        $this->assertSame(2400, $f['required_hubstaff_minutes']);
        $this->assertSame(['time_star', 'activity_star'], BadgeService::earned('week', $f));
    }

    public function test_absent_day_still_needs_hours(): void
    {
        $f = $this->week(['P', 'P', 'P', 'P', 'A'], 480, 480, 70);
        $this->assertSame(['activity_star'], BadgeService::earned('week', $f)); // ESSL short by a day
    }

    public function test_whole_week_on_leave_earns_nothing(): void
    {
        $f = $this->week(['L', 'L', 'L', 'L', 'L'], 0, 0, 0);
        $this->assertSame([], BadgeService::earned('week', $f));
    }

    public function test_monthly_rules(): void
    {
        $good = $this->week(['P', 'P', 'P', 'P', 'P'], 480, 480, 72);
        $this->assertSame(['productivity_star', 'performance_star'], BadgeService::earned('month', $good));
        $mid = $this->week(['P', 'P', 'P', 'P', 'P'], 480, 480, 66);
        $this->assertSame(['performance_star'], BadgeService::earned('month', $mid));
        $shortHours = $this->week(['P', 'P', 'P', 'P', 'P'], 480, 400, 75);
        $this->assertSame(['productivity_star'], BadgeService::earned('month', $shortHours));
    }
}
