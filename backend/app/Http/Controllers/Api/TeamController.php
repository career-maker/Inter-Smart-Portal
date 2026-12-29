<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Team;
use App\Models\User;
use App\Http\Requests\StoreTeamRequest;
use App\Http\Requests\UpdateTeamRequest;
use App\Http\Resources\TeamResource;
use Illuminate\Http\Request;

class TeamController extends Controller
{
    public function index(Request $request)
    {
        $query = Team::with(['teamLead', 'members', 'secondaryLeads'])->withCount('members');

        if ($request->filled('search')) {
            $search = $request->search;
            $query->where(function ($q) use ($search) {
                $q->where('name', 'like', "%{$search}%")
                  ->orWhere('code', 'like', "%{$search}%")
                  ->orWhere('description', 'like', "%{$search}%");
            });
        }

        $query->orderBy('name', 'asc');

        if ($request->boolean('all', true) || $request->has('all')) {
            return TeamResource::collection($query->get());
        }

        return TeamResource::collection($query->paginate(50));
    }

    public function store(StoreTeamRequest $request)
    {
        $data = $request->safe()->except('secondary_lead_ids');

        // Auto-generate a unique team code from the name
        $base = strtoupper(preg_replace('/[^A-Za-z]/', '', $data['name']));
        $base = substr($base, 0, 4);
        $code = $base . '-' . str_pad(rand(1, 9999), 4, '0', STR_PAD_LEFT);
        while (Team::where('code', $code)->exists()) {
            $code = $base . '-' . str_pad(rand(1, 9999), 4, '0', STR_PAD_LEFT);
        }
        $data['code'] = $code;

        $team = Team::create($data);
        $this->saveSecondaryLeads($request, $team);

        // Set the Team Lead's team_id to this team and assign role
        if (!empty($team->team_lead_id)) {
            $tl = User::find($team->team_lead_id);
            if ($tl) {
                $tl->update(['team_id' => $team->id]);
                if (!$tl->hasRole('Super Admin') && !$tl->hasRole('HR')) {
                    $tl->syncRoles(['Team Lead']);
                } else {
                    $tl->assignRole('Team Lead');
                }
            }
        }

        return new TeamResource($team->load(['teamLead', 'members', 'secondaryLeads'])->loadCount('members'));
    }

    public function show(Team $team)
    {
        return new TeamResource($team->load(['teamLead', 'members', 'secondaryLeads'])->loadCount('members'));
    }

    public function update(UpdateTeamRequest $request, Team $team)
    {
        $oldTeamLeadId = $team->team_lead_id ? (int)$team->team_lead_id : null;
        $data = $request->safe()->except('secondary_lead_ids');
        $newTeamLeadId = isset($data['team_lead_id']) && $data['team_lead_id'] !== 'none' && $data['team_lead_id'] !== '' && !is_null($data['team_lead_id'])
            ? (int)$data['team_lead_id']
            : null;
        
        $data['team_lead_id'] = $newTeamLeadId;
        $team->update($data);
        $this->saveSecondaryLeads($request, $team);

        // If Team Lead changed, update team_id and roles accordingly
        if ($newTeamLeadId !== $oldTeamLeadId) {
            // Remove old team lead's role if they aren't leading any other teams
            if ($oldTeamLeadId) {
                $oldTl = User::find($oldTeamLeadId);
                if ($oldTl) {
                    if (Team::where('team_lead_id', $oldTeamLeadId)->count() === 0) {
                        if (!$oldTl->hasRole('Super Admin') && !$oldTl->hasRole('HR')) {
                            $oldTl->syncRoles(['Employee']);
                        } else {
                            $oldTl->removeRole('Team Lead');
                        }
                    }
                }
            }

            // Set new team lead's team_id and assign role
            if ($newTeamLeadId) {
                $newTl = User::find($newTeamLeadId);
                if ($newTl) {
                    $newTl->update(['team_id' => $team->id]);
                    if (!$newTl->hasRole('Super Admin') && !$newTl->hasRole('HR')) {
                        $newTl->syncRoles(['Team Lead']);
                    } else {
                        $newTl->assignRole('Team Lead');
                    }
                }
            }
        } elseif ($newTeamLeadId) {
            // Ensure existing team lead has the proper role and team assignment
            $tl = User::find($newTeamLeadId);
            if ($tl) {
                if ($tl->team_id !== $team->id) {
                    $tl->update(['team_id' => $team->id]);
                }
                if (!$tl->hasRole('Team Lead')) {
                    if (!$tl->hasRole('Super Admin') && !$tl->hasRole('HR')) {
                        $tl->syncRoles(['Team Lead']);
                    } else {
                        $tl->assignRole('Team Lead');
                    }
                }
            }
        }

        return new TeamResource($team->load(['teamLead', 'members', 'secondaryLeads'])->loadCount('members'));
    }

    public function destroy(Team $team)
    {
        $oldTeamLeadId = $team->team_lead_id ? (int)$team->team_lead_id : null;

        // Nullify the team_id for all current members
        User::where('team_id', $team->id)->update(['team_id' => null]);
        
        $team->delete();

        // If the team lead isn't leading any other teams now, revert role
        if ($oldTeamLeadId) {
            $oldTl = User::find($oldTeamLeadId);
            if ($oldTl && Team::where('team_lead_id', $oldTeamLeadId)->count() === 0) {
                if (!$oldTl->hasRole('Super Admin') && !$oldTl->hasRole('HR')) {
                    $oldTl->syncRoles(['Employee']);
                } else {
                    $oldTl->removeRole('Team Lead');
                }
            }
        }
        
        return response()->json(['message' => 'Team deleted successfully.']);
    }

    /** Left out of the request: unchanged. The primary lead is never listed as secondary too. */
    private function saveSecondaryLeads(Request $request, Team $team): void
    {
        if ($request->has('secondary_lead_ids')) {
            $team->secondaryLeads()->sync(array_diff(array_map('intval', $request->input('secondary_lead_ids') ?? []), [(int) $team->team_lead_id]));
        } elseif ($team->team_lead_id) {
            $team->secondaryLeads()->detach($team->team_lead_id);
        }
    }

    public function syncMembers(Request $request, Team $team)
    {
        $request->validate([
            'member_ids' => 'present|array',
            'member_ids.*' => 'exists:users,id'
        ]);

        // First remove all existing members (but preserve team lead's team_id)
        User::where('team_id', $team->id)
            ->where('id', '!=', $team->team_lead_id)
            ->update(['team_id' => null]);

        // Then assign the new ones
        if (!empty($request->member_ids)) {
            User::whereIn('id', $request->member_ids)->update(['team_id' => $team->id]);
        }

        // Ensure team lead's team_id is set
        if ($team->team_lead_id) {
            User::find($team->team_lead_id)->update(['team_id' => $team->id]);
        }

        return response()->json(['message' => 'Team members synced successfully.']);
    }
}
