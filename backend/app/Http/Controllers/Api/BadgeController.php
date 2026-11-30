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
}
