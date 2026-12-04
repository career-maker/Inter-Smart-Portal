<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\AuditLog;
use App\Models\Project;
use App\Models\ProjectFinance;
use App\Models\ProjectIntake;
use App\Models\ProjectLegacyApproval;
use App\Models\ProjectOverride;
use App\Support\Access;
use App\Support\Notify;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Approval of the projects that were added to the tracker before the Sales -> Accounts -> Project Office flow.
 * A "running" project is one that is not Completed/Cancelled and still has open tasks, and has no Sales intake or finance record yet.
 * Sales approves first (no Sales sheet needed), then Accounts. Accounts' approval creates a finance record (value 0, to be filled by Accounts)
 * and the same payment override the Project Office already honours, so the project then appears in the Project Office.
 * The old Project Management task screens are not touched and keep working throughout.
 */
class ExistingProjectApprovalController extends Controller
{
    private const CLOSED_TASKS = ['Completed', 'Cancelled', 'Rejected'];

    /** Running projects that Sales has not approved yet. */
    private function awaitingSales()
    {
        return Project::query()
            ->whereNotIn('status', ['Completed', 'Cancelled'])
            ->whereNotIn('id', ProjectFinance::select('project_id'))
            ->whereNotIn('id', ProjectIntake::select('project_id'))
            ->whereNotIn('id', ProjectLegacyApproval::select('project_id'))
            ->whereExists(fn ($q) => $q->select(DB::raw(1))->from('pm_tasks')->whereColumn('pm_tasks.project_id', 'pm_projects.id')
                ->whereNull('pm_tasks.deleted_at')->whereNotIn('pm_tasks.status', self::CLOSED_TASKS));
    }

    private function rows($projects)
    {
        $ids = $projects->pluck('id');
        $tasks = DB::table('pm_tasks')->whereNull('deleted_at')->whereIn('project_id', $ids)
            ->selectRaw("project_id, count(*) total, sum(status not in ('Completed','Cancelled','Rejected')) open_tasks")->groupBy('project_id')->get()->keyBy('project_id');

        return $projects->map(fn ($p) => [
            'id' => $p->id, 'name' => $p->name, 'status' => $p->status, 'team' => $p->team?->name,
            'total_tasks' => (int) ($tasks[$p->id]->total ?? 0), 'open_tasks' => (int) ($tasks[$p->id]->open_tasks ?? 0),
        ])->values();
    }

    /** Sales: projects waiting for them, and the ones they already sent on. */
    public function salesIndex(Request $request)
    {
        $waiting = $this->awaitingSales()->with('team:id,name')->orderBy('name')->get();
        $sent = ProjectLegacyApproval::with('project.team:id,name')->latest('sales_at')->get();

        return response()->json([
            'waiting' => $this->rows($waiting),
            'sent' => $sent->filter(fn ($a) => $a->project)->map(fn ($a) => ['id' => $a->project_id, 'name' => $a->project->name, 'stage' => $a->accounts_at ? 'Approved' : 'Awaiting Accounts'])->values(),
        ]);
    }

    public function salesApprove(Request $request)
    {
        $data = $request->validate(['project_ids' => 'required|array|min:1|max:200', 'project_ids.*' => 'integer']);
        $user = $request->user();
        $ids = $this->awaitingSales()->whereIn('id', $data['project_ids'])->pluck('id');

        DB::transaction(function () use ($ids, $user, $request) {
            foreach ($ids as $id) {
                ProjectLegacyApproval::create(['project_id' => $id, 'sales_user_id' => $user->id, 'sales_at' => now()]);
                $this->audit($request, $id, 'sales approved existing project', []);
            }
        });
        if ($ids->isNotEmpty()) {
            Notify::users(Access::usersWith('accounts')->merge(\App\Models\User::role('Super Admin')->get()), 'Existing projects awaiting Accounts',
                $ids->count() . ' existing project(s) were approved by Sales. Please approve them so they reach the Project Office.', 'legacy_sales_approved', null, $user);
        }

        return response()->json(['approved' => $ids->count(), 'skipped' => count($data['project_ids']) - $ids->count()]);
    }

    /** Accounts: projects Sales approved that Accounts has not. */
    public function accountsIndex(Request $request)
    {
        $rows = ProjectLegacyApproval::with(['project.team:id,name', 'salesUser:id,first_name,last_name'])->whereNull('accounts_at')->latest('sales_at')->get()->filter(fn ($a) => $a->project);

        return response()->json(['waiting' => $this->rows($rows->pluck('project'))->map(function ($r) use ($rows) {
            $a = $rows->firstWhere('project_id', $r['id']);

            return $r + ['sales_by' => $a?->salesUser ? trim($a->salesUser->first_name . ' ' . $a->salesUser->last_name) : null, 'sales_at' => $a?->sales_at?->toDateString()];
        })->values()]);
    }

    public function accountsApprove(Request $request)
    {
        $data = $request->validate(['project_ids' => 'required|array|min:1|max:200', 'project_ids.*' => 'integer']);
        $user = $request->user();
        $approvals = ProjectLegacyApproval::whereNull('accounts_at')->whereIn('project_id', $data['project_ids'])->get();

        DB::transaction(function () use ($approvals, $user, $request) {
            foreach ($approvals as $a) {
                $a->update(['accounts_user_id' => $user->id, 'accounts_at' => now()]);
                ProjectFinance::firstOrCreate(['project_id' => $a->project_id], ['contract_value' => 0, 'sales_user_id' => $a->sales_user_id, 'notes' => 'Existing project, approved by Sales and Accounts', 'created_by' => $user->id]);
                ProjectOverride::updateOrCreate(['project_id' => $a->project_id, 'type' => 'payment'], ['reason' => 'Existing project approved by Sales and Accounts', 'by_user_id' => $user->id]);
                $this->audit($request, $a->project_id, 'accounts approved existing project', []);
            }
        });
        if ($approvals->isNotEmpty()) {
            Notify::users(Access::pmoManagers(), 'Existing projects ready for the Project Office',
                $approvals->count() . ' existing project(s) were approved by Sales and Accounts and are now in the Project Office.', 'legacy_accounts_approved', null, $user);
        }

        return response()->json(['approved' => $approvals->count(), 'skipped' => count($data['project_ids']) - $approvals->count()]);
    }

    private function audit(Request $request, int $projectId, string $action, array $changes): void
    {
        AuditLog::create(['user_id' => $request->user()->id, 'action' => $action, 'model_type' => Project::class, 'model_id' => $projectId, 'changes' => json_encode($changes), 'ip_address' => $request->ip()]);
    }
}
