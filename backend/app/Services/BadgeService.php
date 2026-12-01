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
 * Automatic badges, judged on ESSL floor time and Hubstaff time and activity.
 *
 * Weekly (Mon-Sun): Time Star, Activity Star. Monthly: Productivity Star, Performance Star.
 * Hours are pro-rated at 8 hours per working day: approved leave, holidays and weekends ask for nothing,
 * a half day asks for 4 hours, and a WFH day asks for Hubstaff time only (there is no ESSL punch at home).
 * Every badge needs Hubstaff, so people without a Hubstaff account are not judged.
 *
 * An award becomes a recognition (flash ticker for 5 working days, Hall of Fame, email to the employee)
 * and a praise post in Community written as the Super Admin.
 */
class BadgeService
{
    public const DAY_MINUTES = 480;
    public const TICKER_WORKING_DAYS = 5;

    public function __construct(private WorkTimeStats $stats)
    {
    }

    /** [start, end] of the week (Mon-Sun) or month that contains $day. */
    public static function periodBounds(string $period, Carbon $day): array
    {
        $day = $day->copy()->startOfDay();

        return $period === 'week'
            ? [$day->copy()->startOfWeek(Carbon::MONDAY), $day->copy()->endOfWeek(Carbon::SUNDAY)->startOfDay()]
            : [$day->copy()->startOfMonth(), $day->copy()->endOfMonth()->startOfDay()];
    }

    /**
     * Judge and award every active employee for the week or month containing $day.
     * Returns the badges given. Runs again safely: an existing badge is never given twice.
     * $quiet records past badges only: no recognition (ticker, Hall of Fame), Community post or email.
     */
    public function award(string $period, Carbon $day, bool $quiet = false): array
    {
        [$start, $end] = self::periodBounds($period, $day);
        $today = Carbon::now('Asia/Kolkata')->startOfDay();
        if ($end->gte($today)) {
            throw new \InvalidArgumentException("The {$period} {$start->toDateString()} to {$end->toDateString()} has not finished yet.");
        }

        $hubstaff = $this->stats->hubstaffPerDay($start->toDateString(), $end->toDateString());
        if ($hubstaff === null) {
            throw new \RuntimeException('Hubstaff is not reachable; no badges were judged. Run again later.');
        }

        $given = [];
        foreach (User::where('status', 'Active')->get() as $user) {
            $hsId = $this->stats->hubstaffIdFor($user);
            if (!$hsId) {
                continue;
            }
            $days = $this->stats->attendanceDays($user, $start->toDateString(), $end->toDateString());
            $figures = self::figures($days, $hubstaff[$hsId] ?? []);
            foreach (self::earned($period, $figures) as $badge) {
                if ($quiet ? $this->record($user, $badge, $start, $end, $figures) : $this->grant($user, $badge, $start, $end, $figures)) {
                    $given[] = ['user_id' => $user->id, 'badge' => $badge];
                }
            }
        }

        return $given;
    }

    /** Required and achieved minutes plus average activity for one person over the period. */
    public static function figures(array $days, array $hubstaffByDate): array
    {
        $f = ['required_office_minutes' => 0, 'required_hubstaff_minutes' => 0, 'essl_minutes' => 0, 'hubstaff_minutes' => 0, 'average_activity' => null];
        $sec = 0;
        $basis = 0;
        $weighted = 0.0;
        foreach ($days as $d) {
            if ($d['is_working_day'] ?? true) {
                [$office, $tracked] = match ($d['status'] ?? null) {
                    'P', 'A' => [self::DAY_MINUTES, self::DAY_MINUTES],
                    'H' => [self::DAY_MINUTES / 2, self::DAY_MINUTES / 2],
                    'W' => [0, self::DAY_MINUTES],
                    default => [0, 0], // leave, holiday, weekend
                };
                $f['required_office_minutes'] += $office;
                $f['required_hubstaff_minutes'] += $tracked;
            }
            // Time worked on any day counts, weekends included.
            $f['essl_minutes'] += (int) ($d['total_working_minutes'] ?? 0);
            $sec += (int) ($hubstaffByDate[$d['date']]['sec'] ?? 0);
            $basis += (int) ($hubstaffByDate[$d['date']]['basis'] ?? $hubstaffByDate[$d['date']]['sec'] ?? 0);
            $weighted += (float) ($hubstaffByDate[$d['date']]['weighted'] ?? 0);
        }
        $f['hubstaff_minutes'] = intdiv($sec, 60);
        // Hubstaff averages activity over keyboard/mouse-tracked time only.
        $f['average_activity'] = $basis > 0 ? (float) sprintf('%.1f', $weighted / $basis) : null; // exact 71.9, not 71.90000000000002

        return $f;
    }

