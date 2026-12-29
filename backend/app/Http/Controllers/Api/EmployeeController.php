<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Concerns\ScopesToActorTeams;
use App\Http\Controllers\Controller;
use App\Models\User;
use App\Http\Requests\StoreEmployeeRequest;
use App\Http\Requests\UpdateEmployeeRequest;
use App\Http\Resources\EmployeeResource;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;

class EmployeeController extends Controller
{
    use ScopesToActorTeams;

    /**
     * Team Leads and HR reach these routes too, so stop them from touching Super Admin accounts or handing out
     * the Super Admin / HR roles. $adminOrHr = true also shuts out Team Leads (delete, password reset, enable/disable).
     */
    private function guardAccountChange(Request $request, ?User $target = null, ?string $newRole = null, bool $adminOrHr = false): void
    {
        $actor = $request->user();
        if ($actor->hasRole('Super Admin')) {
            return;
        }
        abort_if($adminOrHr && ! $actor->hasRole('HR'), 403, 'Only HR or the Super Admin can do this.');
        abort_if($target && $target->hasRole('Super Admin'), 403, 'Only a Super Admin can change a Super Admin account.');
        abort_if($newRole && in_array($newRole, ['Super Admin', 'HR'], true), 403, 'Only a Super Admin can give this role.');
    }

    private function ensureEmergencyContactColumn(): void
    {
        try {
            if (\Illuminate\Support\Facades\Schema::hasTable('users') && !\Illuminate\Support\Facades\Schema::hasColumn('users', 'is_emergency_contact')) {
                \Illuminate\Support\Facades\Schema::table('users', function (\Illuminate\Database\Schema\Blueprint $table) {
                    $table->boolean('is_emergency_contact')->default(false)->after('status')->index();
                });
            }
        } catch (\Throwable $e) {
            \Log::warning('Could not ensure is_emergency_contact column on users: ' . $e->getMessage());
        }
    }

    /**
     * Public avatar / profile photo serving endpoint.
     * Strictly restricted to profile-photos directory and image extensions only.
     */
    public function showPhoto($path)
    {
        $baseDir = realpath(storage_path('app/public'));
        if (!$baseDir) {
            abort(404);
        }

        // Clean user input
        $normalizedPath = ltrim(str_replace(['../', '..\\'], '', $path), '/\\');

        // Strictly allow only profile-photos directory (or visual avatar assets)
        if (!str_starts_with($normalizedPath, 'profile-photos/') && $normalizedPath !== 'profile-photos') {
            $normalizedPath = 'profile-photos/' . $normalizedPath;
        }

        $fullPath = realpath($baseDir . DIRECTORY_SEPARATOR . $normalizedPath);

        // Enforce that target file resides inside storage/app/public/profile-photos
        $photosDir = realpath(storage_path('app/public/profile-photos')) ?: $baseDir;
        if (!$fullPath || !str_starts_with($fullPath, $photosDir . DIRECTORY_SEPARATOR) || !is_file($fullPath)) {
            abort(404);
        }

        // Strictly whitelist image file extensions only for photos endpoint (NO pdf, doc, etc.)
        $extension = strtolower(pathinfo($fullPath, PATHINFO_EXTENSION));
        $allowedExtensions = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'svg'];
        if (!in_array($extension, $allowedExtensions, true)) {
            abort(403);
        }

