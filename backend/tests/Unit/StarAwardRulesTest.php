<?php

namespace Tests\Unit;

use App\Services\BadgeService;
use App\Services\ProjectManagement\HubstaffService;
use App\Services\WorkTimeStats;
use PHPUnit\Framework\TestCase;

/** Eligibility rules for the four star awards. No database: figures and judging are pure. */
class StarAwardRulesTest extends TestCase
{
    private const WEEK = ['2026-11-02', '2026-11-06'];
    private const MONTH = ['2026-11-01', '2026-11-30'];

    /** ESSL rows and Hubstaff days for the given November dates, each with the same minutes and activity. */
    private function data(array $dates, int $esslMinutes, int $hsMinutes, float $activity, string $status = 'P'): array
    {
        $days = $hs = [];
        foreach ($dates as $d) {
            $date = sprintf('2026-11-%02d', $d);
            $days[] = ['date' => $date, 'status' => $status, 'total_working_minutes' => $esslMinutes];
            if ($hsMinutes > 0) {
                $hs[$date] = ['sec' => $hsMinutes * 60, 'basis' => $hsMinutes * 60, 'weighted' => $activity * $hsMinutes * 60];
            }
        }

        return [$days, $hs];
    }

    private function verdict(string $badge, array $data, array $period = self::WEEK, bool $mapped = true): string
    {
        return BadgeService::judge($badge, BadgeService::figures($data[0], $data[1], ...$period), $mapped, true)['status'];
    }

    public function test_every_condition_met_and_exact_thresholds(): void
    {
        $week = $this->data(range(2, 6), 480, 480, 65); // exactly 40h, 40h, 65%
        $this->assertSame('eligible', $this->verdict('time_star', $week));
        $this->assertSame('eligible', $this->verdict('activity_star', $week));

        $month = $this->data(range(1, 24), 480, 480, 70); // exactly 192h
        $this->assertSame('eligible', $this->verdict('productivity_star', $month, self::MONTH));
        $this->assertSame('eligible', $this->verdict('performance_star', $month, self::MONTH));
    }

    public function test_just_below_a_threshold_fails(): void
    {
        $this->assertSame('not_eligible', $this->verdict('time_star', $this->data(range(2, 6), 480, 479, 90)));
        $this->assertSame('not_eligible', $this->verdict('activity_star', $this->data(range(2, 6), 480, 480, 64.96)));
        $this->assertSame('not_eligible', $this->verdict('productivity_star', $this->data(range(1, 24), 480, 480, 69.99), self::MONTH));
        $this->assertSame('not_eligible', $this->verdict('performance_star', $this->data(range(1, 24), 479, 480, 80), self::MONTH));
    }

    public function test_one_condition_is_not_enough_and_sources_are_never_added(): void
    {
        // 45h ESSL but 38h Hubstaff, and the reverse: 83h together must not count.
        $this->assertSame('not_eligible', $this->verdict('time_star', $this->data(range(2, 6), 540, 456, 90)));
        $this->assertSame('not_eligible', $this->verdict('time_star', $this->data(range(2, 6), 456, 540, 90)));
        $this->assertSame('not_eligible', $this->verdict('productivity_star', $this->data(range(1, 24), 480, 400, 95), self::MONTH));
        $this->assertSame('not_eligible', $this->verdict('performance_star', $this->data(range(1, 24), 240, 480, 95), self::MONTH));
        $this->assertSame('not_eligible', $this->verdict('performance_star', $this->data(range(1, 24), 480, 480, 64), self::MONTH));
    }

    public function test_missing_data_is_reported_not_treated_as_zero(): void
    {
        $noEssl = $this->data(range(2, 6), 0, 480, 90);
        $this->assertSame('pending_data', $this->verdict('time_star', $noEssl));
        $this->assertSame('eligible', $this->verdict('activity_star', $noEssl)); // needs no ESSL

        $noHubstaff = $this->data(range(2, 6), 480, 0, 0);
        $this->assertSame('pending_data', $this->verdict('time_star', $noHubstaff));
        $this->assertSame('pending_data', $this->verdict('activity_star', $noHubstaff));

        $this->assertSame('not_verifiable', $this->verdict('time_star', $this->data(range(2, 6), 480, 480, 90), self::WEEK, false));

        [$days, $hs] = $this->data(range(1, 24), 480, 480, 80);
        $hs['2026-11-02']['missing_activity_sec'] = 3600;
        $this->assertSame('not_verifiable', $this->verdict('productivity_star', [$days, $hs], self::MONTH));
        $this->assertSame('not_verifiable', $this->verdict('performance_star', [$days, $hs], self::MONTH));

        $unfinished = BadgeService::judge('time_star', BadgeService::figures(...$this->data(range(2, 6), 480, 480, 90), ...self::WEEK), true, false);
        $this->assertSame('pending_data', $unfinished['status']);
    }

