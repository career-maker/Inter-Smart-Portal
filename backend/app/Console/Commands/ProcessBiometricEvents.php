<?php

namespace App\Console\Commands;

use Illuminate\Console\Command;
use App\Services\BiometricProcessorService;

class ProcessBiometricEvents extends Command
{
    /**
     * The name and signature of the console command.
     *
     * @var string
     */
    protected $signature = 'biometric:process {--event-ids= : Comma-separated list of event IDs to process}';

    /**
     * The console command description.
     *
     * @var string
     */
    protected $description = 'Process pending biometric events into attendance records';

    /**
     * Execute the console command.
     */
    public function handle(BiometricProcessorService $processor): int
    {
        $eventIds = $this->option('event-ids');
        if (!empty($eventIds)) {
            $ids = array_map('trim', explode(',', $eventIds));
            $ids = array_filter($ids, 'is_numeric');

            if (empty($ids)) {
                $this->error('No valid event IDs provided.');
                return self::FAILURE;
            }

            // Explicit mode: process exactly the listed events (this branch used to build the list and then return nothing, which is a TypeError)
            $results = $processor->processEvents(array_values($ids));
            $this->info(sprintf('Processed: %d, Errors: %d', $results['processed'], $results['errors']));

            return self::SUCCESS;
        } else {
            // Punches that came in before the person was added (CSV import, a code typed later): link them as soon as the code exists.
            \App\Models\BiometricEvent::whereNull('user_id')
                ->where('processing_status', 'error')
                ->whereIn('employee_code', \App\Models\User::whereNotNull('employee_code')->select('employee_code'))
                ->distinct()
                ->pluck('employee_code')
                ->each(function ($code) use ($processor) {
                    $results = $processor->recoverOrphanedEventsForEmployeeCode((string) $code);
                    $this->info("Linked earlier punches of code {$code}: {$results['processed']} processed, {$results['errors']} errors");
                });

            // Automatic bounded processing mode - drain pending queue in safe chunks
            $totalProcessed = 0;
            $totalErrors    = 0;
            $batches        = 0;
            $maxBatches     = app()->environment('testing') ? 1 : 15;

            while ($batches < $maxBatches) {
                $ids = \App\Models\BiometricEvent::where('processing_status', 'pending')
                    ->orderBy('id', 'asc')
                    ->limit(100)
                    ->pluck('id')
                    ->toArray();

                if (empty($ids)) {
                    if ($batches === 0) {
                        $this->info('No pending events to process.');
                    }
                    break;
                }

                $this->info(sprintf('Processing %d biometric events...', count($ids)));
                $results = $processor->processEvents($ids);
                $totalProcessed += $results['processed'];
                $totalErrors    += $results['errors'];
                $batches++;

                if (count($ids) < 100) {
                    break;
                }
            }

            if ($batches > 1) {
                $this->info(sprintf('Finished clearing queue. Total Processed: %d, Errors: %d across %d batches', $totalProcessed, $totalErrors, $batches));
            } elseif ($batches === 1) {
                $this->info(sprintf('Processed: %d, Errors: %d', $totalProcessed, $totalErrors));
            }

            return self::SUCCESS;
        }
    }
}
