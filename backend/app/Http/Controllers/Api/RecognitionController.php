<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Recognition;
use App\Models\User;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Carbon\Carbon;

class RecognitionController extends Controller
{
    public function index()
    {
        $recognitions = Recognition::with(['user:id,first_name,last_name,employee_code', 'creator:id,first_name,last_name'])
            ->orderBy('created_at', 'desc')
            ->get();
            
        return response()->json(['data' => $recognitions]);
    }
    public function store(Request $request)
    {
        $validated = $request->validate([
            'user_id' => 'required|exists:users,id',
            'title' => 'required|string|max:255',
            'is_custom' => 'boolean',
            'start_date' => 'required|date',
            'end_date' => 'required|date|after_or_equal:start_date',
            'description' => 'required|string',
            'icon' => 'nullable|string',
        ]);
        $this->refuseStarTitle($validated['title']);

        $recognition = Recognition::create([
            'user_id' => $validated['user_id'],
            'title' => $validated['title'],
            'is_custom' => $validated['is_custom'] ?? false,
            'start_date' => $validated['start_date'],
            'end_date' => $validated['end_date'],
            'description' => $validated['description'],
            'icon' => $validated['icon'] ?? null,
            'is_active' => true,
            'created_by' => Auth::id(),
        ]);

        $recognition->load(['user:id,first_name,last_name,employee_code,email,designation,team_id', 'user.team:id,name', 'creator:id,first_name,last_name']);

        try {
            $employee = $recognition->user ?? User::with('team')->find($recognition->user_id);
            if ($employee) {
                $creator = Auth::user() ?? $recognition->creator;
                $creatorName = $creator ? ($creator->first_name . ' ' . $creator->last_name) : 'Management';
                $message = "Congratulations! You have been awarded the \"{$recognition->title}\" achievement by {$creatorName}.";
                $employee->notify(new \App\Notifications\RecognitionNotification($recognition, $message));
            }
        } catch (\Throwable $e) {
            \Log::warning('Recognition in-app notification failed: ' . $e->getMessage());
        }

        // Send email notification (isolated, failures don't affect recognition creation)
        try {
            $employee = $recognition->user ?? User::with('team')->find($recognition->user_id);
            if ($employee) {
                \App\Services\Email\EmailService::sendRecognitionEmail($employee, $recognition);
            }
        } catch (\Throwable $e) {
            \Log::warning('Recognition email notification failed: ' . $e->getMessage());
        }

        return response()->json(['message' => 'Recognition added successfully.', 'data' => $recognition]);
    }

    public function update(Request $request, $id)
    {
        $recognition = Recognition::findOrFail($id);

        $validated = $request->validate([
            'user_id' => 'required|exists:users,id',
            'title' => 'required|string|max:255',
            'is_custom' => 'boolean',
            'start_date' => 'required|date',
            'end_date' => 'required|date|after_or_equal:start_date',
            'description' => 'required|string',
            'icon' => 'nullable|string',
        ]);

        if (strcasecmp($validated['title'], $recognition->title) !== 0) {
            $this->refuseStarTitle($validated['title']);
        }
        $recognition->update($validated);

        return response()->json(['message' => 'Recognition updated successfully.', 'data' => $recognition]);
    }

    /** Star awards have eligibility rules, so they are only given from the Star Awards page. */
    private function refuseStarTitle(string $title): void
    {
        foreach (\App\Models\EmployeeBadge::BADGES as $badge) {
            if (strcasecmp(trim($title), $badge['name']) === 0) {
                abort(response()->json(['message' => "{$badge['name']} is assigned from the Star Awards page, where eligibility is checked."], 422));
            }
        }
    }

    public function toggleActive($id)
    {
        $recognition = Recognition::findOrFail($id);
        $recognition->is_active = !$recognition->is_active;
        $recognition->save();

        return response()->json(['message' => 'Recognition status toggled.', 'data' => $recognition]);
    }

    public function destroy($id)
    {
        $recognition = Recognition::findOrFail($id);
        $recognition->delete();

        return response()->json(['message' => 'Recognition deleted.']);
    }

    public function activeRecognitions()
    {
        $today = Carbon::today('Asia/Kolkata')->toDateString();

        $recognitions = Recognition::with(['user:id,first_name,last_name,employee_code'])
            ->where('is_active', true)
            ->whereDate('start_date', '<=', $today)
            ->whereDate('end_date', '>=', $today)
            ->get();

        return response()->json(['data' => $recognitions]);
    }

    public function myRecognitions(\Illuminate\Http\Request $request)
    {
        $userId = $request->query('user_id', Auth::id());
        $recognitions = Recognition::where('user_id', $userId)
            ->with(['creator:id,first_name,last_name'])
            ->orderBy('start_date', 'desc')
            ->get();
            
        return response()->json(['data' => $recognitions]);
    }

