<?php

namespace App\Services;

use App\Models\CommunityPost;
use App\Models\EmployeeBadge;
use App\Models\Holiday;
use App\Models\Recognition;
use App\Models\User;
use App\Models\WorkingDaysOverride;
use App\Notifications\RecognitionNotification;
use App\Services\Email\EmailService;
use Carbon\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * Star awards, judged on ESSL time and Hubstaff time and activity. The two sources are never added together
 * and the targets are fixed: leave, holidays and attendance status do not change them.
 *
 * Weekly (Mon-Fri): Time Star (40h ESSL and 40h Hubstaff), Activity Star (40h Hubstaff, 65% activity,
 * tracked time on all five days). Monthly: Productivity Star (192h Hubstaff, 70%), Performance Star
 * (192h ESSL, 192h Hubstaff, 65%). Activity is the time-weighted Hubstaff figure.
 *
 * The system only works out who is eligible; a Super Admin assigns. An award becomes a recognition (flash
 * ticker for 5 working days, Hall of Fame, email to the employee) and a praise post in Community.
 */
class BadgeService
{
    public const TICKER_WORKING_DAYS = 5;

    /** Minimum minutes, activity percent and weekdays per badge; what is not listed is not required. */
    public const RULES = [
        'time_star' => ['essl' => 2400, 'hubstaff' => 2400],
        'activity_star' => ['hubstaff' => 2400, 'activity' => 65, 'weekdays' => 5],
        'productivity_star' => ['hubstaff' => 11520, 'activity' => 70],
        'performance_star' => ['essl' => 11520, 'hubstaff' => 11520, 'activity' => 65],
    ];

    /** Eligible employees are ranked on these figures, best first. */
    private const RANK_BY = [
        'time_star' => ['hubstaff_minutes', 'essl_minutes'],
        'activity_star' => ['average_activity', 'hubstaff_minutes'],
        'productivity_star' => ['average_activity', 'hubstaff_minutes'],
        'performance_star' => ['average_activity', 'hubstaff_minutes', 'essl_minutes'],
    ];

    public function __construct(private WorkTimeStats $stats)
    {
    }

    /** [start, end] of the working week (Mon-Fri) or calendar month that contains $day. */
    public static function periodBounds(string $period, Carbon $day): array
    {
        $day = $day->copy()->startOfDay();
        if ($period === 'week') {
            $monday = $day->copy()->startOfWeek(Carbon::MONDAY);

            return [$monday, $monday->copy()->addDays(4)];
        }

        return [$day->copy()->startOfMonth(), $day->copy()->endOfMonth()->startOfDay()];
    }

    public static function isFinished(Carbon $end): bool
    {
        return $end->toDateString() < Carbon::now('Asia/Kolkata')->toDateString();
    }

    /**
     * Every badge of the period judged for every active employee (or only $onlyUserId).
     * Returns ['period_start', 'period_end', 'finished', 'badges' => [key => ['eligible' => ranked, 'others' => rest]]].
     */
    public function evaluate(string $period, Carbon $day, ?int $onlyUserId = null): array
    {
        [$start, $end] = self::periodBounds($period, $day);
        $from = $start->toDateString();
        $to = $end->toDateString();
        $finished = self::isFinished($end);

        $hubstaff = $this->stats->hubstaffPerDay($from, $to);
        if ($hubstaff === null) {
            throw new \RuntimeException('Hubstaff is not reachable, so eligibility cannot be checked. Try again later.');
        }

        $keys = array_keys(array_filter(EmployeeBadge::BADGES, fn ($b) => $b['period'] === $period));
        $awarded = EmployeeBadge::whereDate('period_start', $from)->whereIn('badge', $keys)->get()
            ->keyBy(fn ($b) => "{$b->user_id}:{$b->badge}");

        $rows = array_fill_keys($keys, []);
        $users = User::where('status', 'Active')->when($onlyUserId, fn ($q, $id) => $q->where('id', $id))
            ->orderBy('first_name')->get();
        foreach ($users as $user) {
            $hsId = $this->stats->hubstaffIdFor($user);
            $figures = self::figures(
                $hsId ? $this->stats->attendanceDays($user, $from, $to) : [],
                $hsId ? ($hubstaff[$hsId] ?? []) : [],
                $from,
                $to
            );
            foreach ($keys as $key) {
                $given = $awarded->get("{$user->id}:{$key}");
                $rows[$key][] = self::judge($key, $figures, (bool) $hsId, $finished) + [
                    'user_id' => $user->id,
                    'name' => trim("{$user->first_name} {$user->last_name}"),
                    'employee_code' => $user->employee_code,
                    'figures' => $figures,
                    'awarded' => $given ? ['assignment_type' => $given->assignment_type] : null,
                ];
            }
        }

        $badges = [];
        foreach ($keys as $key) {
            $badges[$key] = self::rank($key, $rows[$key]);
        }

        return ['period_start' => $from, 'period_end' => $to, 'finished' => $finished, 'badges' => $badges];
    }

