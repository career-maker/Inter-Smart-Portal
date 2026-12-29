<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Requests\StoreEmployeeRequest;
use App\Models\Candidate;
use App\Models\User;
use App\Notifications\CandidateNotification;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\Rule;

/**
 * Candidates: Super Admin creates them (same fields as an employee plus the applied post),
 * moves them Shortlisted / Rejected / Selected, fills and sends an offer letter, and marks
 * "Start working" after the candidate accepts; that creates the real employee account.
 */
class CandidateController extends Controller
{
    /** Employee form fields kept on the candidate and used to create the employee later. */
    private const PROFILE_FIELDS = [
        'employee_code', 'personal_email', 'contact_number', 'alternate_contact_number', 'designation',
        'joining_date', 'dob', 'gender', 'blood_group', 'marital_status', 'permanent_address',
        'official_number', 'alternate_contact_name', 'spouse_name', 'spouse_occupation', 'children_ages', 'current_address', 'team_id', 'role', 'is_emergency_contact',
    ];

    private const OFFER_RULES = [
        'position' => 'required|string|max:150',
        'department' => 'nullable|string|max:150',
        'joining_date' => 'required|date',
        'annual_ctc' => 'required|numeric|min:0',
        'monthly_gross' => 'nullable|numeric|min:0',
        'probation_months' => 'nullable|integer|min:0|max:24',
        'work_location' => 'nullable|string|max:255',
        'reporting_to' => 'nullable|string|max:150',
        'working_hours' => 'nullable|string|max:150',
        'offer_valid_until' => 'nullable|date',
        'additional_terms' => 'nullable|string|max:5000',
        'signatory_name' => 'required|string|max:150',
        'signatory_designation' => 'required|string|max:150',
    ];

    // ── Super Admin ─────────────────────────────────────────────────────────

    public function index(Request $request): JsonResponse
    {
        $this->superAdminOnly($request);
        $rows = Candidate::where('stage', '!=', 'Joined')->orderByDesc('id')->get();

        return response()->json(['data' => $rows->map(fn ($c) => $this->present($c))]);
    }

    public function show(Request $request, Candidate $candidate): JsonResponse
    {
        $this->superAdminOnly($request);

        return response()->json(['data' => $this->present($candidate)]);
    }

    public function store(Request $request): JsonResponse
    {
        $this->superAdminOnly($request);
        $data = $this->validateProfile($request, null);
        $candidate = Candidate::create([
            'first_name' => $data['first_name'],
            'last_name' => $data['last_name'] ?? null,
            'email' => strtolower($data['email']),
            'password' => Hash::make($data['password']),
            'applied_role' => $data['applied_role'],
            'stage' => 'Shortlisted',
            'profile' => array_intersect_key($data, array_flip(self::PROFILE_FIELDS)),
            'created_by' => $request->user()->id,
        ]);

        return response()->json(['data' => $this->present($candidate), 'message' => 'Candidate created.'], 201);
    }

    public function update(Request $request, Candidate $candidate): JsonResponse
    {
        $this->superAdminOnly($request);
        abort_if($candidate->stage === 'Joined', 422, 'This candidate is already an employee.');
        $data = $this->validateProfile($request, $candidate);
        $candidate->fill([
            'first_name' => $data['first_name'],
            'last_name' => $data['last_name'] ?? null,
            'email' => strtolower($data['email']),
            'applied_role' => $data['applied_role'],
            'profile' => array_intersect_key($data, array_flip(self::PROFILE_FIELDS)),
        ]);
        if (!empty($data['password'])) {
            $candidate->password = Hash::make($data['password']);
        }
        $candidate->save();

        return response()->json(['data' => $this->present($candidate), 'message' => 'Candidate saved.']);
    }

    public function destroy(Request $request, Candidate $candidate): JsonResponse
    {
        $this->superAdminOnly($request);
        abort_if($candidate->stage === 'Joined', 422, 'This candidate is already an employee.');
        $candidate->tokens()->delete();
        $candidate->delete();

        return response()->json(['message' => 'Candidate deleted.']);
    }

