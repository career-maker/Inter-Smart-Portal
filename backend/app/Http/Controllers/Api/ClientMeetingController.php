<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ClientMeeting;
use App\Models\User;
use App\Services\ClientMeetingService;
use App\Services\UnapprovedLeaveService;
use App\Support\Notify;
use Carbon\Carbon;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/** Requests to be at a client during office hours. Only a Super Admin decides; team leads see their teams' requests. */
class ClientMeetingController extends Controller
{
    private const LATE_DAYS = 7;

    public function index(Request $request)
    {
        $request->validate(['status' => 'nullable|in:Pending,Approved,Rejected,Cancelled', 'scope' => 'nullable|in:mine,team']);
        $user = $request->user();
        $admin = $user->hasRole('Super Admin');
        $mine = ClientMeeting::where('user_id', $user->id);
        $visible = $admin ? ClientMeeting::query() : ($request->input('scope') === 'team'
            ? ClientMeeting::where('user_id', '!=', $user->id)->whereHas('user', fn ($q) => $q->whereIn('team_id', $user->watchedTeamIds()))
            : $mine);

        return response()->json([
            'data' => $visible->clone()->with(['user:id,first_name,last_name,employee_code', 'decider:id,first_name,last_name'])
                ->when($request->filled('status'), fn ($q) => $q->where('status', $request->input('status')))
                ->orderByDesc('date')->orderByDesc('id')->paginate(20),
            'pending' => $visible->clone()->where('status', 'Pending')->count(),
            'leads_teams' => !$admin && (bool) $user->watchedTeamIds(),
        ]);
    }

    public function store(Request $request)
    {
        $user = $request->user();
        abort_if($user->hasRole('Super Admin'), 403, 'Super Admins do not need a client meeting request.');
        $first = Carbon::today('Asia/Kolkata')->subDays(self::LATE_DAYS)->toDateString();
        $d = $request->validate([
            'date' => ['required', 'date_format:Y-m-d', "after_or_equal:$first"],
            'start_time' => ['required', 'date_format:H:i'],
            'end_time' => ['nullable', 'date_format:H:i', 'after:start_time'],
            'client_name' => ['required', 'string', 'max:255'],
            'purpose' => ['required', 'string', 'max:1000'],
        ], [
            'date.after_or_equal' => 'A client meeting can be requested up to ' . self::LATE_DAYS . ' days after it took place.',
            'end_time.after' => 'The return time must be after the out time.',
        ]);
        if (empty($d['end_time']) && $d['start_time'] >= UnapprovedLeaveService::DAY_END) {
            return $this->refuse('Enter a return time for a meeting that starts after 6:30 PM.');
        }

        return DB::transaction(function () use ($user, $d) {
            User::whereKey($user->id)->lockForUpdate()->first(); // two quick clicks must not both pass the check below
            if ($this->overlaps($user->id, $d['date'], $d['start_time'], $d['end_time'] ?? null, ['Pending', 'Approved'])) {
                return $this->refuse('You already have a client meeting request for this time.');
            }
            $m = ClientMeeting::create($d + ['user_id' => $user->id]);
            Notify::users(User::role('Super Admin')->where('status', 'Active')->get(), 'Client meeting request',
                "{$user->first_name} {$user->last_name}: {$this->describe($m)}", 'client_meeting.requested', null, $user);

            return response()->json(['message' => 'Request sent to the Super Admin.', 'data' => $m->fresh()], 201);
        });
    }

    public function decide(Request $request, ClientMeeting $clientMeeting)
    {
        $admin = $request->user();
        abort_unless($admin->hasRole('Super Admin'), 403, 'Only a Super Admin can decide on client meetings.');
        $d = $request->validate(['status' => 'required|in:Approved,Rejected', 'remarks' => 'nullable|required_if:status,Rejected|string|max:500'],
            ['remarks.required_if' => 'Give a reason for the rejection.']);

        return $this->change($clientMeeting, ['Pending'], $d['status'], $admin, $d['remarks'] ?? null);
    }

    /** The employee withdraws a pending request; a Super Admin can also cancel an approved one. */
    public function cancel(Request $request, ClientMeeting $clientMeeting)
    {
        $user = $request->user();
        $admin = $user->hasRole('Super Admin');
        abort_unless($admin || $clientMeeting->user_id === $user->id, 403, 'This is not your request.');
        $d = $request->validate(['remarks' => 'nullable|string|max:500']);

        return $this->change($clientMeeting, $admin ? ['Pending', 'Approved'] : ['Pending'], 'Cancelled', $user, $d['remarks'] ?? null);
    }

    private function change(ClientMeeting $meeting, array $from, string $to, User $actor, ?string $remarks)
    {
        return DB::transaction(function () use ($meeting, $from, $to, $actor, $remarks) {
            $m = ClientMeeting::whereKey($meeting->id)->lockForUpdate()->first();
            if (!$m || !in_array($m->status, $from, true)) {
                return $this->refuse('This request was already decided. Reload the page.');
            }
            $was = $m->status;
            $m->update(['status' => $to, 'remarks' => $remarks, 'decided_by' => $actor->id, 'decided_at' => now()]);
            if ($to === 'Approved' || $was === 'Approved') {
                ClientMeetingService::rejudge($m->user_id, $m->date->toDateString());
            }
            Notify::users([$m->user], 'Client meeting ' . strtolower($to), $this->describe($m) . ($remarks ? " Remark: $remarks" : ''),
                'client_meeting.' . strtolower($to), null, $actor);

            return response()->json(['message' => 'Client meeting ' . strtolower($to) . '.', 'data' => $m]);
        });
    }

    private function overlaps(int $userId, string $date, string $start, ?string $end, array $statuses): bool
    {
        $dayEnd = UnapprovedLeaveService::DAY_END . ':00';

        return ClientMeeting::where('user_id', $userId)->whereDate('date', $date)->whereIn('status', $statuses)
            ->where('start_time', '<', $end ?? $dayEnd)->whereRaw('COALESCE(end_time, ?) > ?', [$dayEnd, $start])->exists();
    }

    private function describe(ClientMeeting $m): string
    {
        $t = fn ($v) => Carbon::parse($v)->format('g:i A');

        return "{$m->client_name}, {$m->date->format('d M Y')}, {$t($m->start_time)} to " . ($m->end_time ? $t($m->end_time) : 'end of day (not returning)') . '.';
    }

    private function refuse(string $message)
    {
        return response()->json(['message' => $message], 422);
    }
}