    /** Split into ranked eligible rows and the rest. Only eligible rows ever get a rank. */
    public static function rank(string $badge, array $rows): array
    {
        $eligible = array_values(array_filter($rows, fn ($r) => $r['status'] === 'eligible'));
        usort($eligible, function ($a, $b) use ($badge) {
            foreach (self::RANK_BY[$badge] as $field) {
                if ($cmp = $b['figures'][$field] <=> $a['figures'][$field]) {
                    return $cmp;
                }
            }

            return strcmp($a['name'], $b['name']);
        });
        foreach ($eligible as $i => $row) {
            $eligible[$i]['rank'] = $i + 1;
        }

        return ['eligible' => $eligible, 'others' => array_values(array_filter($rows, fn ($r) => $r['status'] !== 'eligible'))];
    }

    /** Achieved figures for one person, from records dated $from to $to only. */
    public static function figures(array $days, array $hubstaffByDate, string $from, string $to): array
    {
        $essl = $esslDays = 0;
        foreach ($days as $d) {
            $minutes = (int) ($d['total_working_minutes'] ?? 0);
            if ($d['date'] >= $from && $d['date'] <= $to && $minutes > 0) {
                $essl += $minutes;
                $esslDays++;
            }
        }
        $sec = $basis = $recordedDays = $recordedWeekdays = $missingActivity = 0;
        $weighted = 0.0;
        foreach ($hubstaffByDate as $date => $h) {
            if ($date < $from || $date > $to || ($h['sec'] ?? 0) <= 0) {
                continue;
            }
            $recordedDays++;
            $recordedWeekdays += Carbon::parse($date)->isWeekend() ? 0 : 1;
            $sec += (int) $h['sec'];
            $basis += (int) ($h['basis'] ?? $h['sec']);
            $weighted += (float) ($h['weighted'] ?? 0);
            $missingActivity += (int) ($h['missing_activity_sec'] ?? 0);
        }

        return [
            'essl_minutes' => $essl,
            'essl_days' => $esslDays,
            'hubstaff_minutes' => intdiv($sec, 60),
            'recorded_days' => $recordedDays,
            'recorded_weekdays' => $recordedWeekdays,
            // Weighted by time over keyboard/mouse-tracked time, as Hubstaff does. Cut (not rounded) to one
            // decimal so 64.96% never shows or passes as 65%.
            'average_activity' => $basis > 0 ? floor($weighted / $basis * 10 + 1e-6) / 10 : null,
            'activity_incomplete' => $missingActivity > 0,
        ];
    }

    /** ['status' => eligible|not_eligible|pending_data|incomplete_data|not_verifiable, 'reason', 'checks']. */
    public static function judge(string $badge, array $f, bool $mapped, bool $finished): array
    {
        $rule = self::RULES[$badge];
        $labels = ['essl' => 'ESSL hours', 'hubstaff' => 'Hubstaff hours', 'activity' => 'Weighted activity', 'weekdays' => 'Recorded weekdays'];
        $values = ['essl' => $f['essl_minutes'], 'hubstaff' => $f['hubstaff_minutes'], 'activity' => $f['average_activity'], 'weekdays' => $f['recorded_weekdays']];
        $checks = [];
        foreach ($rule as $key => $required) {
            $checks[] = [
                'key' => $key,
                'label' => $labels[$key],
                'required' => $required,
                'actual' => $values[$key],
                'passed' => $values[$key] !== null && $values[$key] >= $required,
            ];
        }

        $missing = match (true) {
            !$mapped => ['not_verifiable', 'No Hubstaff account is mapped to this employee. Administrator review needed.'],
            !$finished => ['pending_data', 'The period has not finished yet.'],
            $f['recorded_days'] === 0 => ['pending_data', 'No Hubstaff records for this period.'],
            isset($rule['essl']) && $f['essl_days'] === 0 => ['pending_data', 'No ESSL records for this period.'],
            isset($rule['activity']) && ($f['average_activity'] === null || $f['activity_incomplete']) => ['not_verifiable', 'Hubstaff activity is missing for some tracked time.'],
            isset($rule['weekdays']) && $f['recorded_weekdays'] < $rule['weekdays'] => ['incomplete_data', 'Hubstaff has time on fewer than five weekdays.'],
            default => null,
        };
        [$status, $reason] = $missing
            ?? [in_array(false, array_column($checks, 'passed'), true) ? 'not_eligible' : 'eligible', null];

        return ['status' => $status, 'reason' => $reason, 'checks' => $checks];
    }

