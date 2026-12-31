<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Requests\LoginRequest;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;
use App\Models\User;
use App\Services\Email\EmailService;

class AuthController extends Controller
{
    public function login(LoginRequest $request)
    {
        // Lockout: 8 wrong passwords for this email from this address locks it for 15 minutes.
        $lockKey = 'login-fail:' . strtolower($request->email) . '|' . $request->ip();
        if (RateLimiter::tooManyAttempts($lockKey, 8)) {
            return response()->json([
                'message' => 'Too many failed attempts. Try again in ' . ceil(RateLimiter::availableIn($lockKey) / 60) . ' minute(s).'
            ], 429);
        }

        $user = User::whereRaw('LOWER(email) = ?', [strtolower($request->email)])->first();

        // Not an employee: maybe a candidate (shortlisted / selected interviewee) who has not joined yet.
        if (!$user) {
            $candidate = \App\Models\Candidate::where('email', strtolower($request->email))->where('stage', '!=', 'Joined')->first();
            if ($candidate && Hash::check($request->password, $candidate->password)) {
                RateLimiter::clear($lockKey);
                $candidate->tokens()->orderByDesc('id')->skip(4)->take(100)->get()->each->delete();

                return response()->json([
                    'message' => 'Logged in successfully',
                    'token' => $candidate->createToken('candidate_token')->plainTextToken,
                    'user' => [
                        'id' => $candidate->id,
                        'first_name' => $candidate->first_name,
                        'last_name' => $candidate->last_name,
                        'email' => $candidate->email,
                        'role' => 'Candidate',
                        'permissions' => [],
                    ],
                ]);
            }
        }

        if (!$user || !Hash::check($request->password, $user->password)) {
            RateLimiter::hit($lockKey, 900);
            return response()->json([
                'message' => 'Invalid credentials'
            ], 401);
        }
        RateLimiter::clear($lockKey);

        if ($user->status !== 'Active') {
            return response()->json([
                'message' => 'Account is inactive or disabled'
            ], 403);
        }

        // Return user with roles and permissions
        $user->load('roles', 'permissions', 'team');
        
        $token = $user->createToken('auth_token')->plainTextToken;

        // Keep each person's 5 most recently used sessions; older tokens would otherwise pile up forever (audit M-02).
        // By last use, not by age: a session someone is working in must not be dropped for idle newer ones.
        $keep = $user->tokens()->orderByRaw('COALESCE(last_used_at, created_at) DESC')->orderByDesc('id')->limit(5)->pluck('id');
        $user->tokens()->whereNotIn('id', $keep)->delete();

        return response()->json([
            'message' => 'Logged in successfully',
            'token' => $token,
            'user' => [
                'id' => $user->id,
                'first_name' => $user->first_name,
                'last_name' => $user->last_name,
                'email' => $user->email,
                'designation' => $user->designation,
                'employee_code' => $user->employee_code,
                'team' => $user->team->name ?? 'Unassigned',
                'team_id' => $user->team_id,
                'team_name' => $user->team->name ?? null,
                'phone' => $user->phone,
                'emergency_contact' => $user->emergency_contact,
                'address' => $user->address,
                'city' => $user->city,
                'state' => $user->state,
                'zip' => $user->zip,
                'role' => $user->primaryRoleName(),
                'permissions' => $user->getAllPermissions()->pluck('name'),
                'profile_photo_path' => $user->profilePhotoUrl(),
                'is_secondary_lead' => (bool) $user->secondaryTeamIds(),
                'is_approver' => \App\Services\ApprovalRoutingService::isUserAnyApprover($user),
                'ui_sounds_off' => (bool) $user->ui_sounds_off,
                'ui_theme' => $user->ui_theme,
            ]
        ]);
    }

    public function me(Request $request)
    {
        $user = $request->user();
        $user->load('roles', 'permissions', 'team');

        return response()->json([
            'user' => [
                'id' => $user->id,
                'first_name' => $user->first_name,
                'last_name' => $user->last_name,
                'email' => $user->email,
                'designation' => $user->designation,
                'employee_code' => $user->employee_code,
                'team' => $user->team->name ?? 'Unassigned',
                'team_id' => $user->team_id,
                'team_name' => $user->team->name ?? null,
                'phone' => $user->phone,
                'emergency_contact' => $user->emergency_contact,
                'address' => $user->address,
                'city' => $user->city,
                'state' => $user->state,
                'zip' => $user->zip,
                'role' => $user->primaryRoleName(),
                'permissions' => $user->getAllPermissions()->pluck('name'),
                'profile_photo_path' => $user->profilePhotoUrl(),
                'is_secondary_lead' => (bool) $user->secondaryTeamIds(),
                'is_approver' => \App\Services\ApprovalRoutingService::isUserAnyApprover($user),
                'ui_sounds_off' => (bool) $user->ui_sounds_off,
                'ui_theme' => $user->ui_theme,
            ]
        ]);
    }

    /** The signed-in user's own UI preferences (only their own row is ever touched). */
    public function updatePreferences(Request $request)
    {
        $data = $request->validate([
            'ui_sounds_off' => 'sometimes|boolean',
            // null = follow the company theme
            'ui_theme' => 'sometimes|nullable|string|in:' . CustomizationController::THEMES,
        ]);
        if (!$data) {
            return response()->json(['message' => 'Nothing to save.'], 422);
        }

        $user = $request->user();
        $user->forceFill($data)->save();

        return response()->json(['ui_sounds_off' => (bool) $user->ui_sounds_off, 'ui_theme' => $user->ui_theme]);
    }

    public function logout(Request $request)
    {
        $request->user()->currentAccessToken()->delete();

        return response()->json([
            'message' => 'Logged out successfully'
        ]);
    }
}
