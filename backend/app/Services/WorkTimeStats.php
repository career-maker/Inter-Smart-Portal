<?php

namespace App\Services;

use App\Http\Controllers\Api\ReportController;
use App\Models\ProjectUserHubstaffLink;
use App\Models\User;
use App\Services\ProjectManagement\HubstaffService;
use Carbon\Carbon;
use Illuminate\Http\Request;

/**
 * Per-day attendance (ESSL) and Hubstaff figures for one person, shared by the progress report and the badges.
 */
class WorkTimeStats
{
    private ?array $members = null;

    public function __construct(private HubstaffService $hubstaff)
    {
    }

    /** Daily attendance rows from the attendance summary report (status, ESSL minutes, working-day flag). */
    public function attendanceDays(User $target, string $start, string $end): array
    {
        $sub = Request::create('/reports/attendance-summary', 'GET', [
            'start_date' => $start, 'end_date' => $end, 'user_id' => $target->id,
        ]);
        // As the employee themself: the summary then returns exactly their row.
        $sub->setUserResolver(fn () => $target);
        $res = app(ReportController::class)->attendanceSummary($sub)->getData(true);

        return $res['data'][0]['daily_status'] ?? [];
    }

    /** The person's Hubstaff user id: explicit link first, then the same email or full name in Hubstaff. */
    public function hubstaffIdFor(User $target): ?string
    {
        $linked = ProjectUserHubstaffLink::where('user_id', $target->id)->value('hubstaff_user_id');
        if ($linked) {
            return (string) $linked;
        }
        $email = strtolower(trim((string) $target->email));
        $name = strtolower(trim("{$target->first_name} {$target->last_name}"));
        $this->members ??= \Illuminate\Support\Facades\Cache::remember('hubstaff_members_list', 3600, fn () => $this->hubstaff->getMembersWithUsers()['users'] ?? []);
        foreach ($this->members as $m) {
            if (empty($m['hubstaff_user_id'])) {
                continue;
            }
            if (($email && strtolower(trim($m['email'] ?? '')) === $email) || ($name && strtolower(trim($m['name'] ?? '')) === $name)) {
                return (string) $m['hubstaff_user_id'];
            }
        }

        return null;
    }

    /**
     * Tracked seconds and time-weighted activity per Hubstaff user and day:
     * [hubstaff_user_id => [date => ['sec' => int, 'basis' => int, 'weighted' => float]]] (activity = weighted / basis), or null when Hubstaff is not reachable.
     * Fetched month by month so each call stays small and is cached on its own.
     */
    public function hubstaffPerDay(string $start, string $end): ?array
    {
        $out = [];
        $seen = [];
        $cursor = Carbon::parse($start)->startOfDay();
        $stop = Carbon::parse($end);
        while ($cursor->lte($stop)) {
            $chunkEnd = $cursor->copy()->endOfMonth()->min($stop);
            $res = $this->hubstaff->getDailyActivities($cursor->toDateString(), $chunkEnd->toDateString());
            // A failed call has no rows either: that is "unknown", not "nobody worked".
            $failed = isset($res['error']) || (empty($res['activities']) && ($res['debug']['strategy_0_activities_daily']['status'] ?? 200) >= 400);
            if (($res['configured'] ?? true) === false || $failed) {
                return null;
            }
            foreach ($res['activities'] ?? [] as $act) {
                $uid = (string) ($act['user_id'] ?? '');
                // Same date fallbacks as the Hubstaff analytics: daily rows carry `date`, raw slots only a start time.
                $stamp = $act['starts_at'] ?? $act['time_slot'] ?? null;
                $date = !empty($act['date']) ? substr((string) $act['date'], 0, 10)
                    : ($stamp ? Carbon::parse($stamp)->setTimezone('Asia/Kolkata')->toDateString() : null);
                if ($uid === '' || !$date) {
                    continue;
                }
                // Pagination or a repeated sync can return the same Hubstaff record twice: count it once.
                if (isset($act['id'])) {
                    if (isset($seen[$act['id']])) {
                        continue;
                    }
                    $seen[$act['id']] = true;
                }
                [$sec, $pct, $basis] = self::activityOf($act);
                // A row with input time but no activity figure at all is missing data, not 0% activity.
                if ($basis > 0 && !isset($act['activity']) && !isset($act['overall'])) {
                    $out[$uid][$date]['missing_activity_sec'] = ($out[$uid][$date]['missing_activity_sec'] ?? 0) + $basis;
                    $basis = 0;
                }
                $out[$uid][$date]['sec'] = ($out[$uid][$date]['sec'] ?? 0) + $sec;
                $out[$uid][$date]['basis'] = ($out[$uid][$date]['basis'] ?? 0) + $basis;
                $out[$uid][$date]['weighted'] = ($out[$uid][$date]['weighted'] ?? 0) + $pct * $basis;
            }
            $cursor = $chunkEnd->copy()->addDay()->startOfDay();
        }

        return $out;
    }

    /**
     * Tracked seconds, activity percent and the seconds that percent applies to, for one Hubstaff row.
     * Hubstaff averages activity only over time with keyboard/mouse tracking (input_tracked):
     * meetings or mobile time have tracked time but no input, so they count for time and not for activity.
     * Weight averages by the third value: sum(pct * basis) / sum(basis).
     */
    public static function activityOf(array $act): array
    {
        $tracked = (int) ($act['tracked'] ?? 0) + (int) ($act['manual'] ?? 0);
        if ($tracked === 0) {
            $tracked = (int) ($act['input_tracked'] ?? $act['billable'] ?? 0);
        }
        $basis = array_key_exists('input_tracked', $act) ? (int) $act['input_tracked'] : $tracked;
        $raw = (float) ($act['activity'] ?? 0);
        $overall = (float) ($act['overall'] ?? 0);
        if ($raw > 0) {
            $pct = $raw > 100 ? $raw / 100 : ($raw <= 1 ? $raw * 100 : $raw);
        } elseif ($basis > 0 && $overall > 0) {
            $pct = $overall > $basis ? 100.0 : ($overall / $basis) * 100;
        } else {
            $pct = 0.0;
        }

        return [$tracked, $pct, $basis];
    }
}
