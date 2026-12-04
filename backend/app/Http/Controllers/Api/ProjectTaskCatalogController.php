<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Requests\StoreProjectTaskCatalogRequest;
use App\Http\Requests\UpdateProjectTaskCatalogRequest;
use App\Models\ProjectTaskCatalog;
use App\Models\Team;
use App\Services\ProjectManagement\ProjectAuditLogger;
use Illuminate\Http\Request;

class ProjectTaskCatalogController extends Controller
{
    public function __construct(
        private readonly ProjectAuditLogger $auditLogger,
    ) {}

    /**
     * List task catalog items.
     * Non-Super-Admins receive active items only.
     * Super Admins can filter by active state and search for administration.
     */
    public function index(Request $request)
    {
        $user = $request->user();
        $isSuperAdmin = $user->hasRole('Super Admin');

        $query = ProjectTaskCatalog::query()->with('teams:id,name');

        // Non-admin callers only see active items that are open to all teams or assigned to their team
        if (!$isSuperAdmin) {
            $teamIds = $this->userTeamIds($user);
            $query->where('is_active', true)->where(function ($q) use ($teamIds) {
                $q->whereDoesntHave('teams')->orWhereHas('teams', fn ($t) => $t->whereIn('teams.id', $teamIds));
            });
        } else {
            if ($request->has('is_active')) {
                $query->where('is_active', filter_var($request->input('is_active'), FILTER_VALIDATE_BOOLEAN));
            }
        }

        if ($request->filled('search')) {
            $search = $request->input('search');
            $query->where(function ($q) use ($search) {
                $q->where('name', 'like', "%{$search}%")
                  ->orWhere('category', 'like', "%{$search}%")
                  ->orWhere('description', 'like', "%{$search}%");
            });
        }

        if ($request->filled('category')) {
            $query->where('category', $request->input('category'));
        }

        // If 'all=true' is requested (e.g. for dropdowns) return unpaginated list
        if ($request->boolean('all') || !$isSuperAdmin) {
            $items = $query->orderBy('category')->orderBy('name')->get();
            return response()->json(['data' => $items]);
        }

        $items = $query->orderBy('category')->orderBy('name')->paginate(25);
        return response()->json($items);
    }

    /**
     * Create a new predefined catalog entry (Super Admin only).
     */
    public function store(StoreProjectTaskCatalogRequest $request)
    {
        $user = $request->user();

        $isAdmin = $user->hasRole('Super Admin');
        $ledTeamIds = Team::where('team_lead_id', $user->id)->pluck('id')->all();

        // Team Leads may add custom templates, visible only to their own team(s) and Super Admin
        if (!$isAdmin && !$ledTeamIds) {
            return response()->json(['message' => 'Unauthorized. Only Super Admin or a Team Lead may create task templates.'], 403);
        }

        $data = $request->validated();
        $teamIds = $isAdmin ? ($data['team_ids'] ?? []) : $ledTeamIds;
        unset($data['team_ids']);
        $catalog = ProjectTaskCatalog::create(array_merge($data, [
            'created_by' => $user->id,
            'is_active' => $isAdmin ? ($data['is_active'] ?? true) : true,
        ]));
        $catalog->teams()->sync($teamIds);
        $catalog->load('teams:id,name');

        $this->auditLogger->log($user, 'pm.task_catalog.created', $catalog, [], $catalog->toArray(), $request);

        return response()->json([
            'message' => 'Task catalog item created successfully.',
            'data' => $catalog,
        ], 201);
    }

    /**
     * View single catalog entry.
     */
    public function show(Request $request, ProjectTaskCatalog $catalog)
    {
        return response()->json(['data' => $catalog->load(['creator:id,first_name,last_name', 'updater:id,first_name,last_name', 'teams:id,name'])]);
    }

    /**
     * Update an existing catalog entry (Super Admin only).
     */
    public function update(UpdateProjectTaskCatalogRequest $request, ProjectTaskCatalog $catalog)
    {
        $user = $request->user();

        if (!$user->hasRole('Super Admin')) {
            return response()->json(['message' => 'Unauthorized. Only Super Admin may manage the task catalog.'], 403);
        }

        $data = $request->validated();
        if (array_key_exists('team_ids', $data)) {
            $catalog->teams()->sync($data['team_ids'] ?? []);
            unset($data['team_ids']);
        }
        $previous = $catalog->only(array_keys($data));

        $catalog->fill(array_merge($data, ['updated_by' => $user->id]));
        $catalog->save();

        $action = 'pm.task_catalog.updated';
        if (array_key_exists('is_active', $data) && $data['is_active'] !== ($previous['is_active'] ?? null)) {
            $action = $catalog->is_active ? 'pm.task_catalog.activated' : 'pm.task_catalog.deactivated';
        }

        $this->auditLogger->log($user, $action, $catalog, $previous, $catalog->only(array_keys($data)), $request);

        return response()->json([
            'message' => 'Task catalog item updated successfully.',
            'data' => $catalog->load('teams:id,name'),
        ]);
    }

    /**
     * Soft delete a catalog entry (Super Admin only).
     */
    public function destroy(Request $request, ProjectTaskCatalog $catalog)
    {
        $user = $request->user();

        if (!$user->hasRole('Super Admin')) {
            return response()->json(['message' => 'Unauthorized. Only Super Admin may manage the task catalog.'], 403);
        }

        $catalog->update(['updated_by' => $user->id]);
        $catalog->delete();

        $this->auditLogger->log($user, 'pm.task_catalog.deleted', $catalog, ['deleted_at' => null], ['deleted_at' => now()->toIso8601String()], $request);

        return response()->json(['message' => 'Task catalog item archived successfully.']);
    }

    /** Teams the user belongs to or leads. */
    private function userTeamIds($user): array
    {
        return Team::where('team_lead_id', $user->id)->pluck('id')->push($user->team_id)->filter()->unique()->values()->all();
    }
}
