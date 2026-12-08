<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Frozen, publicly viewable copy of a generated daily-report image.
 * store(): signed-in user; the server builds the report itself (never trusts client data), saves it, returns the id.
 * show(): no login; anyone who scans the QR code reads the snapshot and its integrity check.
 */
class DailyReportShareController extends Controller
{
    private const TASK_FIELDS = ['id', 'title', 'project_name', 'sub_phase_name', 'priority', 'status', 'start_date', 'due_date',
        'actual_completion_date', 'current_updates', 'deviation', 'is_overdue', 'is_completed_overdue', 'delay_days'];

    public function store(Request $request)
    {
        $report = app(ProjectTaskController::class)->dailyReport($request);
        if ($report->getStatusCode() !== 200) {
            return $report;
        }
        $data = $report->getData(true);
        $withTime = $request->boolean('include_time_tracking');

        $pick = fn (array $t) => array_intersect_key($t, array_flip(self::TASK_FIELDS));
        $members = collect($data['member_reports'] ?? [])->map(fn ($m) => [
            'user_id' => $m['user_id'] ?? null,
            'name' => $m['name'] ?? '',
            'designation' => $m['designation'] ?? '',
            'total_tasks' => $m['total_tasks'] ?? 0,
            'completed_count' => $m['completed_count'] ?? 0,
            'in_progress_count' => $m['in_progress_count'] ?? 0,
            'pending_count' => $m['pending_count'] ?? 0,
            'overdue_count' => $m['overdue_count'] ?? 0,
            'tasks' => collect($m['tasks'] ?? [])->map($pick)->values()->all(),
        ])->values()->all();

        $snapshot = [
            'report_type' => $data['report_type'] ?? 'full_team_daily',
            'date' => $data['date'],
            'team_name' => $data['team']['name'] ?? null,
            'summary' => $data['summary'] ?? [],
            'member_reports' => $members,
            'time_tracking' => $withTime ? ($data['time_tracking'] ?? null) : null,
        ];
        $json = json_encode($snapshot, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        $user = $request->user();
        $title = trim((string) $request->input('title')) ?: 'Daily Work Report';

        $publicId = null;
        for ($i = 0; $i < 5 && !$publicId; $i++) {
            $try = strtolower(Str::random(14));
            if (!DB::table('daily_report_shares')->where('public_id', $try)->exists()) {
                $publicId = $try;
            }
        }
        abort_unless($publicId, 500, 'Could not allocate report id');

        DB::table('daily_report_shares')->insert([
            'public_id' => $publicId,
            'generated_by' => $user->id,
            'generated_by_name' => trim("{$user->first_name} {$user->last_name}"),
            'report_type' => $snapshot['report_type'],
            'report_date' => $snapshot['date'],
            'title' => mb_substr($title, 0, 250),
            'snapshot' => $json,
            'checksum' => hash('sha256', $json),
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return response()->json(['public_id' => $publicId, 'data' => $data]);
    }

    public function show(string $publicId)
    {
        $row = DB::table('daily_report_shares')->where('public_id', strtolower($publicId))->first();
        abort_unless($row, 404, 'Report not found');

        return response()->json([
            'public_id' => $row->public_id,
            'title' => $row->title,
            'report_type' => $row->report_type,
            'report_date' => $row->report_date,
            'generated_by' => $row->generated_by_name,
            'generated_at' => \Carbon\Carbon::parse($row->created_at)->toIso8601String(),
            'verified' => hash_equals($row->checksum, hash('sha256', $row->snapshot)),
            'reference' => strtoupper(substr($row->checksum, 0, 16)),
            'snapshot' => json_decode($row->snapshot, true),
        ]);
    }
}
