<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\BadgeNomination;
use App\Models\EmployeeBadge;
use App\Models\User;
use App\Services\BadgeService;
use Carbon\Carbon;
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
        $badges = EmployeeBadge::with(['user:id,first_name,last_name,employee_code,designation', 'assigner:id,first_name,last_name'])
            ->when($data['badge'] ?? null, fn ($q, $b) => $q->where('badge', $b))
            ->when($data['from'] ?? null, fn ($q, $d) => $q->where('period_start', '>=', $d))
            ->when($data['to'] ?? null, fn ($q, $d) => $q->where('period_start', '<=', $d))
            ->orderByDesc('period_start')->orderBy('badge')
            ->limit(1000) // ponytail: no paging; a few winners a week stays far below this for years
            ->get(['id', 'user_id', 'badge', 'period_start', 'period_end', 'metrics', 'created_at', 'assigned_by', 'assigned_at', 'assignment_type', 'eligibility_status', 'note', 'recheck']);

        return response()->json(['data' => $badges, 'catalogue' => EmployeeBadge::BADGES]);
    }

    /** Who qualifies for each award in the week or month containing `date`, with every figure. */
    public function eligibility(Request $request, BadgeService $service)
    {
        $data = $request->validate(['period' => 'required|in:week,month', 'date' => 'required|date_format:Y-m-d']);
        @set_time_limit(300);

        try {
            $result = $service->evaluate($data['period'], Carbon::parse($data['date']));
        } catch (\RuntimeException $e) {
            return response()->json(['message' => $e->getMessage()], 503);
        }

        return response()->json($result + ['catalogue' => EmployeeBadge::BADGES]);
    }

    /** Super Admin confirms an award, or overrides with a reason. */
    public function assign(Request $request, BadgeService $service)
    {
        $data = $request->validate([
            'user_id' => 'required|integer|exists:users,id',
            'badge' => 'required|in:' . implode(',', array_keys(EmployeeBadge::BADGES)),
            'date' => 'required|date_format:Y-m-d',
            'override' => 'boolean',
            'note' => 'nullable|string|max:500',
        ]);

        return $this->give(fn () => $service->assign(User::findOrFail($data['user_id']), $data['badge'], Carbon::parse($data['date']), $request->user(), (bool) ($data['override'] ?? false), $data['note'] ?? null));
    }

    /** Nominations waiting for a decision, and the people a Super Admin can choose instead. */
    public function nominations()
    {
        return response()->json([
            'data' => BadgeNomination::with('user:id,first_name,last_name,employee_code')->where('status', 'Pending')
                ->orderByDesc('period_start')->orderBy('badge')->orderBy('id')->get(),
            'people' => User::where('status', 'Active')->orderBy('first_name')->get(['id', 'first_name', 'last_name']),
            'catalogue' => EmployeeBadge::BADGES,
        ]);
    }

    /** Super Admin approves a nomination, for the nominee or for another person. */
    public function approve(Request $request, BadgeNomination $nomination, BadgeService $service)
    {
        $data = $request->validate(['user_id' => 'nullable|integer|exists:users,id', 'note' => 'nullable|string|max:500']);
        $target = isset($data['user_id']) ? User::findOrFail($data['user_id']) : null;

        return $this->give(fn () => $service->approve($nomination, $request->user(), $target, $data['note'] ?? null));
    }

    public function reject(Request $request, BadgeNomination $nomination, BadgeService $service)
    {
        if (!$service->settle($nomination, $request->user(), ['status' => 'Rejected'])) {
            return response()->json(['message' => 'This nomination has already been decided.'], 422);
        }

        return response()->json(['message' => 'Nomination rejected. No award was given.']);
    }

    /** Run something that gives an award and turn its refusals into answers. */
    private function give(callable $award)
    {
        try {
            $badge = $award();
        } catch (\InvalidArgumentException $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        } catch (\Illuminate\Database\UniqueConstraintViolationException $e) {
            return response()->json(['message' => 'This award has already been given for this period.'], 422);
        } catch (\RuntimeException $e) {
            return response()->json(['message' => $e->getMessage()], 503);
        }

        return response()->json(['message' => 'Award assigned.', 'data' => $badge], 201);
    }
}
