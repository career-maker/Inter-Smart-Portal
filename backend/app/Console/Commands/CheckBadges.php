<?php

namespace App\Console\Commands;

use App\Models\EmployeeBadge;
use App\Services\BadgeService;
use Carbon\Carbon;
use Illuminate\Console\Command;

/** Never assigns anything. Lists who qualifies, or rechecks badges given earlier against the current rules. */
class CheckBadges extends Command
{
    protected $signature = 'badges:check {period? : week or month} {--date= : any date inside the period (default: the last finished one)} {--recheck : judge every automatic badge already given and store the result beside it}';

    protected $description = 'Show star award eligibility, or recheck earlier awards (assigns nothing)';

    public function handle(BadgeService $badges): int
    {
        try {
            return $this->option('recheck') ? $this->recheck($badges) : $this->show($badges);
        } catch (\RuntimeException $e) {
            $this->error($e->getMessage());

            return self::FAILURE;
        }
    }

    private function show(BadgeService $badges): int
    {
        $period = $this->argument('period');
        if (!in_array($period, ['week', 'month'], true)) {
            $this->error('Give a period (week or month) or --recheck.');

            return self::INVALID;
        }
        $today = Carbon::now('Asia/Kolkata');
        $day = $this->option('date')
            ? Carbon::parse($this->option('date'), 'Asia/Kolkata')
            : ($period === 'week' ? $today->copy()->subWeek() : $today->copy()->subMonthNoOverflow());
        $result = $badges->evaluate($period, $day);
        $this->info("{$result['period_start']} to {$result['period_end']}");
        foreach ($result['badges'] as $key => $list) {
            $this->line('');
            $this->info(EmployeeBadge::BADGES[$key]['name'] . ': ' . count($list['eligible']) . ' eligible');
            $this->table(['Rank', 'Employee', 'Status', 'ESSL min', 'Hubstaff min', 'Activity', 'Weekdays'], array_map(fn ($r) => [
                $r['rank'] ?? '-', $r['name'], $r['status'], $r['figures']['essl_minutes'], $r['figures']['hubstaff_minutes'],
                $r['figures']['average_activity'] ?? '-', $r['figures']['recorded_weekdays'],
            ], [...$list['eligible'], ...$list['others']]));
        }

        return self::SUCCESS;
    }

    private function recheck(BadgeService $badges): int
    {
        $failing = $checked = 0;
        $groups = EmployeeBadge::where('assignment_type', 'automatic')->get()
            ->groupBy(fn ($b) => EmployeeBadge::BADGES[$b->badge]['period'] . '|' . $b->period_start->toDateString());
        foreach ($groups as $group => $rows) {
            [$period, $start] = explode('|', $group);
            $result = $badges->evaluate($period, Carbon::parse($start));
            foreach ($rows as $row) {
                $list = $result['badges'][$row->badge];
                $found = collect([...$list['eligible'], ...$list['others']])->firstWhere('user_id', $row->user_id);
                // No row: the employee is no longer active, so nothing can be said.
                $row->update(['recheck' => [
                    'status' => $found['status'] ?? 'not_verifiable',
                    'figures' => $found['figures'] ?? null,
                    'checked_at' => now()->toIso8601String(),
                ]]);
                $checked++;
                $failing += ($found['status'] ?? null) === 'eligible' ? 0 : 1;
            }
        }
        $this->info("{$checked} badge(s) rechecked, {$failing} do not meet the current rules. Nothing was removed.");

        return self::SUCCESS;
    }
}
