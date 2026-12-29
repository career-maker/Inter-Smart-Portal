<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\ProjectManagement\HubstaffService;
use Illuminate\Http\Request;

class HubstaffProjectController extends Controller
{
    public function __construct(
        protected HubstaffService $hubstaffService
    ) {}

    /**
     * List available Hubstaff projects for project linking during creation.
     */
    public function index(Request $request)
    {
        $user = $request->user();

        $isAuthorized = $user->hasRole('Super Admin')
            || $user->hasRole('Admin')
            || $user->hasRole('Team Lead')
            || $user->can('manage projects')
            || $user->can('create projects')
            || in_array(strtolower($user->role ?? ''), ['super admin', 'admin', 'team lead'], true)
            || \App\Models\CustomTeamPermission::userHasPermission($user, 'project_import_hubstaff');

        if (!$isAuthorized) {
            return response()->json(['message' => 'Unauthorized to view Hubstaff projects.'], 403);
        }

        $result = $this->hubstaffService->getProjects();

        return response()->json($result);
    }

    /**
     * Import all Hubstaff projects at once.
     * Prevents duplication of already imported projects.
     */
    public function importAll(Request $request)
    {
        $user = $request->user();

        $isAuthorized = $user->hasRole('Super Admin')
            || $user->hasRole('Admin')
            || $user->can('manage projects')
            || in_array(strtolower($user->role ?? ''), ['super admin', 'admin'], true)
            || \App\Models\CustomTeamPermission::userHasPermission($user, 'project_import_hubstaff');

        if (!$isAuthorized) {
            return response()->json(['message' => 'Only administrators can import projects from Hubstaff.'], 403);
        }

        $result = $this->hubstaffService->importAllProjects($user);

        return response()->json($result);
    }

    /**
     * Get Hubstaff members and their current HR Portal links.
     */
    public function getUsers(Request $request)
    {
        $user = $request->user();

        $isAuthorized = $user->hasRole('Super Admin')
            || $user->hasRole('Admin')
            || in_array(strtolower($user->role ?? ''), ['super admin', 'admin'], true);

        if (!$isAuthorized) {
            return response()->json(['message' => 'Unauthorized to view Hubstaff users.'], 403);
        }

        $result = $this->hubstaffService->getMembersWithUsers();

        return response()->json($result);
    }

    /**
     * Link or unlink a single Hubstaff user to an HR Portal employee.
     */
    public function linkUser(Request $request)
    {
        $user = $request->user();

        $isAuthorized = $user->hasRole('Super Admin')
            || $user->hasRole('Admin')
            || in_array(strtolower($user->role ?? ''), ['super admin', 'admin'], true);

        if (!$isAuthorized) {
            return response()->json(['message' => 'Unauthorized to link Hubstaff users.'], 403);
        }

        $request->validate([
            'hubstaff_user_id' => 'required|string',
            'user_id' => 'nullable|integer|exists:users,id',
        ]);

        $result = $this->hubstaffService->linkUser(
            $request->input('hubstaff_user_id'),
            $request->input('user_id'),
            $user
        );

        return response()->json($result);
    }

    /**
     * Batch sync Hubstaff user mappings.
     */
    public function syncUsers(Request $request)
    {
        $user = $request->user();

        $isAuthorized = $user->hasRole('Super Admin')
            || $user->hasRole('Admin')
            || in_array(strtolower($user->role ?? ''), ['super admin', 'admin'], true);

        if (!$isAuthorized) {
            return response()->json(['message' => 'Unauthorized to sync Hubstaff users.'], 403);
        }

        $request->validate([
            'mappings' => 'required|array',
            'mappings.*.hubstaff_user_id' => 'required|string',
            'mappings.*.user_id' => 'nullable|integer',
        ]);

        $result = $this->hubstaffService->syncUsers(
            $request->input('mappings'),
            $user
        );

        return response()->json($result);
    }

