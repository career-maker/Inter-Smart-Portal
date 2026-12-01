<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\EmployeeBadge;
use Illuminate\Http\Request;

class BadgeController extends Controller
{
    /** Badges one employee has earned (newest first) and the badge catalogue. Public to signed-in staff, like recognitions. */
    public function index(Request $request)
    {
        $userId = (int) $request->query('user_id', $request->user()->id);
        $badges = EmployeeBadge::where('user_id', $userId)
            ->orderByDesc('period_start')
            ->get(['id', 'badge', 'period_start', 'period_end', 'metrics', 'created_at']);

        return response()->json([
            'data' => $badges,
            'counts' => $badges->countBy('badge'),
            'catalogue' => EmployeeBadge::BADGES,
        ]);
    }

    /** Every badge given, newest first, for admins. Optional filters: badge key, period_start from/to (Y-m-d). */
    public function all(Request $request)
    {
        $data = $request->validate([
            'badge' => 'nullable|in:' . implode(',', array_keys(EmployeeBadge::BADGES)),
            'from' => 'nullable|date',
            'to' => 'nullable|date',
        ]);
        $badges = EmployeeBadge::with('user:id,first_name,last_name,employee_code,designation')
            ->when($data['badge'] ?? null, fn ($q, $b) => $q->where('badge', $b))
            ->when($data['from'] ?? null, fn ($q, $d) => $q->where('period_start', '>=', $d))
            ->when($data['to'] ?? null, fn ($q, $d) => $q->where('period_start', '<=', $d))
            ->orderByDesc('period_start')->orderBy('badge')
            ->limit(1000) // ponytail: no paging; a few winners a week stays far below this for years
            ->get(['id', 'user_id', 'badge', 'period_start', 'period_end', 'metrics', 'created_at']);

        return response()->json(['data' => $badges, 'catalogue' => EmployeeBadge::BADGES]);
    }
}