    /**
     * Assign a badge on an admin's confirmation. Eligibility is worked out again here; without it the award
     * needs $override and a note, and is recorded and labelled as an override.
     */
    public function assign(User $target, string $badge, Carbon $day, User $admin, bool $override = false, ?string $note = null): EmployeeBadge
    {
        $period = EmployeeBadge::BADGES[$badge]['period'];
        [$start, $end] = self::periodBounds($period, $day);
        if (!self::isFinished($end)) {
            throw new \InvalidArgumentException('This period has not finished yet.');
        }
        $list = $this->evaluate($period, $day, $target->id)['badges'][$badge];
        $row = $list['eligible'][0] ?? $list['others'][0] ?? null;
        if (!$row) {
            throw new \InvalidArgumentException('Only active employees can be given an award.');
        }
        if ($row['awarded']) {
            throw new \InvalidArgumentException('This award has already been given for this period.');
        }
        $eligible = $row['status'] === 'eligible';
        if (!$eligible && (!$override || trim((string) $note) === '')) {
            throw new \InvalidArgumentException('This employee does not meet the criteria. An override with a reason is needed.');
        }

        return $this->grant($target, $badge, $start, $end, $row['figures'], [
            'assigned_by' => $admin->id,
            'assigned_at' => now(),
            'assignment_type' => $eligible ? 'confirmed' : 'override',
            'eligibility_status' => $row['status'],
            'note' => $eligible ? null : trim((string) $note),
        ], $admin);
    }

    /** Recognition, community praise post, badge record, in-app notification and email. */
    private function grant(User $user, string $badge, Carbon $start, Carbon $end, array $figures, array $audit, User $admin): EmployeeBadge
    {
        $meta = EmployeeBadge::BADGES[$badge];
        $name = trim("{$user->first_name} {$user->last_name}");
        $periodText = $meta['period'] === 'week'
            ? 'the week of ' . $start->format('j M') . ' to ' . $end->format('j M Y')
            : $start->format('F Y');
        // An override did not meet the figures, so they are not announced.
        $detail = $audit['assignment_type'] === 'override' ? '' : sprintf(
            ' %s%s on Hubstaff at %s%% average activity.',
            isset(self::RULES[$badge]['essl']) ? self::hours($figures['essl_minutes']) . ' in the office (ESSL) and ' : '',
            self::hours($figures['hubstaff_minutes']),
            rtrim(rtrim(number_format((float) $figures['average_activity'], 1), '0'), '.')
        );
        $today = Carbon::now('Asia/Kolkata')->startOfDay();

        [$recognition, $saved] = DB::transaction(function () use ($user, $badge, $start, $end, $figures, $audit, $meta, $admin, $name, $periodText, $detail, $today) {
            $recognition = Recognition::create([
                'user_id' => $user->id,
                'title' => $meta['name'],
                'is_custom' => false,
                'start_date' => $today->toDateString(),
                'end_date' => self::workingDaysFrom($today, self::TICKER_WORKING_DAYS)->toDateString(),
                'description' => "Awarded for {$periodText}.{$detail}",
                'icon' => $meta['icon'],
                'is_active' => true,
                'created_by' => $admin->id,
            ]);
            $post = CommunityPost::create([
                'user_id' => $admin->id,
                'content' => "Congratulations to {$name} for earning the {$meta['name']} badge for {$periodText}.{$detail} Keep it up!",
                'type' => 'praise',
                'media_url' => null,
                'poll_data' => [
                    'praised_user_ids' => [$user->id],
                    'praised_user_id' => $user->id,
                    'badge' => "{$meta['icon']} {$meta['name']}",
                    'project_name' => null,
                    'auto_badge' => $badge,
                ],
                'pinned' => false,
            ]);
            // The unique key (user, badge, period) rolls the whole transaction back on a double click.
            $saved = EmployeeBadge::create($audit + [
                'user_id' => $user->id,
                'badge' => $badge,
                'period_start' => $start->toDateString(),
                'period_end' => $end->toDateString(),
                'metrics' => $figures,
                'recognition_id' => $recognition->id,
                'community_post_id' => $post->id,
            ]);

            return [$recognition, $saved];
        });

        // Notifications never undo the award.
        try {
            $user->notify(new RecognitionNotification($recognition, "Congratulations! You have earned the \"{$meta['name']}\" badge for {$periodText}."));
        } catch (\Throwable $e) {
            Log::warning('Badge in-app notification failed: ' . $e->getMessage());
        }
        EmailService::sendRecognitionEmail($user->loadMissing('team'), $recognition);

        return $saved;
    }

    /** The date of the $count-th working day counted from $from (inclusive), skipping weekends and holidays. */
    public static function workingDaysFrom(Carbon $from, int $count): Carbon
    {
        $until = $from->copy()->addDays($count * 3 + 14)->toDateString();
        $holidays = Holiday::whereBetween('date', [$from->toDateString(), $until])->pluck('date')
            ->map(fn ($d) => Carbon::parse($d)->toDateString())->flip();
        $overrides = WorkingDaysOverride::whereBetween('date', [$from->toDateString(), $until])->pluck('date')
            ->map(fn ($d) => Carbon::parse($d)->toDateString())->flip();

        $d = $from->copy();
        $seen = 0;
        while (true) {
            $ds = $d->toDateString();
            if ($overrides->has($ds) || (!$d->isWeekend() && !$holidays->has($ds))) {
                if (++$seen === $count) {
                    return $d;
                }
            }
            $d->addDay();
        }
    }

    private static function hours(int $minutes): string
    {
        return sprintf('%dh %02dm', intdiv($minutes, 60), $minutes % 60);
    }
}
