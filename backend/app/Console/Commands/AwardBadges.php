<?php

namespace App\Console\Commands;

use App\Services\BadgeService;
use Carbon\Carbon;
use Illuminate\Console\Command;

class AwardBadges extends Command
{
    protected $signature = 'badges:award {period : week or month} {--date= : any date inside the period (default: the last finished one)} {--quiet-history : record past badges only, with no ticker, Community post or email}';

    protected $description = 'Judge and award the automatic weekly or monthly badges';

    public function handle(BadgeService $badges): int
    {
        $period = $this->argument('period');
        if (!in_array($period, ['week', 'month'], true)) {
            $this->error('Period must be week or month.');

            return self::INVALID;
        }
        $today = Carbon::now('Asia/Kolkata');
        $day = $this->option('date')
            ? Carbon::parse($this->option('date'), 'Asia/Kolkata')
            : ($period === 'week' ? $today->copy()->subWeek() : $today->copy()->subMonthNoOverflow());

        try {
            $given = $badges->award($period, $day, (bool) $this->option('quiet-history'));
        } catch (\Throwable $e) {
            $this->error($e->getMessage());

            return self::FAILURE;
        }
        $this->info(count($given) . ' badge(s) awarded.');

        return self::SUCCESS;
    }
}