        return response()->file($fullPath);
    }

    /**
     * Storage file serving endpoint with authentication and authorization.
     * Enforces authentication for sensitive directories (documents, receipts, chat attachments).
     */
    public function showStorageFile(Request $request, $path)
    {
        // Authenticate user via Sanctum (bearer token header, query token, or cookie)
        // Token-only auth (no session): this route also runs as a web route without cookie encryption or session.
        $user = null;
        {
            $token = $request->bearerToken() ?: (app()->isProduction() ? null : $request->query('token')) ?: $request->cookie('token');
            if ($token) {
                $accessToken = \Laravel\Sanctum\PersonalAccessToken::findToken($token);
                // Employee accounts only: a candidate token must never open staff files.
                if ($accessToken && $accessToken->tokenable instanceof User && (!$accessToken->expires_at || $accessToken->expires_at->isFuture())) {
                    $user = $accessToken->tokenable;
                }
            }
        }

        $baseDir = realpath(storage_path('app/public'));
        if (!$baseDir) {
            abort(404);
        }

        $normalizedPath = ltrim(str_replace(['../', '..\\'], '', $path), '/\\');
        $fullPath = realpath($baseDir . DIRECTORY_SEPARATOR . $normalizedPath);

        if (!$fullPath || !str_starts_with($fullPath, $baseDir . DIRECTORY_SEPARATOR) || !is_file($fullPath)) {
            abort(404);
        }

        $extension = strtolower(pathinfo($fullPath, PATHINFO_EXTENSION));
        // Apache no longer serves the private folders directly, so every attachment type the upload
        // forms accept (zip, video, ppt...) must open here. Refuse only anything that could run.
        $blockedExtensions = ['php', 'php3', 'php4', 'php5', 'php7', 'php8', 'phtml', 'pht', 'phar', 'cgi', 'pl', 'py', 'sh', 'exe', 'bat', 'cmd', 'htaccess'];
        if (in_array($extension, $blockedExtensions, true)) {
            abort(403);
        }

        // Authentication enforcement:
        // Any file outside public visual media directories (profile-photos, announcements, community)
        // or any non-image file (e.g. pdf, doc, txt) strictly requires an authenticated user.
        $isPublicMedia = preg_match('#^(profile-photos|announcements|community)/#', $normalizedPath)
            && in_array($extension, ['jpg', 'jpeg', 'png', 'webp', 'gif', 'svg'], true);

        if (!$user && !$isPublicMedia) {
            // A person clicking an e-mailed file link while signed out lands on the portal sign-in page.
            if ($request->acceptsHtml()) {
                return redirect()->away(rtrim(config('app.frontend_url'), '/') . '/login');
            }
            return response()->json(['message' => 'Unauthenticated.'], 401);
        }

        // Per-person checks for private records. Roles that already see everyone's items in the portal keep access.
        if ($user && !$this->mayOpenPrivateFile($user, $normalizedPath)) {
            abort(403);
        }

        // Chat attachments live under chat_attachments/{conversationId}/: only members of that chat
        // (and Super Admin, who has the audit view) may open them.
        if ($user && preg_match('#^chat_attachments/(\d+)/#', $normalizedPath, $m)
            && !$user->hasRole('Super Admin')
            && !\App\Models\ConversationParticipant::where('conversation_id', (int) $m[1])->where('user_id', $user->id)->exists()) {
            abort(403);
        }

        $headers = ['X-Content-Type-Options' => 'nosniff'];
        if ($extension === 'svg') {
            // An SVG opened directly could run script; sandbox it (still fine inside <img>).
            $headers['Content-Security-Policy'] = "default-src 'none'; style-src 'unsafe-inline'; sandbox";
        }

        if (in_array($extension, ['html', 'htm', 'xhtml', 'xml', 'js', 'mjs'], true)) {
            // Never render uploaded markup or script inside the portal's origin.
            $headers['Content-Disposition'] = 'attachment; filename="' . basename($fullPath) . '"';
        }

        return response()->file($fullPath, $headers);
    }

    /**
     * documents/*: the requester, or any role that is not plain Employee (the document list already works that way).
     * ta_receipts/*: the claimant, Super Admin, Admin, HR and Accounts.
     * Everything else: any signed-in user (unchanged).
     */
    private function mayOpenPrivateFile($user, string $path): bool
    {
        if ($user->hasRole('Super Admin')) {
            return true;
        }

        if (str_starts_with($path, 'documents/')) {
            if (!$user->hasRole('Employee')) {
                return true;
            }
            $ownerId = \Illuminate\Support\Facades\DB::table('document_uploads')
                ->join('document_requests', 'document_requests.id', '=', 'document_uploads.document_request_id')
                ->where('document_uploads.file_path', $path)
                ->value('document_requests.user_id');
            return $ownerId !== null && (int) $ownerId === (int) $user->id;
        }

        if (str_starts_with($path, 'ta_receipts/')) {
            if ($user->hasAnyRole(['Admin', 'HR', 'Accounts'])) {
                return true;
            }
            $like = '%/storage/' . str_replace(['%', '_'], ['\%', '\_'], $path);
            return \Illuminate\Support\Facades\DB::table('ta_requests')
                ->where('user_id', $user->id)
                ->where(function ($q) use ($like) {
                    $q->where('bill_link', 'like', $like)->orWhere('payment_receipt_link', 'like', $like);
                })->exists();
        }

        return true;
    }

    /** eSSL codes that punched but belong to no portal employee (Super Admin only, route-guarded). */
    public function biometricUnmatched()
    {
        $known = User::whereNotNull('employee_code')->pluck('employee_code')->all();
        $rows = \DB::table('biometric_events')
            ->select('employee_code', \DB::raw('count(*) as punches'), \DB::raw('min(local_punch_time) as first_punch'), \DB::raw('max(local_punch_time) as last_punch'))
            ->whereNotIn('employee_code', $known)
            ->groupBy('employee_code')->orderByDesc('last_punch')->get();
        return response()->json(['data' => $rows]);
    }

    public function index(Request $request)
    {
        $query = User::with(['team', 'roles']);

        if ($request->filled('search')) {
            $search = $request->search;
            $query->where(function ($q) use ($search) {
                $q->where('first_name', 'like', "%{$search}%")
                  ->orWhere('last_name', 'like', "%{$search}%")
                  ->orWhere('email', 'like', "%{$search}%")
                  ->orWhere('employee_code', 'like', "%{$search}%");
            });
        }

        if ($request->has('status')) {
            $query->where('status', $request->status);
        }

        if ($request->has('team_id')) {
            $query->where('team_id', $request->team_id);
        }

        if ($request->has('role')) {
            $query->role($request->role);
        }

        if ($request->filled('exclude_role')) {
            $query->whereDoesntHave('roles', fn ($r) => $r->where('name', $request->string('exclude_role')));
        }

        // Date added = created_at; imported records share one time, so the id decides between them
        match ($request->input('sort')) {
            'newest' => $query->orderByDesc('created_at')->orderByDesc('id'),
            'oldest' => $query->orderBy('created_at')->orderBy('id'),
            // department by department, people without one last
            'department' => $query->orderByRaw('team_id IS NULL')->orderBy(\App\Models\Team::select('name')->whereColumn('teams.id', 'users.team_id'))->orderBy('team_id')->orderBy('first_name')->orderBy('last_name')->orderBy('id'),
            'name_desc' => $query->orderByDesc('first_name')->orderByDesc('last_name')->orderByDesc('id'),
            default => $query->orderBy('first_name')->orderBy('last_name')->orderBy('id'),
        };

        $perPage = $request->input('per_page', 10);
        if ($perPage === 'all' || (int)$perPage === -1) {
            return EmployeeResource::collection($query->get());
        }

        return EmployeeResource::collection($query->paginate((int)$perPage));
    }

    public function store(StoreEmployeeRequest $request)
    {
        $this->guardAccountChange($request, null, $request->input('role'));
        $this->ensureEmergencyContactColumn();
        try {
            $data = $request->validated();

            if (array_key_exists('is_emergency_contact', $data)) {
                $data['is_emergency_contact'] = filter_var($data['is_emergency_contact'], FILTER_VALIDATE_BOOLEAN);
            }

            // Log non-sensitive request metadata
            \Log::info('Employee creation request', [
                'role' => $data['role'] ?? 'Employee',
                'team_id' => $data['team_id'] ?? null,
                'has_email' => !empty($data['email']),
            ]);

            // Ensure required fields have values
            if (empty($data['first_name'])) {
                return response()->json([
                    'message' => 'First name is required',
                    'error' => 'first_name_required'
                ], 422);
            }

            if (empty($data['email'])) {
                return response()->json([
                    'message' => 'Email is required',
                    'error' => 'email_required'
                ], 422);
            }

            // Provide default for last_name if empty (database doesn't allow null)
            if (empty($data['last_name'])) {
                $data['last_name'] = $data['first_name']; // Use first name as fallback
            }

            $data['password'] = Hash::make($data['password'] ?? \Illuminate\Support\Str::password(14));

            $role = $data['role'] ?? 'Employee';
            unset($data['role']);

            // Auto-calculate probation end date if not provided
            if (empty($data['probation_end_date']) && !empty($data['joining_date'])) {
                try {
                    $data['probation_end_date'] = \Carbon\Carbon::parse($data['joining_date'])->addMonths(6)->toDateString();
                } catch (\Exception $dateErr) {
                    \Log::error('Invalid joining date', ['date' => $data['joining_date'] ?? 'null']);
                    return response()->json([
                        'message' => 'Invalid joining date format',
                        'error' => 'invalid_joining_date'
                    ], 422);
                }
            }

            $user = User::create($data);
            $user->assignRole($role);

            // If employee is Team Lead and belongs to a team, update team's team_lead_id
            if ($role === 'Team Lead' && !empty($data['team_id'])) {
                \App\Models\Team::where('id', $data['team_id'])->update(['team_lead_id' => $user->id]);
            }

            // Create a zero leave balance record for the new employee
            \App\Models\LeaveBalance::firstOrCreate(
                ['user_id' => $user->id],
                [
                    'casual_leave_balance'       => 0,
                    'sick_leave_balance'         => 0,
                    'cl_carry_forward'           => 0,
                    'total_leaves_taken'         => 0,
                    'probation_leaves_allocated' => false
                ]
            );

            // If the employee is eligible for the current cycle (e.g. joined in the past), allocate active cycle leaves
            try {
                $engine = app(\App\Services\LeavePolicyEngine::class);
                $engine->ensureEmployeeAllocatedForCurrentCycle($user);
            } catch (\Exception $e) {
                \Log::warning("Failed to auto-allocate initial leaves for new employee {$user->id}", ['error' => $e->getMessage()]);
            }

            // Recover orphaned biometric events for this employee_code
            // (if events arrived before the employee was created in portal)
            if (!empty($user->employee_code)) {
                try {
                    $processor = app(\App\Services\BiometricProcessorService::class);
                    $processor->recoverOrphanedEventsForEmployeeCode($user->employee_code);
                } catch (\Exception $e) {
                    // Log but don't fail on orphaned event recovery
                    \Log::warning("Failed to recover orphaned events for {$user->employee_code}", ['error' => $e->getMessage()]);
                }
            }

            \Log::info('Employee created successfully', ['user_id' => $user->id, 'email' => $user->email]);

            return new EmployeeResource($user->load(['team', 'roles']));
        } catch (\Illuminate\Database\UniqueConstraintViolationException $e) {
            \Log::error('Unique constraint violation when creating employee', ['error' => $e->getMessage()]);
            return response()->json([
                'message' => 'Email or employee code already exists',
                'error' => 'duplicate_email_or_code'
            ], 422);
        } catch (\Illuminate\Database\QueryException $e) {
            \Log::error('Database error when creating employee', ['error' => $e->getMessage()]);
            return response()->json([
                'message' => 'Database error. Please check your input.',
                'error' => 'database_error'
            ], 500);
        } catch (\Exception $e) {
            \Log::error('Unexpected error when creating employee', ['error' => $e->getMessage(), 'file' => $e->getFile(), 'line' => $e->getLine()]);
            return response()->json([
                'message' => 'An unexpected error occurred: ' . $e->getMessage(),
                'error' => 'server_error'
            ], 500);
        }
    }

    public function show(Request $request, User $employee)
    {
        abort_unless($this->actorMaySeeUser($request->user(), $employee), 403, 'You can only view employees in your own team.');

        return new EmployeeResource($employee->load(['team', 'roles']));
    }

    public function publicProfile(User $employee)
    {
        $awards = \App\Models\Recognition::where('user_id', $employee->id)
            ->where('is_active', true)
            ->orderBy('created_at', 'desc')
            ->get(['id', 'title', 'description', 'icon', 'start_date', 'end_date', 'created_at']);

        // Calculate tenure at Intersmart from joining_date
        $joiningDate = $employee->joining_date ? \Carbon\Carbon::parse($employee->joining_date) : null;
        $tenureYears = null;
        $tenureText = null;

        if ($joiningDate) {
            $tenureYears = round($joiningDate->diffInDays(now()) / 365.25, 1);
            $diff = $joiningDate->diff(now());
            $parts = [];
            if ($diff->y > 0) {
                $parts[] = $diff->y . ' ' . ($diff->y === 1 ? 'Year' : 'Years');
            }
            if ($diff->m > 0) {
                $parts[] = $diff->m . ' ' . ($diff->m === 1 ? 'Month' : 'Months');
            }
            if (empty($parts)) {
                $parts[] = $diff->d . ' ' . ($diff->d === 1 ? 'Day' : 'Days');
            }
            $tenureText = implode(' ', $parts);
        }

        return response()->json([
            'data' => [
                'id' => $employee->id,
                'first_name' => $employee->first_name,
                'last_name' => $employee->last_name,
                'email' => $employee->email,
                'designation' => $employee->designation,
                'employee_code' => $employee->employee_code,
                'profile_photo_path' => $employee->profilePhotoUrl(),
                'team' => $employee->team->name ?? 'Unassigned',
                'joining_date' => $employee->joining_date,
                'tenure_years' => $tenureYears,
                'tenure_text' => $tenureText,
                'role' => $employee->primaryRoleName(),
                'contact_number' => $employee->contact_number,
                'blood_group' => $employee->blood_group,
                'status' => $employee->status,
                'awards' => $awards,
            ]
        ]);
    }

    public function update(UpdateEmployeeRequest $request, User $employee)
    {
        $this->ensureEmergencyContactColumn();
        $data = $request->validated();
        $role = $data['role'] ?? null;
        $this->guardAccountChange($request, $employee, $role);
        unset($data['role']);

        if (array_key_exists('is_emergency_contact', $data)) {
            $data['is_emergency_contact'] = filter_var($data['is_emergency_contact'], FILTER_VALIDATE_BOOLEAN);
        }

        // Treat empty strings as null (blank form fields)
        $data = array_map(fn($v) => ($v === '' ? null : $v), $data);

        // Explicitly nullable columns where null is a valid intentional state
        $explicitlyNullable = [
            'team_id',
            'personal_email',
            'alternate_contact_number',
            'official_number',
            'alternate_contact_name',
            'spouse_name',
            'spouse_occupation',
            'children_ages',
            'blood_group',
            'marital_status',
            'permanent_address',
            'current_address',
        ];

        // Strip nulls for non-nullable/core fields to prevent overwriting existing DB values with empty/null,
        // but preserve null for fields that are explicitly nullable when present in the request
        $data = array_filter($data, function ($value, $key) use ($explicitlyNullable, $request) {
            if (!is_null($value)) {
                return true;
            }
            return in_array($key, $explicitlyNullable, true) && (
                $request->has($key) || array_key_exists($key, $request->all())
            );
        }, ARRAY_FILTER_USE_BOTH);

        // Ensure team_id is explicitly handled if present in request payload
        if (array_key_exists('team_id', $request->all())) {
            $rawTeamId = $request->input('team_id');
            if ($rawTeamId === 'none' || $rawTeamId === '' || is_null($rawTeamId) || $rawTeamId === 0 || $rawTeamId === '0') {
                $data['team_id'] = null;
            } else {
                $data['team_id'] = (int) $rawTeamId;
            }
        }

        // Check if employee_code is being updated
        $employeeCodeChanged = isset($data['employee_code']) && $data['employee_code'] !== $employee->employee_code;
        $newEmployeeCode = $employeeCodeChanged ? $data['employee_code'] : null;

        $oldTeamId = $employee->team_id;
        $employee->update($data);

        // If employee's team changed or was removed, and they were previously leading that team,
        // clear team_lead_id for the old team
        if (array_key_exists('team_id', $data) && $oldTeamId && (int)$oldTeamId !== (int)($data['team_id'] ?? 0)) {
            \App\Models\Team::where('id', $oldTeamId)
                ->where('team_lead_id', $employee->id)
                ->update(['team_lead_id' => null]);
        }

        if ($role) {
            $employee->syncRoles([$role]);

            // If employee is Team Lead and belongs to a team, update team's team_lead_id
            if ($role === 'Team Lead' && !empty($employee->team_id)) {
                \App\Models\Team::where('id', $employee->team_id)->update(['team_lead_id' => $employee->id]);
            } elseif ($role !== 'Team Lead') {
                // If role is no longer Team Lead, remove from teams that had them as lead
                \App\Models\Team::where('team_lead_id', $employee->id)->update(['team_lead_id' => null]);
            }
        }

        // Recover orphaned biometric events if employee_code was changed
        if ($employeeCodeChanged && !empty($newEmployeeCode)) {
            $processor = app(\App\Services\BiometricProcessorService::class);
            $processor->recoverOrphanedEventsForEmployeeCode($newEmployeeCode);
        }

        \Log::info("Employee updated successfully", [
            'employee_id' => $employee->id,
            'team_id' => $employee->team_id,
            'role' => $role
        ]);

        return new EmployeeResource($employee->unsetRelation('team')->load(['team', 'roles']));
    }

    public function destroy(Request $request, User $employee)
    {
        $this->guardAccountChange($request, $employee, null, true);
        abort_if($request->user()->id === $employee->id, 422, 'You cannot delete your own account.');
        // For actual production, consider soft deletes if there are related records
        $employee->delete();
        return response()->json(['message' => 'Employee deleted successfully.']);
    }

    public function updatePassword(Request $request, User $employee)
    {
        // Only an admin can set another person's password; there is no self-service reset by design.
        abort_unless($request->user()->hasAnyRole(['Super Admin', 'Admin']), 403, 'Only an admin can reset a password.');
        $request->validate([
            'password' => 'required|string|min:10|confirmed'
        ]);

        $employee->update([
            'password' => Hash::make($request->password)
        ]);

        return response()->json(['message' => 'Password updated successfully.']);
    }

    public function updatePhoto(Request $request, User $employee)
    {
        $this->guardAccountChange($request, $employee);
        $request->validate([
            'photo' => 'required|image|mimes:jpeg,png,jpg,gif|max:2048'
        ]);

        $supabaseUrl = config('services.supabase.url');
        $serviceKey  = config('services.supabase.service_key');
        $bucket      = config('services.supabase.storage_bucket');

        if ($supabaseUrl && $serviceKey && $bucket) {
            // Delete old photo from Supabase Storage
            if ($employee->profile_photo_path) {
                $oldPath = str_replace('\\', '/', $employee->profile_photo_path);
                Http::withHeaders(['Authorization' => 'Bearer ' . $serviceKey])
                    ->delete("{$supabaseUrl}/storage/v1/object/{$bucket}/{$oldPath}");
            }

            $ext      = $request->file('photo')->getClientOriginalExtension();
            $fileName = 'profile-photos/' . uniqid() . '.' . $ext;
            $mime     = $request->file('photo')->getMimeType();
            $contents = file_get_contents($request->file('photo')->getRealPath());

            $res = Http::withHeaders([
                'Authorization' => 'Bearer ' . $serviceKey,
                'Content-Type'  => $mime,
                'x-upsert'      => 'true',
            ])->withBody($contents, $mime)
              ->post("{$supabaseUrl}/storage/v1/object/{$bucket}/{$fileName}");

            if (!$res->successful()) {
                return response()->json(['message' => 'Failed to upload photo to storage: ' . $res->body()], 500);
            }

            $employee->update(['profile_photo_path' => $fileName]);

            return response()->json([
                'message'           => 'Photo updated successfully.',
                'profile_photo_path' => $employee->profilePhotoUrl(),
            ]);
        }

        // Local dev fallback â€” store on public disk
        if ($employee->profile_photo_path) {
            Storage::disk('public')->delete($employee->profile_photo_path);
        }

        $path = $request->file('photo')->store('profile-photos', 'public');
        $employee->update(['profile_photo_path' => $path]);

        return response()->json([
            'message'           => 'Photo updated successfully.',
            'profile_photo_path' => $employee->profilePhotoUrl(),
        ]);
    }

    public function updatePhotoUrl(Request $request, User $employee)
    {
        $this->guardAccountChange($request, $employee);
        $request->validate([
            'photo_url' => 'required|url|max:1000',
        ]);

        $employee->update(['profile_photo_path' => $request->photo_url]);

        return response()->json([
            'message'            => 'Photo URL saved successfully.',
            'profile_photo_path' => $employee->profilePhotoUrl(),
        ]);
    }

    public function updateStatus(Request $request, User $employee)
    {
        $this->guardAccountChange($request, $employee, null, true);
        $request->validate([
            'status' => 'required|in:Active,Disabled,Resigned,Terminated'
        ]);
        abort_if($request->user()->id === $employee->id && $request->status !== 'Active', 422, 'You cannot change your own account status.');

        $employee->update(['status' => $request->status]);

        // Anyone not Active is signed out everywhere. Their tasks are not touched: the task list
        // shows tasks of Resigned/Terminated people under "Old Employees' Tasks" with their name.
        if ($request->status !== 'Active') {
            $employee->tokens()->delete();
        }

        return response()->json([
            'message' => 'Status updated successfully.',
            'status' => $employee->status
        ]);
    }

    public function sampleCSV()
    {
        $headers = [
            'first_name' => 'John',
            'last_name' => 'Doe',
            'email' => 'john.doe@intersmart.in',
            'personal_email' => 'john.doe@gmail.com',
            'employee_code' => 'EMP001',
            'designation' => 'Software Engineer',
            'team_id' => '1',
            'joining_date' => '2024-01-15',
            'dob' => '1990-05-20',
            'gender' => 'Male',
            'blood_group' => 'O+',
            'marital_status' => 'Single',
            'official_number' => '9876543209',
            'contact_number' => '9876543210',
            'alternate_contact_name' => 'Mary Doe',
            'alternate_contact_number' => '9876543211',
            'permanent_address' => '123 Main St, City',
            'current_address' => '456 Work St, City',
            'password' => '',
            'role' => 'Employee'
        ];

        $filename = 'employee-import-sample-' . date('Y-m-d') . '.csv';
        $handle = fopen('php://memory', 'r+');

        // Write header
        fputcsv($handle, array_keys($headers));
        // Write sample row
        fputcsv($handle, array_values($headers));

        rewind($handle);
        $csv = stream_get_contents($handle);
        fclose($handle);

        return response($csv)
            ->header('Content-Type', 'text/csv')
            ->header('Content-Disposition', "attachment; filename=$filename");
    }

    /** YYYY-MM-DD from the formats Excel saves here (YYYY-MM-DD, DD-MM-YYYY, DD/MM/YYYY). False when it is not a real date. */
    private function convertDateFormat(string $value): string|false|null
    {
        if ($value === '') {
            return null;
        }
        if (preg_match('/^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})$/', $value, $m)) {
            [, $year, $month, $day] = $m;
        } elseif (preg_match('/^(\d{1,2})[-\/](\d{1,2})[-\/](\d{4})$/', $value, $m)) {
            [, $day, $month, $year] = $m;
        } else {
            return false;
        }

        return checkdate((int) $month, (int) $day, (int) $year) ? sprintf('%04d-%02d-%02d', $year, $month, $day) : false;
    }

    /** Rows of an uploaded CSV, keyed by line position. Handles Excel's BOM, non-UTF-8 text, ";" files and line breaks inside quotes. */
    private function readCsv(string $path): array
    {
        $text = file_get_contents($path);
        if (! mb_check_encoding($text, 'UTF-8')) {
            $text = mb_convert_encoding($text, 'UTF-8', 'Windows-1252');
        }
        $text = preg_replace('/^\xEF\xBB\xBF/', '', $text);
        $firstLine = strtok($text, "\r\n") ?: '';
        $separator = substr_count($firstLine, ';') > substr_count($firstLine, ',') ? ';' : ',';

        $handle = fopen('php://temp', 'r+');
        fwrite($handle, $text);
        rewind($handle);
        $rows = [];
        while (($row = fgetcsv($handle, null, $separator)) !== false) {
            $rows[] = array_map(fn ($v) => trim((string) $v), $row);
        }
        fclose($handle);

        return $rows;
    }

    /** Each row stands alone: a bad one is reported and skipped, the others are imported. */
    public function importCSV(Request $request)
    {
        $this->guardAccountChange($request, null, null, true);
        $request->validate(
            ['file' => 'required|file|mimes:csv,txt|max:5120'],
            ['file.mimes' => 'Please upload a CSV file. In Excel, use Save As and choose "CSV UTF-8".', 'file.max' => 'The file is larger than 5 MB.']
        );

        $rows = $this->readCsv($request->file('file')->getRealPath());
        $headers = array_map(fn ($h) => preg_replace('/\s+/', '_', strtolower($h)), array_shift($rows) ?? []);
        if (array_diff(['first_name', 'email'], $headers)) {
            return response()->json(['message' => 'The first row must hold the column names, including first_name and email. Download the sample file to see the layout.'], 422);
        }

        $rules = array_merge((new StoreEmployeeRequest())->rules(), ['employee_code' => ['nullable', 'string', 'max:50', 'unique:users,employee_code']]);
        $messages = [
            'email.unique' => 'This email already belongs to an employee.',
            'employee_code.unique' => 'This employee code already belongs to an employee.',
            'team_id.exists' => 'There is no department with this team_id.',
            'role.exists' => 'There is no role with this name.',
        ];
        $imported = [];
        $errors = [];

        foreach ($rows as $index => $row) {
            if (implode('', $row) === '') {
                continue;
            }
            while (count($row) > count($headers) && end($row) === '') {
                array_pop($row);
            }
            $cells = array_combine($headers, array_pad(array_slice($row, 0, count($headers)), count($headers), ''));
            $name = trim($cells['first_name'] . ' ' . ($cells['last_name'] ?? ''));
            $fail = function (string $why) use (&$errors, $index, $name) {
                $errors[] = 'Row ' . ($index + 2) . ($name !== '' ? " ({$name})" : '') . ": {$why}";
            };

            if (count($row) > count($headers)) {
                $fail('has more columns than the first row. Put text that contains a comma, such as an address, in double quotes.');
                continue;
            }

            $data = array_map(fn ($v) => $v === '' ? null : $v, array_intersect_key($cells, $rules));
            foreach (['joining_date', 'dob'] as $field) {
                $data[$field] = $this->convertDateFormat($cells[$field] ?? '');
                if ($data[$field] === false) {
                    $fail("{$field} \"{$cells[$field]}\" is not a date. Use YYYY-MM-DD.");
                    continue 2;
                }
            }
            $data['gender'] = isset($data['gender']) ? ucfirst(strtolower($data['gender'])) : null;
            $data['role'] ??= 'Employee';
            unset($data['is_emergency_contact']);

            $check = \Illuminate\Support\Facades\Validator::make($data, $rules, $messages);
            if ($check->fails()) {
                $fail(implode(' ', $check->errors()->all()));
                continue;
            }

            $role = $data['role'];
            if (in_array($role, ['Super Admin', 'HR'], true) && ! $request->user()->hasRole('Super Admin')) {
                $role = 'Employee'; // only a Super Admin can hand out these roles
            }
            unset($data['role']);
            $data['last_name'] ??= $data['first_name'];
            $data['password'] = Hash::make($data['password'] ?? \Illuminate\Support\Str::password(14));
            $data['status'] = 'Active';

            try {
                $user = \Illuminate\Support\Facades\DB::transaction(function () use ($data, $role) {
                    $user = User::create($data);
                    $user->assignRole($role);
                    \App\Models\LeaveBalance::firstOrCreate(['user_id' => $user->id], [
                        'casual_leave_balance' => 0,
                        'sick_leave_balance' => 0,
                        'cl_carry_forward' => 0,
                        'total_leaves_taken' => 0,
                        'probation_leaves_allocated' => false,
                    ]);

                    return $user;
                });
                $imported[] = [
                    'id' => $user->id,
                    'name' => trim("{$user->first_name} {$user->last_name}"),
                    'email' => $user->email,
                    'employee_code' => $user->employee_code,
                    'designation' => $user->designation,
                    'role' => $role,
                ];
            } catch (\Throwable $e) {
                \Log::error('Employee import row failed', ['row' => $index + 2, 'error' => $e->getMessage()]);
                $fail('could not be saved. Please check the values in this row.');
            }
        }

        $results = ['imported' => count($imported), 'failed' => count($errors), 'employees' => $imported, 'errors' => $errors];

        return response()->json([
            'status' => 'success',
            'message' => "Imported {$results['imported']} employees, {$results['failed']} failed",
            'results' => $results,
        ], $errors ? 207 : 200);
    }

    /**
     * Search employee directory for all authenticated users (ID Card search).
     */
    public function searchDirectory(Request $request)
    {
        $search = trim($request->input('search', ''));
        $query = User::select([
            'id', 'first_name', 'last_name', 'email', 'employee_code',
            'designation', 'profile_photo_path', 'team_id', 'status', 'joining_date'
        ])->with(['team:id,name', 'roles:id,name']);

        if (!empty($search)) {
            $query->where(function ($q) use ($search) {
                $q->where('first_name', 'like', "%{$search}%")
                  ->orWhere('last_name', 'like', "%{$search}%")
                  ->orWhere('email', 'like', "%{$search}%")
                  ->orWhere('employee_code', 'like', "%{$search}%")
                  ->orWhere('designation', 'like', "%{$search}%");
            });
        }

        $employees = $query->orderBy('first_name')->limit(20)->get();

        return response()->json([
            'success' => true,
            'data' => [
                'data' => $employees->map(function ($emp) {
                    return [
                        'id' => $emp->id,
                        'first_name' => $emp->first_name,
                        'last_name' => $emp->last_name,
                        'name' => trim($emp->first_name . ' ' . ($emp->last_name ?? '')),
                        'email' => $emp->email,
                        'employee_code' => $emp->employee_code,
                        'designation' => $emp->designation,
                        'profile_photo_path' => $emp->profilePhotoUrl(),
                        'team' => $emp->team ? $emp->team->name : null,
                        'role' => $emp->primaryRoleName(),
                        'joining_date' => $emp->joining_date,
                    ];
                })
            ]
        ]);
    }
}