    /**
     * Recognition Leaderboard — all authenticated users can view.
     * period=overall (default) or period=week
     */
    public function leaderboard(Request $request)
    {
        $period = $request->query('period', 'overall');
        $today  = Carbon::today('Asia/Kolkata')->toDateString();

        $query = Recognition::query()->where('is_active', true);

        if ($period === 'week') {
            $weekStart = Carbon::now()->startOfWeek(Carbon::MONDAY)->toDateString();
            $weekEnd   = Carbon::now()->endOfWeek(Carbon::SUNDAY)->toDateString();
            // Recognitions that overlap with the current week
            $query->where('start_date', '<=', $weekEnd)
                  ->where('end_date', '>=', $weekStart);
        }

        $recognitions = $query
            ->with(['creator:id,first_name,last_name'])
            ->orderBy('created_at', 'desc')
            ->get();

        $recsByUser = $recognitions->groupBy('user_id');

        $users = User::where('status', 'Active')
            ->with(['team:id,name'])
            ->get();

        $leaderboard = $users->map(function ($user) use ($recsByUser, $today) {
            $userRecs = $recsByUser->get($user->id, collect());
            if ($userRecs->isEmpty()) {
                return null;
            }

            $latestRec = $userRecs->sortByDesc('created_at')->first();

            $activeRec = $userRecs->first(function ($r) use ($today) {
                $start = $r->start_date instanceof Carbon ? $r->start_date->toDateString() : (string)$r->start_date;
                $end   = $r->end_date instanceof Carbon ? $r->end_date->toDateString() : (string)$r->end_date;
                return $start <= $today && $end >= $today;
            });

            $latestDate = null;
            if ($latestRec && $latestRec->start_date) {
                $latestDate = $latestRec->start_date instanceof Carbon 
                    ? $latestRec->start_date->format('d M Y') 
                    : Carbon::parse($latestRec->start_date)->format('d M Y');
            }

            return [
                'user_id'                  => $user->id,
                'name'                     => $user->first_name . ' ' . $user->last_name,
                'first_name'               => $user->first_name,
                'last_name'                => $user->last_name,
                'designation'              => $user->designation ?? 'Employee',
                'department'               => $user->team?->name ?? 'Unassigned',
                'profile_photo_path'       => $user->profilePhotoUrl(),
                'total_achievements'       => $userRecs->count(),
                'latest_achievement_title' => $latestRec?->title,
                'latest_achievement_icon'  => $latestRec?->icon ?? '🏆',
                'latest_achievement_date'  => $latestDate,
                'active_achievement'       => $activeRec ? [
                    'title' => $activeRec->title,
                    'icon'  => $activeRec->icon ?? '🏆',
                ] : null,
                'joining_date'             => $user->joining_date,
            ];
        })->filter()->values();

        // Sort: most achievements first, then by joining date / name
        $leaderboard = $leaderboard->sortBy([
            ['total_achievements', 'desc'],
            ['joining_date', 'asc'],
            ['name', 'asc'],
        ])->values();

        // Assign ranks
        $leaderboard = $leaderboard->map(function ($item, $index) {
            return array_merge($item, ['rank' => $index + 1]);
        })->values();

        // Summary stats (always overall regardless of period filter)
        $totalIssued   = Recognition::count();
        $activeHolders = Recognition::where('is_active', true)
            ->whereDate('start_date', '<=', $today)
            ->whereDate('end_date', '>=', $today)
            ->distinct('user_id')
            ->count('user_id');

        $topEntry = $leaderboard->first(fn($item) => ($item['total_achievements'] ?? 0) > 0);

        $mostAwardedRow = Recognition::selectRaw('title, icon, COUNT(*) as award_count')
            ->groupBy('title', 'icon')
            ->orderByDesc('award_count')
            ->first();

        return response()->json([
            'data'  => $leaderboard,
            'stats' => [
                'total_issued'              => $totalIssued,
                'active_holders'            => $activeHolders,
                'top_performer'             => $topEntry ? $topEntry['name'] : null,
                'top_performer_designation' => $topEntry ? $topEntry['designation'] : null,
                'top_performer_department'  => $topEntry ? $topEntry['department'] : null,
                'top_performer_photo'       => $topEntry ? $topEntry['profile_photo_path'] : null,
                'top_performer_user_id'     => $topEntry ? $topEntry['user_id'] : null,
                'most_awarded'              => $mostAwardedRow ? ($mostAwardedRow->icon . ' ' . $mostAwardedRow->title) : null,
            ],
        ]);
    }

    /**
     * Get all recognitions for a specific employee.
     */
    public function employeeRecognitions($userId)
    {
        $employee = User::with('team:id,name')->findOrFail($userId);

        $recognitions = Recognition::where('user_id', $userId)
            ->with(['creator:id,first_name,last_name'])
            ->orderBy('start_date', 'desc')
            ->get();

        return response()->json([
            'data'     => $recognitions,
            'employee' => [
                'id'                 => $employee->id,
                'name'               => $employee->first_name . ' ' . $employee->last_name,
                'first_name'         => $employee->first_name,
                'last_name'          => $employee->last_name,
                'designation'        => $employee->designation ?? 'Employee',
                'department'         => $employee->team?->name ?? 'Unassigned',
                'profile_photo_path' => $employee->profilePhotoUrl(),
            ],
        ]);
    }

    /**
     * Get the current lifetime top awardee (employee with highest awards count).
     */
    public function topAwardee()
    {
        $top = Recognition::where('is_active', true)
            ->selectRaw('user_id, count(*) as award_count')
            ->groupBy('user_id')
            ->orderByDesc('award_count')
            ->first();

        if (!$top || $top->award_count <= 0) {
            return response()->json([
                'top_awardee_id' => null,
                'total_awards'   => 0,
                'employee'       => null,
            ]);
        }

        $user = User::with('team:id,name')->find($top->user_id);

        if (!$user) {
            return response()->json([
                'top_awardee_id' => null,
                'total_awards'   => 0,
                'employee'       => null,
            ]);
        }

        return response()->json([
            'top_awardee_id' => (int)$user->id,
            'total_awards'   => (int)$top->award_count,
            'employee'       => [
                'id'                 => $user->id,
                'employee_code'      => $user->employee_code,
                'name'               => $user->first_name . ' ' . $user->last_name,
                'first_name'         => $user->first_name,
                'last_name'          => $user->last_name,
                'designation'        => $user->designation ?? 'Employee',
                'department'         => $user->team?->name ?? 'Unassigned',
                'profile_photo_path' => $user->profilePhotoUrl(),
            ],
        ]);
    }
}