    /**
     * Get Hubstaff Analytics (Team & Date based work time & activity metrics).
     */
    public function analytics(Request $request)
    {
        $user = $request->user();
        $isSuperAdmin = $user->hasRole('Super Admin') || in_array(strtolower($user->role ?? ''), ['super admin'], true);
        $isAdmin = $user->hasRole('Admin') || in_array(strtolower($user->role ?? ''), ['admin'], true);
        $isTeamLead = $user->hasRole('Team Lead')
            || in_array(strtolower($user->role ?? ''), ['team lead'], true)
            || \App\Models\Team::where('team_lead_id', $user->id)->exists();
        $ledTeamIds = $user->watchedTeamIds();

        // Everyone who leads no team (primary or secondary) sees only their own Hubstaff time.
        $ownOnly = !$isSuperAdmin && !$isAdmin && !$isTeamLead && !$ledTeamIds;

        // Date selection
        $dateMode = $request->input('date_mode', 'single');
        $singleDate = $request->input('date', now()->toDateString());
        $startDate = $dateMode === 'range' ? $request->input('start_date', now()->subDays(6)->toDateString()) : $singleDate;
        $endDate = $dateMode === 'range' ? $request->input('end_date', now()->toDateString()) : $singleDate;
        $forceRefresh = $request->boolean('refresh', false);

        // Resolve Team Scope & Security
        $allowedTeams = [];
        $selectedTeamId = null;

        if ($isSuperAdmin || $isAdmin) {
            $allowedTeams = \App\Models\Team::select('id', 'name', 'code')->get();
            if ($request->filled('team_id') && $request->input('team_id') !== 'all') {
                $selectedTeamId = (int) $request->input('team_id');
            }
        } elseif (!$ownOnly) {
            // Team Lead (a secondary lead keeps to the teams they were given)
            if ($isTeamLead && $user->team_id && !in_array($user->team_id, $ledTeamIds)) {
                $ledTeamIds[] = $user->team_id;
            }
            $ledTeamIds = array_values(array_unique(array_filter($ledTeamIds)));
            $allowedTeams = \App\Models\Team::whereIn('id', $ledTeamIds)->select('id', 'name', 'code')->get();

            if ($request->filled('team_id') && $request->input('team_id') !== 'all') {
                $reqTeamId = (int) $request->input('team_id');
                if (!in_array($reqTeamId, $ledTeamIds, true)) {
                    return response()->json(['message' => 'Unauthorized: Cannot access data for unauthorized team.'], 403);
                }
                $selectedTeamId = $reqTeamId;
            } else {
                // If Team Lead has only 1 team, set selectedTeamId to that team
                if (count($ledTeamIds) === 1 && $ledTeamIds[0] === (int) $user->team_id) {
                    $selectedTeamId = $ledTeamIds[0];
                } else {
                    $selectedTeamId = null; // View all led teams
                }
            }
        }

        // Fetch Explicit User Links
        $userLinks = \App\Models\ProjectUserHubstaffLink::with([
            'user:id,first_name,last_name,email,employee_code,designation,team_id,profile_photo_path',
            'user.team:id,name'
        ])->get();

        $hubstaffUserMap = [];
        foreach ($userLinks as $link) {
            if ($link->user) {
                $hubstaffUserMap[(string) $link->hubstaff_user_id] = $link->user;
            }
        }

        // Auto-match any discovered members by email if not explicitly linked yet
        $discoveredMembers = $this->hubstaffService->getMembersWithUsers()['users'] ?? [];
        $discoveredMap = collect($discoveredMembers)->keyBy('hubstaff_user_id');
        $unmappedEmails = [];
        $emailToHsIdMap = [];
        foreach ($discoveredMembers as $dm) {
            $hsId = (string) ($dm['hubstaff_user_id'] ?? '');
            $email = strtolower(trim($dm['email'] ?? ''));
            if (!empty($hsId) && !empty($email) && !isset($hubstaffUserMap[$hsId])) {
                $unmappedEmails[] = $email;
                $emailToHsIdMap[$email] = $hsId;
            }
        }

        if (!empty($unmappedEmails)) {
            $matchedUsers = \App\Models\User::whereIn('email', array_unique($unmappedEmails))
                ->with('team:id,name')
                ->select('id', 'first_name', 'last_name', 'email', 'employee_code', 'designation', 'team_id', 'profile_photo_path')
                ->get();

            foreach ($matchedUsers as $mu) {
                $email = strtolower(trim($mu->email));
                if (isset($emailToHsIdMap[$email])) {
                    $hsId = $emailToHsIdMap[$email];
                    $hubstaffUserMap[$hsId] = $mu;
                }
            }
        }

        // Also match any remaining discovered members by normalized full name
        $allActiveUsers = \App\Models\User::where('status', 'Active')
            ->with('team:id,name')
            ->select('id', 'first_name', 'last_name', 'email', 'employee_code', 'designation', 'team_id', 'profile_photo_path')
            ->get();
        $userByNameMap = [];
        foreach ($allActiveUsers as $au) {
            $nName = strtolower(trim("{$au->first_name} {$au->last_name}"));
            if (!empty($nName)) {
                $userByNameMap[$nName] = $au;
            }
        }

        foreach ($discoveredMembers as $dm) {
            $hsId = (string) ($dm['hubstaff_user_id'] ?? '');
            if (!empty($hsId) && !isset($hubstaffUserMap[$hsId])) {
                $dmName = strtolower(trim($dm['name'] ?? ''));
                if (!empty($dmName) && isset($userByNameMap[$dmName])) {
                    $hubstaffUserMap[$hsId] = $userByNameMap[$dmName];
                }
            }
        }

        // Teams each person belongs to or leads (one person can lead several teams).
        $teamNames = \App\Models\Team::pluck('name', 'id');
        $ledByUser = \App\Models\Team::whereNotNull('team_lead_id')->get(['id', 'team_lead_id'])
            ->groupBy('team_lead_id')->map(fn($g) => $g->pluck('id')->all());
        $teamIdsOf = function ($userModel) use ($ledByUser) {
            if (!$userModel) return [];
            return array_values(array_unique(array_filter(array_merge(
                [$userModel->team_id],
                $ledByUser->get($userModel->id, [])
            ))));
        };

        // Fetch PM Projects map
        $pmProjects = \App\Models\Project::whereNotNull('hubstaff_project_id')->get()->keyBy('hubstaff_project_id');

        // Fetch Raw Hubstaff Activities
        $hubstaffRes = $this->hubstaffService->getDailyActivities($startDate, $endDate, $forceRefresh);
        $rawActivities = $hubstaffRes['activities'] ?? [];
        $hubstaffStatus = [
            'configured' => $hubstaffRes['configured'] ?? true,
            'message' => $hubstaffRes['error'] ?? $hubstaffRes['message'] ?? null,
            'raw_records' => count($rawActivities),
        ];

        // Also fetch Hubstaff project names list
        $hsProjectsRes = $this->hubstaffService->getProjects();
        $hsProjectsNameMap = [];
        foreach (($hsProjectsRes['projects'] ?? []) as $hp) {
            $hsProjectsNameMap[(string) $hp['id']] = $hp['name'];
        }

        // Aggregate User Data
        $userMetrics = [];
        $projectMetrics = [];
        $dailyTrends = [];
        $totalTrackedSeconds = 0;
        $totalActivitySum = 0;
        $activityCount = 0;
        $seenUserKeys = [];
        $seenProjectIds = [];

        foreach ($rawActivities as $act) {
            $hsUid = (string) ($act['user_id'] ?? '');
            $hsPid = (string) ($act['project_id'] ?? '');
            $date = (string) ($act['date'] ?? '');
            if (empty($date) && !empty($act['starts_at'])) {
                try {
                    $date = \Carbon\Carbon::parse($act['starts_at'])->setTimezone(config('app.timezone', 'Asia/Kolkata'))->toDateString();
                } catch (\Throwable $e) {
                    $date = substr((string) $act['starts_at'], 0, 10);
                }
            }
            if (empty($date) && !empty($act['time_slot'])) {
                try {
                    $date = \Carbon\Carbon::parse($act['time_slot'])->setTimezone(config('app.timezone', 'Asia/Kolkata'))->toDateString();
                } catch (\Throwable $e) {
                    $date = substr((string) $act['time_slot'], 0, 10);
                }
            }
            if (empty($date)) {
                $date = $startDate;
            }
            // Same normalisation as the progress report and badges; activity applies to keyboard/mouse time only.
            [$tracked, $activity, $basis] = \App\Services\WorkTimeStats::activityOf($act);

            // Filter by team scope: a member's own team, plus every team a lead leads.
            $uTeams = $teamIdsOf($hubstaffUserMap[$hsUid] ?? null);
            if ($ownOnly) {
                if (($hubstaffUserMap[$hsUid] ?? null)?->id !== $user->id) {
                    continue;
                }
            } elseif ($selectedTeamId) {
                if (!in_array($selectedTeamId, $uTeams)) {
                    continue;
                }
            } elseif (!$isSuperAdmin && !$isAdmin && !empty($ledTeamIds)) {
                if (!array_intersect($uTeams, $ledTeamIds) && ($hubstaffUserMap[$hsUid] ?? null)?->id !== $user->id) {
                    continue;
                }
            }

            $userModel = $hubstaffUserMap[$hsUid] ?? null;
            $userBaseKey = $userModel ? "user_{$userModel->id}" : "hs_{$hsUid}";
            $dmInfo = $discoveredMap->get($hsUid);
            $userName = $userModel ? trim("{$userModel->first_name} {$userModel->last_name}") : ($dmInfo['name'] ?? "Hubstaff User #{$hsUid}");
            $teamName = implode(', ', array_filter(array_map(fn($id) => $teamNames[$id] ?? null, $uTeams))) ?: "General";

            $pmProj = $pmProjects->get($hsPid);
            $projectName = $pmProj?->name ?? $hsProjectsNameMap[$hsPid] ?? "Hubstaff Project #{$hsPid}";

            $totalTrackedSeconds += $tracked;
            if ($tracked > 0) {
                $totalActivitySum += ($activity * $basis);
                $activityCount += $basis;
                $seenUserKeys[$userBaseKey] = true;
                if (!empty($hsPid)) {
                    $seenProjectIds[$hsPid] = true;
                }
            }

            // In range mode, split each employee and project per date row
            $userKey = $dateMode === 'range' ? "{$date}_{$userBaseKey}" : $userBaseKey;
            $projectKey = $dateMode === 'range' ? "{$date}_{$hsPid}" : $hsPid;

            // User aggregation
            if (!isset($userMetrics[$userKey])) {
                $userMetrics[$userKey] = [
                    'date' => $date,
                    'date_formatted' => \Carbon\Carbon::parse($date)->format('d M Y'),
                    'day_name' => \Carbon\Carbon::parse($date)->format('D'),
                    'user_id' => $userModel?->id,
                    'hubstaff_user_id' => $hsUid,
                    'name' => $userName,
                    'email' => $userModel?->email,
                    'employee_code' => $userModel?->employee_code,
                    'designation' => $userModel?->designation ?? 'Team Member',
                    'team_id' => $userModel?->team_id,
                    'team_ids' => $uTeams,
                    'team_name' => $teamName,
                    'avatar' => $userModel?->profilePhotoUrl(),
                    'tracked_seconds' => 0,
                    'activity_weighted_sum' => 0,
                    'activity_seconds' => 0,
                    'projects' => [],
                ];
            }
            $userMetrics[$userKey]['tracked_seconds'] += $tracked;
            $userMetrics[$userKey]['activity_weighted_sum'] += ($activity * $basis);
            $userMetrics[$userKey]['activity_seconds'] += $basis;

            if (!isset($userMetrics[$userKey]['projects'][$hsPid])) {
                $userMetrics[$userKey]['projects'][$hsPid] = [
                    'project_id' => $pmProj?->id,
                    'hubstaff_project_id' => $hsPid,
                    'project_name' => $projectName,
                    'tracked_seconds' => 0,
                    'activity_weighted_sum' => 0,
                    'activity_seconds' => 0,
                ];
            }
            $userMetrics[$userKey]['projects'][$hsPid]['tracked_seconds'] += $tracked;
            $userMetrics[$userKey]['projects'][$hsPid]['activity_weighted_sum'] += ($activity * $basis);
            $userMetrics[$userKey]['projects'][$hsPid]['activity_seconds'] += $basis;

            // Project aggregation
            if (!isset($projectMetrics[$projectKey])) {
                $projectMetrics[$projectKey] = [
                    'date' => $date,
                    'date_formatted' => \Carbon\Carbon::parse($date)->format('d M Y'),
                    'day_name' => \Carbon\Carbon::parse($date)->format('D'),
                    'project_id' => $pmProj?->id,
                    'hubstaff_project_id' => $hsPid,
                    'name' => $projectName,
                    'status' => $pmProj?->status ?? 'Active',
                    'team_id' => $pmProj?->team_id,
                    'tracked_seconds' => 0,
                    'activity_weighted_sum' => 0,
                    'activity_seconds' => 0,
                    'members' => [],
                ];
            }
            $projectMetrics[$projectKey]['tracked_seconds'] += $tracked;
            $projectMetrics[$projectKey]['activity_weighted_sum'] += ($activity * $basis);
            $projectMetrics[$projectKey]['activity_seconds'] += $basis;

            if (!isset($projectMetrics[$projectKey]['members'][$userBaseKey])) {
                $projectMetrics[$projectKey]['members'][$userBaseKey] = [
                    'user_id' => $userModel?->id,
                    'name' => $userName,
                    'designation' => $userModel?->designation ?? 'Member',
                    'tracked_seconds' => 0,
                    'activity_weighted_sum' => 0,
                    'activity_seconds' => 0,
                ];
            }
            $projectMetrics[$projectKey]['members'][$userBaseKey]['tracked_seconds'] += $tracked;
            $projectMetrics[$projectKey]['members'][$userBaseKey]['activity_weighted_sum'] += ($activity * $basis);
            $projectMetrics[$projectKey]['members'][$userBaseKey]['activity_seconds'] += $basis;

            // Daily trend aggregation
            if (!isset($dailyTrends[$date])) {
                $dailyTrends[$date] = [
                    'date' => $date,
                    'tracked_seconds' => 0,
                    'activity_weighted_sum' => 0,
                    'activity_seconds' => 0,
                ];
            }
            $dailyTrends[$date]['tracked_seconds'] += $tracked;
            $dailyTrends[$date]['activity_weighted_sum'] += ($activity * $basis);
            $dailyTrends[$date]['activity_seconds'] += $basis;
        }

        // Helper: format seconds to "Xh Ym"
        $fmtTime = function (int $sec) {
            $h = floor($sec / 3600);
            $m = floor(($sec % 3600) / 60);
            if ($h == 0 && $m == 0 && $sec > 0) return "1m";
            return "{$h}h " . str_pad($m, 2, '0', STR_PAD_LEFT) . "m";
        };

        // ESSL (biometric) floor time from attendance, same source as the daily report.
        $floorByKey = [];
        $portalIds = array_values(array_unique(array_filter(array_column($userMetrics, 'user_id'))));
        if ($portalIds) {
            $atts = \App\Models\Attendance::whereIn('user_id', $portalIds)
                ->whereBetween('date', [$startDate, $endDate])
                ->get(['user_id', 'date', 'total_working_minutes']);
            // Today's stored minutes stay 0 until the employee punches out, so an
            // open session is counted live from the punches instead.
            $today = now('Asia/Kolkata')->toDateString();
            $timeline = app(\App\Services\BiometricTimelineService::class);
            foreach ($atts as $a) {
                $d = \Carbon\Carbon::parse($a->date)->toDateString();
                $k = $dateMode === 'range' ? "{$d}_user_{$a->user_id}" : "user_{$a->user_id}";
                $min = (int) $a->total_working_minutes;
                if ($d === $today) {
                    $min = $timeline->liveWorkingMinutes((int) $a->user_id, $d) ?? $min;
                }
                $floorByKey[$k] = ($floorByKey[$k] ?? 0) + $min * 60;
            }
            foreach (app(\App\Services\ClientMeetingService::class)->minutes($portalIds, $startDate, $endDate) as $uid => $days) {
                foreach ($days as $d => $min) {
                    $k = $dateMode === 'range' ? "{$d}_user_{$uid}" : "user_{$uid}";
                    $floorByKey[$k] = ($floorByKey[$k] ?? 0) + $min * 60;
                }
            }
        }

        // Mandatory time of each day (8 hours, less holidays and approved leave, plus extra working days).
        $requiredPerDay = app(\App\Services\WorkTargetService::class)
            ->requiredPerDay(\App\Models\User::whereIn('id', $portalIds)->get(['id', 'joining_date']), $startDate, $endDate);

        // Format Users List
        $formattedUsers = [];
        foreach ($userMetrics as $uKey => $u) {
            $trackedSec = $u['tracked_seconds'];
            $floorSec = $floorByKey[$uKey] ?? null;
            $avgAct = $u['activity_seconds'] > 0 ? (int) round($u['activity_weighted_sum'] / $u['activity_seconds']) : 0;
            $actLevel = $avgAct >= 70 ? 'high' : ($avgAct >= 50 ? 'moderate' : 'low');

            $projs = [];
            foreach ($u['projects'] as $p) {
                $pSec = $p['tracked_seconds'];
                $pAct = $p['activity_seconds'] > 0 ? (int) round($p['activity_weighted_sum'] / $p['activity_seconds']) : 0;
                $projs[] = [
                    'project_id' => $p['project_id'],
                    'hubstaff_project_id' => $p['hubstaff_project_id'],
                    'project_name' => $p['project_name'],
                    'tracked_seconds' => $pSec,
                    'tracked_formatted' => $fmtTime($pSec),
                    'activity_percentage' => $pAct,
                ];
            }
            usort($projs, fn($a, $b) => $b['tracked_seconds'] <=> $a['tracked_seconds']);

            $formattedUsers[] = [
                'date' => $u['date'] ?? null,
                'date_formatted' => $u['date_formatted'] ?? null,
                'day_name' => $u['day_name'] ?? null,
                'user_id' => $u['user_id'],
                'hubstaff_user_id' => $u['hubstaff_user_id'],
                'name' => $u['name'],
                'email' => $u['email'],
                'employee_code' => $u['employee_code'],
                'designation' => $u['designation'],
                'team_id' => $u['team_id'] ?? null,
                'team_ids' => $u['team_ids'] ?? [],
                'team_name' => $u['team_name'],
                'avatar' => $u['avatar'],
                'required_seconds' => $requiredPerDay[$u['user_id']][$u['date']] ?? null,
                'floor_seconds' => $floorSec ?? 0,
                'floor_formatted' => $floorSec === null ? '-' : $fmtTime($floorSec),
                'tracked_seconds' => $trackedSec,
                'tracked_formatted' => $fmtTime($trackedSec),
                'activity_percentage' => $avgAct,
                'activity_level' => $actLevel,
                'projects_count' => count($projs),
                'projects' => $projs,
            ];
        }
        if ($dateMode === 'range') {
            usort($formattedUsers, function ($a, $b) {
                $dCmp = strcmp($b['date'] ?? '', $a['date'] ?? '');
                if ($dCmp !== 0) return $dCmp;
                return $b['tracked_seconds'] <=> $a['tracked_seconds'];
            });
        } else {
            usort($formattedUsers, fn($a, $b) => $b['tracked_seconds'] <=> $a['tracked_seconds']);
        }

        // Format Projects List
        $formattedProjects = [];
        foreach ($projectMetrics as $p) {
            $trackedSec = $p['tracked_seconds'];
            $avgAct = $p['activity_seconds'] > 0 ? (int) round($p['activity_weighted_sum'] / $p['activity_seconds']) : 0;

            $membersList = [];
            foreach ($p['members'] as $m) {
                $mSec = $m['tracked_seconds'];
                $mAct = $m['activity_seconds'] > 0 ? (int) round($m['activity_weighted_sum'] / $m['activity_seconds']) : 0;
                $membersList[] = [
                    'user_id' => $m['user_id'],
                    'name' => $m['name'],
                    'designation' => $m['designation'],
                    'tracked_seconds' => $mSec,
                    'tracked_formatted' => $fmtTime($mSec),
                    'activity_percentage' => $mAct,
                ];
            }
            usort($membersList, fn($a, $b) => $b['tracked_seconds'] <=> $a['tracked_seconds']);

            $formattedProjects[] = [
                'date' => $p['date'] ?? null,
                'date_formatted' => $p['date_formatted'] ?? null,
                'day_name' => $p['day_name'] ?? null,
                'project_id' => $p['project_id'],
                'hubstaff_project_id' => $p['hubstaff_project_id'],
                'name' => $p['name'],
                'status' => $p['status'],
                'team_id' => $p['team_id'] ?? null,
                'tracked_seconds' => $trackedSec,
                'tracked_formatted' => $fmtTime($trackedSec),
                'activity_percentage' => $avgAct,
                'members_count' => count($membersList),
                'members' => $membersList,
            ];
        }
        if ($dateMode === 'range') {
            usort($formattedProjects, function ($a, $b) {
                $dCmp = strcmp($b['date'] ?? '', $a['date'] ?? '');
                if ($dCmp !== 0) return $dCmp;
                return $b['tracked_seconds'] <=> $a['tracked_seconds'];
            });
        } else {
            usort($formattedProjects, fn($a, $b) => $b['tracked_seconds'] <=> $a['tracked_seconds']);
        }

        // Format Daily Trends
        ksort($dailyTrends);
        $formattedTrends = [];
        foreach ($dailyTrends as $d) {
            $dSec = $d['tracked_seconds'];
            $dAct = $d['activity_seconds'] > 0 ? (int) round($d['activity_weighted_sum'] / $d['activity_seconds']) : 0;
            $formattedTrends[] = [
                'date' => $d['date'],
                'date_formatted' => \Carbon\Carbon::parse($d['date'])->format('d M'),
                'tracked_seconds' => $dSec,
                'tracked_hours' => round($dSec / 3600, 1),
                'tracked_formatted' => $fmtTime($dSec),
                'activity_percentage' => $dAct,
            ];
        }

        // Summary Calculations (Overall Total & Averages for KPIs)
        $avgOverallActivity = $activityCount > 0 ? (int) round($totalActivitySum / $activityCount) : 0;
        $activeUsersCount = count($seenUserKeys);
        $activeProjectsCount = count($seenProjectIds);
        $avgTimePerUserSec = $activeUsersCount > 0 ? (int) round($totalTrackedSeconds / $activeUsersCount) : 0;

        $response = [
            'date_mode' => $dateMode,
            'start_date' => $startDate,
            'end_date' => $endDate,
            'selected_team_id' => $selectedTeamId,
            'available_teams' => $allowedTeams,
            'hubstaff_status' => $hubstaffStatus,
            'summary' => [
                'total_tracked_seconds' => $totalTrackedSeconds,
                'total_tracked_formatted' => $fmtTime($totalTrackedSeconds),
                'avg_activity_percentage' => $avgOverallActivity,
                'active_users_count' => $activeUsersCount,
                'active_projects_count' => $activeProjectsCount,
                'avg_time_per_user_formatted' => $fmtTime($avgTimePerUserSec),
            ],
            'users' => $formattedUsers,
            'projects' => $formattedProjects,
            'trends' => $formattedTrends,
            'last_refreshed_at' => now()->toIso8601String(),
        ];

        // Raw upstream Hubstaff request/response diagnostics — Super Admin only,
        // and only when explicitly requested, to keep the normal payload lean.
        if ($isSuperAdmin && $request->boolean('date_debug')) {
            $response['hubstaff_debug'] = $hubstaffRes['debug'] ?? null;
        }

        return response()->json($response);
    }