    public function test_weekends_and_short_weeks_do_not_count(): void
    {
        // Four weekdays of 10h plus the following weekend: still only four recorded weekdays.
        $data = $this->data([2, 3, 4, 5, 7, 8], 600, 600, 90);
        $this->assertSame('incomplete_data', $this->verdict('activity_star', $data));
        $figures = BadgeService::figures($data[0], $data[1], ...self::WEEK);
        $this->assertSame(2400, $figures['hubstaff_minutes']);
        $this->assertSame(4, $figures['recorded_weekdays']);
    }

    public function test_leave_does_not_change_the_target(): void
    {
        // 23 days worked and one day on leave: 184h stays short of the fixed 192h.
        [$days, $hs] = $this->data(range(1, 23), 480, 480, 80);
        $days[] = ['date' => '2026-11-24', 'status' => 'L', 'total_working_minutes' => null];
        $this->assertSame('not_eligible', $this->verdict('productivity_star', [$days, $hs], self::MONTH));
        $this->assertSame('not_eligible', $this->verdict('performance_star', [$days, $hs], self::MONTH));
    }

    public function test_a_past_period_uses_only_its_own_dates(): void
    {
        [$days, $hs] = $this->data(range(1, 24), 480, 480, 80);
        $days[] = ['date' => '2026-12-01', 'total_working_minutes' => 600];
        $hs['2026-12-01'] = ['sec' => 36000, 'basis' => 36000, 'weighted' => 0];
        $hs['2026-10-31'] = ['sec' => 36000, 'basis' => 36000, 'weighted' => 0];
        $figures = BadgeService::figures($days, $hs, ...self::MONTH);
        $this->assertSame(11520, $figures['essl_minutes']);
        $this->assertSame(11520, $figures['hubstaff_minutes']);
        $this->assertSame(80.0, $figures['average_activity']);
    }

    public function test_only_eligible_rows_are_ranked(): void
    {
        $row = fn (string $name, string $status, float $activity) => ['name' => $name, 'status' => $status,
            'figures' => ['average_activity' => $activity, 'hubstaff_minutes' => 12000, 'essl_minutes' => 12000]];

        $none = BadgeService::rank('productivity_star', [$row('A', 'not_eligible', 99), $row('B', 'pending_data', 98)]);
        $this->assertSame([], $none['eligible']);
        $this->assertCount(2, $none['others']);

        // The highest value does not win unless it is eligible, and the list is not padded to ten.
        $some = BadgeService::rank('productivity_star', [
            $row('Top but short', 'not_eligible', 99), $row('Second', 'eligible', 72),
            $row('First', 'eligible', 81), $row('Third', 'eligible', 71), $row('No data', 'incomplete_data', 100),
        ]);
        $this->assertSame(['First', 'Second', 'Third'], array_column($some['eligible'], 'name'));
        $this->assertSame([1, 2, 3], array_column($some['eligible'], 'rank'));
        foreach ($some['others'] as $other) {
            $this->assertArrayNotHasKey('rank', $other);
        }
    }

    public function test_project_records_are_weighted_by_time_and_duplicates_counted_once(): void
    {
        $record = fn (int $id, int $hours, float $pct) => ['id' => $id, 'user_id' => 7, 'date' => '2026-11-02',
            'tracked' => $hours * 3600, 'input_tracked' => $hours * 3600, 'overall' => (int) ($hours * 36 * $pct)];
        $hubstaff = $this->createMock(HubstaffService::class);
        $hubstaff->method('getDailyActivities')->willReturn(['configured' => true, 'activities' => [
            $record(1, 6, 80), $record(2, 2, 40), $record(1, 6, 80), // two projects, one repeated by a resync
        ]]);

        $day = (new WorkTimeStats($hubstaff))->hubstaffPerDay('2026-11-02', '2026-11-02')['7']['2026-11-02'];

        $this->assertSame(8 * 3600, $day['sec']);
        $this->assertEqualsWithDelta(70.0, $day['weighted'] / $day['basis'], 0.01); // not the plain average, 60
    }
}