    /** Shortlisted, Rejected or Selected. Not after the offer has been sent and answered with yes. */
    public function setStage(Request $request, Candidate $candidate): JsonResponse
    {
        $this->superAdminOnly($request);
        $data = $request->validate(['stage' => 'required|in:Shortlisted,Rejected,Selected']);
        abort_if(in_array($candidate->stage, ['Offer Accepted', 'Joined'], true), 422, 'The candidate has already accepted the offer.');
        $candidate->stage = $data['stage'];
        if ($data['stage'] !== 'Selected') {
            // Moving away from Selected withdraws any sent offer.
            $candidate->offer_sent_at = null;
        }
        $candidate->save();

        return response()->json(['data' => $this->present($candidate), 'message' => "Status changed to {$data['stage']}."]);
    }

    /** Save the offer letter details (does not send it). */
    public function saveOffer(Request $request, Candidate $candidate): JsonResponse
    {
        $this->superAdminOnly($request);
        abort_unless(in_array($candidate->stage, ['Selected', 'Offer Sent', 'Offer Declined'], true), 422, 'Mark the candidate as Selected first.');
        $candidate->offer = $request->validate(self::OFFER_RULES);
        $candidate->save();

        return response()->json(['data' => $this->present($candidate), 'message' => 'Offer letter saved. Click Send offer letter when ready.']);
    }

    public function sendOffer(Request $request, Candidate $candidate): JsonResponse
    {
        $this->superAdminOnly($request);
        abort_unless(in_array($candidate->stage, ['Selected', 'Offer Sent', 'Offer Declined'], true), 422, 'Mark the candidate as Selected first.');
        abort_if(empty($candidate->offer), 422, 'Fill in the offer letter first.');
        $candidate->fill(['stage' => 'Offer Sent', 'offer_sent_at' => now(), 'responded_at' => null, 'decline_reason' => null])->save();

        return response()->json(['data' => $this->present($candidate), 'message' => 'Offer letter sent. The candidate sees it when they sign in.']);
    }

    /** Create the employee account from the candidate and move them to the employee list. */
    public function startWorking(Request $request, Candidate $candidate): JsonResponse
    {
        $this->superAdminOnly($request);
        abort_unless($candidate->stage === 'Offer Accepted', 422, 'The candidate has not accepted the offer yet.');

        $profile = $candidate->profile ?? [];
        $offer = $candidate->offer ?? [];
        $payload = array_merge($profile, [
            'first_name' => $candidate->first_name,
            'last_name' => $candidate->last_name,
            'email' => $candidate->email,
            'designation' => ($profile['designation'] ?? null) ?: ($offer['position'] ?? $candidate->applied_role),
            'joining_date' => $offer['joining_date'] ?? ($profile['joining_date'] ?? now()->toDateString()),
            'role' => ($profile['role'] ?? null) ?: 'Employee',
        ]);

        // Same creation path as Employees > Add (role, leave balance, leave allocation, biometric recovery).
        $form = StoreEmployeeRequest::create('/api/employees', 'POST', $payload);
        $form->setContainer(app())->setRedirector(app('redirect'));
        $form->setUserResolver(fn () => $request->user());
        $form->validateResolved();

        return DB::transaction(function () use ($form, $candidate) {
            $result = app(EmployeeController::class)->store($form);
            $user = User::where('email', $candidate->email)->first();
            if (!$user) {
                $status = $result instanceof JsonResponse ? $result->getStatusCode() : 500;

                return $result instanceof JsonResponse ? $result : response()->json(['message' => 'Could not create the employee.'], $status);
            }
            // Keep the password the candidate already uses.
            $user->forceFill(['password' => $candidate->password])->save();
            $candidate->tokens()->delete();
            $candidate->fill(['stage' => 'Joined', 'user_id' => $user->id])->save();

            return response()->json(['message' => "{$candidate->fullName()} is now an employee.", 'user_id' => $user->id]);
        });
    }

    // ── Candidate portal (candidate token) ─────────────────────────────────