    /** Badge keys earned for the period from the figures. */
    public static function earned(string $period, array $f): array
    {
        if ($f['required_hubstaff_minutes'] <= 0 || $f['average_activity'] === null) {
            return []; // nothing was asked of them (all leave) or nothing was tracked
        }
        $esslOk = $f['essl_minutes'] >= $f['required_office_minutes'];
        $hubstaffOk = $f['hubstaff_minutes'] >= $f['required_hubstaff_minutes'];
        $activity = $f['average_activity'];

        $earned = $period === 'week'
            ? ['time_star' => $esslOk && $hubstaffOk, 'activity_star' => $hubstaffOk && $activity >= 65]
            : ['productivity_star' => $activity >= 70, 'performance_star' => $esslOk && $hubstaffOk && $activity >= 65];

        return array_keys(array_filter($earned));
    }

    /** Record one past badge without any announcement. False if already given. */
    private function record(User $user, string $badge, Carbon $start, Carbon $end, array $figures): bool
    {
        $badgeRow = EmployeeBadge::firstOrCreate(
            ['user_id' => $user->id, 'badge' => $badge, 'period_start' => $start->toDateString()],
            ['period_end' => $end->toDateString(), 'metrics' => $figures]
        );

        return $badgeRow->wasRecentlyCreated;
    }

    /** Give one badge: recognition, community praise post, in-app notification and email. False if already given. */
    private function grant(User $user, string $badge, Carbon $start, Carbon $end, array $figures): bool
    {
        if (EmployeeBadge::where(['user_id' => $user->id, 'badge' => $badge, 'period_start' => $start->toDateString()])->exists()) {
            return false;
        }
        $meta = EmployeeBadge::BADGES[$badge];
        $admin = User::where('status', 'Active')->whereHas('roles', fn ($q) => $q->where('name', 'Super Admin'))->orderBy('id')->first();
        $name = trim("{$user->first_name} {$user->last_name}");
        $periodText = $meta['period'] === 'week'
            ? 'the week of ' . $start->format('j M') . ' to ' . $end->format('j M Y')
            : $start->format('F Y');
        $detail = sprintf(
            '%s in the office (ESSL) and %s on Hubstaff at %s%% average activity.',
            self::hours($figures['essl_minutes']),
            self::hours($figures['hubstaff_minutes']),
            rtrim(rtrim(number_format((float) $figures['average_activity'], 1), '0'), '.')
        );
        $today = Carbon::now('Asia/Kolkata')->startOfDay();

        [$recognition, $post, $saved] = DB::transaction(function () use ($user, $badge, $start, $end, $figures, $meta, $admin, $name, $periodText, $detail, $today) {
            $recognition = Recognition::create([
                'user_id' => $user->id,
                'title' => $meta['name'],
                'is_custom' => false,
                'start_date' => $today->toDateString(),
                'end_date' => self::workingDaysFrom($today, self::TICKER_WORKING_DAYS)->toDateString(),
                'description' => "Earned for {$periodText}: {$detail}",
                'icon' => $meta['icon'],
                'is_active' => true,
                'created_by' => $admin?->id,
            ]);
            $post = $admin ? CommunityPost::create([
                'user_id' => $admin->id,
                'content' => "Congratulations to {$name} for earning the {$meta['name']} badge for {$periodText}. {$detail} Keep it up!",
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
            ]) : null;
            $saved = EmployeeBadge::create([
                'user_id' => $user->id,
                'badge' => $badge,
                'period_start' => $start->toDateString(),
                'period_end' => $end->toDateString(),
                'metrics' => $figures,
                'recognition_id' => $recognition->id,
                'community_post_id' => $post?->id,
            ]);

            return [$recognition, $post, $saved];
        });

        // Notifications never undo the award.
        try {
            $user->notify(new RecognitionNotification($recognition, "Congratulations! You have earned the \"{$meta['name']}\" badge for {$periodText}."));
        } catch (\Throwable $e) {
            Log::warning('Badge in-app notification failed: ' . $e->getMessage());
        }
        EmailService::sendRecognitionEmail($user->loadMissing('team'), $recognition);

        return (bool) $saved;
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