    /**
     * Mandatory hours against Hubstaff time and floor time for the day, week and month around a date.
     * ?user_id= for one person (default: yourself), ?scope=team for everyone the viewer may see.
     */
    public function targets(Request $request)
    {
        $request->validate([
            'date' => ['sometimes', 'date_format:Y-m-d'],
            'user_id' => ['sometimes', 'integer'],
            'scope' => ['sometimes', 'in:team'],
        ]);
        $actor = $request->user();
        $query = \App\Models\User::with('team:id,name')->orderBy('first_name')->orderBy('last_name');

        if ($request->input('scope') === 'team') {
            $query->where('status', 'Active')->whereDoesntHave('roles', fn ($q) => $q->where('name', 'Super Admin'));
        } else {
            $query->where('id', $request->input('user_id', $actor->id));
        }

        if (!$actor->hasAnyRole(['Super Admin', 'Admin'])) {
            $teamIds = $actor->watchedTeamIds();
            if ($actor->hasRole('Team Lead') && $actor->team_id) {
                $teamIds[] = $actor->team_id;
            }
            $query->where(fn ($q) => $q->where('id', $actor->id)->orWhereIn('team_id', $teamIds));
        }

        $users = $query->get();
        if ($users->isEmpty()) {
            abort(403, 'You may only view your own mandatory hours.');
        }

        $byId = $users->keyBy('id');
        $rows = app(\App\Services\WorkTargetService::class)
            ->forUsers($users, $request->input('date', now('Asia/Kolkata')->toDateString()));

        return response()->json(['data' => array_map(function ($row) use ($byId) {
            $u = $byId[$row['user_id']];

            return $row + [
                'name' => trim("{$u->first_name} {$u->last_name}"),
                'employee_code' => $u->employee_code,
                'team_id' => $u->team_id,
                'team_name' => $u->team?->name,
                'avatar' => $u->profilePhotoUrl(),
            ];
        }, $rows)]);
    }