    public function portal(Request $request): JsonResponse
    {
        $c = $this->candidateOnly($request);
        $showOffer = in_array($c->stage, ['Offer Sent', 'Offer Accepted', 'Offer Declined'], true);

        return response()->json([
            'name' => $c->fullName(),
            'first_name' => $c->first_name,
            'applied_role' => $c->applied_role,
            // Rejected and not-yet-decided candidates both see "under process".
            'stage' => match ($c->stage) {
                'Selected' => 'Selected',
                'Offer Sent', 'Offer Accepted', 'Offer Declined' => $c->stage,
                default => 'Under Process',
            },
            'offer' => $showOffer ? $c->offer : null,
            'offer_sent_at' => $showOffer ? $c->offer_sent_at : null,
            'responded_at' => $c->responded_at,
            'decline_reason' => $c->decline_reason,
        ]);
    }

    public function respond(Request $request): JsonResponse
    {
        $c = $this->candidateOnly($request);
        abort_unless($c->stage === 'Offer Sent', 422, 'There is no offer waiting for your answer.');
        $data = $request->validate([
            'decision' => 'required|in:accept,decline',
            'reason' => 'required_if:decision,decline|nullable|string|max:2000',
        ]);
        $accepted = $data['decision'] === 'accept';
        $c->fill([
            'stage' => $accepted ? 'Offer Accepted' : 'Offer Declined',
            'responded_at' => now(),
            'decline_reason' => $accepted ? null : $data['reason'],
        ])->save();

        $title = $accepted ? 'Offer accepted' : 'Offer declined';
        $message = $accepted
            ? "{$c->fullName()} accepted the offer for {$c->applied_role}."
            : "{$c->fullName()} declined the offer for {$c->applied_role}. Reason: {$data['reason']}";
        User::whereHas('roles', fn ($q) => $q->where('name', 'Super Admin'))->where('status', 'Active')->get()
            ->each(fn ($admin) => $admin->notify(new CandidateNotification($title, $message, $c->id)));

        return response()->json(['message' => $accepted ? 'Thank you. You have accepted the offer.' : 'Your answer has been sent.']);
    }

    // ── Helpers ─────────────────────────────────────────────────────────────

    private function superAdminOnly(Request $request): void
    {
        $u = $request->user();
        abort_unless($u instanceof User && $u->hasRole('Super Admin'), 403, 'Super Admin only.');
    }

    private function candidateOnly(Request $request): Candidate
    {
        $c = $request->user();
        abort_unless($c instanceof Candidate, 403, 'Candidates only.');

        return $c;
    }

    /** Same rules as creating an employee, plus the applied post; email must be free among users and candidates. */
    private function validateProfile(Request $request, ?Candidate $candidate): array
    {
        $rules = (new StoreEmployeeRequest())->rules();
        unset($rules['employee_code']);
        $rules['employee_code'] = ['nullable', 'string', 'max:50', function ($attr, $value, $fail) {
            if ($value && User::where('employee_code', $value)->exists()) {
                $fail('The employee code has already been taken.');
            }
        }];
        $rules['email'] = ['required', 'email', 'unique:users,email', Rule::unique('candidates', 'email')->ignore($candidate?->id)];
        $rules['password'] = [$candidate ? 'nullable' : 'required', 'string', 'min:10'];
        $rules['applied_role'] = ['required', 'string', 'max:150'];
        $rules['role'] = ['nullable', 'in:Employee,Team Lead'];

        $input = collect($request->all())->map(fn ($v) => $v === '' ? null : $v)->all();
        if (($input['team_id'] ?? null) === 'none') {
            $input['team_id'] = null;
        }

        return validator($input, $rules)->validate();
    }

    private function present(Candidate $c): array
    {
        return [
            'id' => $c->id,
            'first_name' => $c->first_name,
            'last_name' => $c->last_name,
            'name' => $c->fullName(),
            'email' => $c->email,
            'applied_role' => $c->applied_role,
            'stage' => $c->stage,
            'profile' => $c->profile ?? [],
            'offer' => $c->offer,
            'offer_sent_at' => $c->offer_sent_at,
            'responded_at' => $c->responded_at,
            'decline_reason' => $c->decline_reason,
            'created_at' => $c->created_at,
        ];
    }
}
