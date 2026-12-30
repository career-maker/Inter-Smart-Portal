<?php

namespace App\Console\Commands;

use App\Services\BadgeService;
use Carbon\Carbon;
use Illuminate\Console\Command;

/** Sends everyone who qualified for a star award to the Super Admins for approval. Gives no award. */
class NominateBadges extends Command
{
    protected $signature = 'badges:nominate {period : week or month} {--date= : any date inside the period (default: the last finished one)}';

    protected $description = 'Nominate the employees who qualify for star awards, for approval by a Super Admin';

    public function handle(BadgeService $badges): int
    {
        $period = $this->argument('period');
        if (!in_array($period, ['week', 'month'], true)) {
            $this->error('The period is week or month.');

            return self::INVALID;
        }
        $today = Carbon::now('Asia/Kolkata');
        $day = $this->option('date')
            ? Carbon::parse($this->option('date'), 'Asia/Kolkata')
            : ($period === 'week' ? $today->copy()->subWeek() : $today->copy()->subMonthNoOverflow());
        try {
            $new = $badges->nominate($period, $day);
        } catch (\InvalidArgumentException|\RuntimeException $e) {
            $this->error($e->getMessage());

            return self::FAILURE;
        }
        $this->info(count($new) . ' new nomination(s).');

        return self::SUCCESS;
    }
}