    /**
     * Generate Daily Hubstaff Report across all departments and employees.
     * Includes Floor Time (eSSL Biometric / WFH / Leaves), Hubstaff Time, and HS Activity %.
     */
    public function dailyReport(Request $request)
    {
        $user = $request->user();
        $isSuperAdmin = $user->hasRole('Super Admin') || in_array(strtolower($user->role ?? ''), ['super admin'], true);
        $isAdmin = $user->hasRole('Admin') || in_array(strtolower($user->role ?? ''), ['admin'], true);

        if (!$isSuperAdmin && !$isAdmin) {
            return response()->json(['message' => 'Unauthorized: Only administrators can access daily Hubstaff reports.'], 403);
        }

        $date = $request->input('date', now('Asia/Kolkata')->toDateString());
        $forceRefresh = $request->boolean('refresh', false);

        // 1. Fetch active teams and members
        $teams = \App\Models\Team::with(['members' => function ($q) {
            $q->where('status', 'Active')->orderBy('first_name')->orderBy('last_name');
        }])->orderBy('name')->get();

        $unassignedUsers = \App\Models\User::whereNull('team_id')
            ->where('status', 'Active')
            ->orderBy('first_name')
            ->orderBy('last_name')
            ->get();

        // 2. Fetch Hubstaff Activities for this date
        $hubstaffRes = $this->hubstaffService->getDailyActivities($date, $date, $forceRefresh);
        $rawActivities = $hubstaffRes['activities'] ?? [];

        // 3. User mapping: hubstaff_user_id -> User model
        $userLinks = \App\Models\ProjectUserHubstaffLink::with('user')->get();
        $hubstaffUserMap = [];
        foreach ($userLinks as $link) {
            if ($link->user) {
                $hubstaffUserMap[(string) $link->hubstaff_user_id] = $link->user;
            }
        }

        // Auto-match discovered members by email or normalized name
        $discoveredMembers = $this->hubstaffService->getMembersWithUsers()['users'] ?? [];
        $emailToHsIdMap = [];
        foreach ($discoveredMembers as $dm) {
            $hsId = (string) ($dm['hubstaff_user_id'] ?? '');
            $email = strtolower(trim($dm['email'] ?? ''));
            if (!empty($hsId) && !empty($email) && !isset($hubstaffUserMap[$hsId])) {
                $emailToHsIdMap[$email] = $hsId;
            }
        }
        if (!empty($emailToHsIdMap)) {
            $matchedUsers = \App\Models\User::whereIn('email', array_keys($emailToHsIdMap))->get();
            foreach ($matchedUsers as $mu) {
                $email = strtolower(trim($mu->email));
                if (isset($emailToHsIdMap[$email])) {
                    $hubstaffUserMap[$emailToHsIdMap[$email]] = $mu;
                }
            }
        }

        $allActiveUsers = \App\Models\User::where('status', 'Active')->get();
        $userByNameMap = [];
        foreach ($allActiveUsers as $au) {
            $nName = strtolower(trim("{$au->first_name} {$au->last_name}"));
            if (!empty($nName)) {
                $userByNameMap[$nName] = $au;
            }
        }
        foreach ($discoveredMembers as $dm) {
            $hsId = (string) ($dm['hubstaff_user_id'] ?? '');
            if (!empty($hsId) && !isset($hubstaffUserMap[$hsId])) {
                $dmName = strtolower(trim($dm['name'] ?? ''));
                if (!empty($dmName) && isset($userByNameMap[$dmName])) {
                    $hubstaffUserMap[$hsId] = $userByNameMap[$dmName];
                }
            }
        }

        // Map user_id -> aggregated Hubstaff metrics
        $userHsMap = [];
        foreach ($rawActivities as $act) {
            $hsUid = (string) ($act['user_id'] ?? '');
            if (empty($hsUid)) continue;

            [$tracked, $actPct, $basis] = \App\Services\WorkTimeStats::activityOf($act);

            $matchedPortalUser = $hubstaffUserMap[$hsUid] ?? null;
            if (!$matchedPortalUser) continue;

            $pUid = $matchedPortalUser->id;
            if (!isset($userHsMap[$pUid])) {
                $userHsMap[$pUid] = [
                    'tracked_seconds' => 0,
                    'activity_weighted_sum' => 0.0,
                    'activity_seconds' => 0,
                ];
            }
            $userHsMap[$pUid]['tracked_seconds'] += $tracked;
            $userHsMap[$pUid]['activity_weighted_sum'] += ($actPct * $basis);
            $userHsMap[$pUid]['activity_seconds'] += $basis;
        }

        // 4. Batch fetch attendance, WFH, and leaves for this date
        $allUserIds = $teams->flatMap(fn($t) => $t->members->pluck('id'))
            ->merge($unassignedUsers->pluck('id'))
            ->merge($teams->pluck('team_lead_id')->filter())
            ->unique()->values()->all();

        // user_id => W (full day), W1 (morning half) or W2 (afternoon half)
        $wfhUserIds = \App\Models\WfhRequest::whereIn('user_id', $allUserIds)
            ->where('status', 'Approved')
            ->whereDate('start_date', '<=', $date)
            ->whereDate('end_date', '>=', $date)
            ->get(['user_id', 'duration_type'])
            ->mapWithKeys(fn($w) => [$w->user_id => match ($w->duration_type) {
                'Half-Morning' => 'W1',
                'Half-Afternoon' => 'W2',
                default => 'W',
            }])
            ->toArray();

        $leaves = \App\Models\LeaveRequest::with('leaveType')
            ->whereIn('user_id', $allUserIds)
            ->where('status', 'Approved')
            ->whereDate('start_date', '<=', $date)
            ->whereDate('end_date', '>=', $date)
            ->whereDoesntHave('leaveType', function ($q) {
                $q->where('name', 'like', '%WFH%')
                  ->orWhere('name', 'like', '%Work From Home%');
            })
            ->get()
            ->keyBy('user_id');

        $attendances = \App\Models\Attendance::whereIn('user_id', $allUserIds)
            ->where('date', $date)
            ->get()
            ->keyBy('user_id');

        // 5. Build department columns
        $departmentsData = [];
        $maxMembersCount = 0;

        $unapproved = app(\App\Services\UnapprovedLeaveService::class)->forDate($date, $allUserIds);
        $clientMeetings = app(\App\Services\ClientMeetingService::class)->minutes(collect($allUserIds)->all(), $date, $date);
        $isToday = $date === now('Asia/Kolkata')->toDateString();
        $timeline = app(\App\Services\BiometricTimelineService::class);

        $processTeam = function ($teamName, $teamCode, $members) use (
            $wfhUserIds, $leaves, $attendances, $userHsMap, &$maxMembersCount, $isToday, $timeline, $date, $unapproved
        ) {
            $membersData = [];
            $sumFloorSeconds = 0;
            $countFloor = 0;
            $sumHsSeconds = 0;
            $sumHsActWeighted = 0;
            $countHs = 0;

            foreach ($members as $member) {
                $uId = $member->id;
                $isWfh = isset($wfhUserIds[$uId]);
                $leave = $leaves->get($uId);
                $att = $attendances->get($uId);
                $floorMinutes = $att ? (int) ($att->total_working_minutes ?? 0) : 0;
                if ($att && $isToday) {
                    $floorMinutes = $timeline->liveWorkingMinutes($uId, $date) ?? $floorMinutes;
                }
                $floorMinutes += $clientMeetings[$uId][$date] ?? 0;
                $hasBiometricCheckIn = $floorMinutes > 0 || ($att && $att->check_in_time);

                // Floor Time resolution
                $floorTimeStr = '-';
                $floorStatusType = 'normal';
                $floorSeconds = null;

                if ($isWfh) {
                    $floorTimeStr = $wfhUserIds[$uId];
                    $floorStatusType = 'wfh';
                } elseif ($leave) {
                    $durType = $leave->duration_type ?? 'Full';
                    if (str_contains(strtolower($durType), 'half-morning')) {
                        $floorTimeStr = 'H1';
                    } elseif (str_contains(strtolower($durType), 'half-afternoon')) {
                        $floorTimeStr = 'H2';
                    } elseif ($leave->is_auto) {
                        $floorTimeStr = 'LOP';
                    } else {
                        $typeName = $leave->leaveType->name ?? 'Leave';
                        if (str_contains(strtolower($typeName), 'casual')) {
                            $floorTimeStr = 'CL';
                        } elseif (str_contains(strtolower($typeName), 'sick')) {
                            $floorTimeStr = 'SL';
                        } elseif (str_contains(strtolower($typeName), 'paid') || str_contains(strtolower($typeName), 'privilege')) {
                            $floorTimeStr = 'PL';
                        } elseif ($leave->is_unpaid || str_contains(strtolower($typeName), 'lop')) {
                            $floorTimeStr = 'LOP';
                        } else {
                            $floorTimeStr = strtoupper(substr(preg_replace('/[^A-Za-z]/', '', $typeName), 0, 2)) ?: 'LV';
                        }
                    }
                    $floorStatusType = 'leave';
                } elseif ($hasBiometricCheckIn && $floorMinutes > 0) {
                    $h = floor($floorMinutes / 60);
                    $m = $floorMinutes % 60;
                    $floorTimeStr = sprintf('%d:%02d:00', $h, $m);
                    $floorSeconds = $floorMinutes * 60;
                    $floorStatusType = 'present';
                    $sumFloorSeconds += $floorSeconds;
                    $countFloor++;
                } elseif ($hasBiometricCheckIn && $floorMinutes === 0 && $att->check_in_time) {
                    $floorTimeStr = '0:00:00';
                    $floorSeconds = 0;
                    $floorStatusType = 'present';
                    $countFloor++;
                } elseif (isset($unapproved[$uId])) {
                    $floorTimeStr = 'LOP';
                    $floorStatusType = 'leave';
                }

                // Hubstaff Time resolution
                $hsData = $userHsMap[$uId] ?? null;
                $hsSec = $hsData ? (int) $hsData['tracked_seconds'] : 0;
                $hsActPct = ($hsData && $hsData['activity_seconds'] > 0) ? round($hsData['activity_weighted_sum'] / $hsData['activity_seconds'], 2) : 0.0;

                $hsTimeStr = '-';
                $hsPctStr = '-';
                $isLowActivity = false;

                if ($hsSec > 0) {
                    $h = floor($hsSec / 3600);
                    $m = floor(($hsSec % 3600) / 60);
                    $s = $hsSec % 60;
                    $hsTimeStr = sprintf('%d:%02d:%02d', $h, $m, $s);
                    $hsPctStr = number_format($hsActPct, 2, '.', '');
                    if ($hsActPct < 60.0) {
                        $isLowActivity = true;
                    }
                    $sumHsSeconds += $hsSec;
                    $sumHsActWeighted += ($hsActPct * $hsSec);
                    $countHs++;
                }

                $displayName = trim($member->first_name . ' ' . ($member->last_name ? substr($member->last_name, 0, 1) : ''));
                if (empty($displayName)) {
                    $displayName = $member->name ?? "Employee #{$uId}";
                }

                $membersData[] = [
                    'user_id' => $uId,
                    'name' => $displayName,
                    'full_name' => trim("{$member->first_name} {$member->last_name}"),
                    'employee_code' => $member->employee_code,
                    'floor_time' => $floorTimeStr,
                    'floor_status' => $floorStatusType,
                    'hs_time' => $hsTimeStr,
                    'hs_seconds' => $hsSec,
                    'hs_percent' => $hsPctStr,
                    'hs_raw_percent' => $hsActPct,
                    'is_low_activity' => $isLowActivity,
                ];
            }

            if (count($membersData) > $maxMembersCount) {
                $maxMembersCount = count($membersData);
            }

            // Department Averages
            $avgFloorStr = '-';
            if ($countFloor > 0) {
                $avgSec = (int) round($sumFloorSeconds / $countFloor);
                $avgFloorStr = sprintf('%d:%02d:00', floor($avgSec / 3600), floor(($avgSec % 3600) / 60));
            }

            $avgHsTimeStr = '-';
            $avgHsPctStr = '-';
            if ($countHs > 0 && $sumHsSeconds > 0) {
                $avgSec = (int) round($sumHsSeconds / $countHs);
                $avgHsTimeStr = sprintf('%d:%02d:%02d', floor($avgSec / 3600), floor(($avgSec % 3600) / 60), $avgSec % 60);
                $avgPct = round($sumHsActWeighted / $sumHsSeconds, 2);
                $avgHsPctStr = number_format($avgPct, 2, '.', '');
            }

            return [
                'name' => strtoupper($teamName),
                'code' => $teamCode,
                'members_count' => count($membersData),
                'members' => $membersData,
                'averages' => [
                    'floor_time' => $avgFloorStr,
                    'hs_time' => $avgHsTimeStr,
                    'hs_percent' => $avgHsPctStr,
                ],
            ];
        };

        // A person can lead several teams: list the lead first in each team they lead,
        // even when their own team_id points elsewhere (or nowhere).
        $leads = \App\Models\User::whereIn('id', $teams->pluck('team_lead_id')->filter())
            ->where('status', 'Active')->get()->keyBy('id');
        foreach ($teams as $team) {
            $lead = $leads->get($team->team_lead_id);
            $members = $lead
                ? collect([$lead])->merge($team->members->where('id', '!=', $lead->id))
                : $team->members;
            if ($members->isEmpty()) continue;
            $departmentsData[] = $processTeam($team->name, $team->code, $members);
        }

        // Leads already appear under the teams they lead.
        $unassignedUsers = $unassignedUsers->whereNotIn('id', $leads->keys())->values();
        if ($unassignedUsers->isNotEmpty()) {
            $departmentsData[] = $processTeam('GENERAL', 'GEN', $unassignedUsers);
        }

        $carbonDate = \Carbon\Carbon::parse($date);

        return response()->json([
            'date' => $date,
            'date_formatted_short' => $carbonDate->format('j/n/y'), // e.g. 4/9/26
            'date_formatted_full' => $carbonDate->format('d M Y'),
            'day_name' => $carbonDate->format('l'),
            'departments' => $departmentsData,
            'max_rows' => $maxMembersCount,
            'legend' => [
                'W' => 'WFH',
                'W1' => 'Morning Half Day WFH',
                'W2' => 'Afternoon Half Day WFH',
                'H1' => 'Morning Halfday',
                'H2' => 'Afternoon Halfday',
                'CL' => 'Casual Leave',
                'SL' => 'Sick Leave',
                'PL' => 'Privilege Leave',
                'LOP' => 'Loss of Pay',
            ],
            'legend_text' => 'Abbreviations - Leave without approval or pay = LOP, WFH = W, Morning Halfday WFH = W1, Afternoon Halfday WFH = W2, Morning Halfday - H1, Afternoon Halfday - H2',
            'generated_at' => now()->toIso8601String(),
        ]);
    }
}

