<?php

namespace Tests\Feature;

use App\Models\Candidate;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Spatie\Permission\Models\Role;
use Tests\TestCase;

/** Candidate journey: created by Super Admin, signs in, gets an offer, accepts, becomes an employee. */
class CandidateFlowTest extends TestCase
{
    use RefreshDatabase;

    /** Each request signs in afresh: the test app would otherwise keep the first token's user. */
    public function call($method, $uri, $parameters = [], $cookies = [], $files = [], $server = [], $content = null)
    {
        $this->app['auth']->forgetGuards();

        return parent::call($method, $uri, $parameters, $cookies, $files, $server, $content);
    }

    public function test_candidate_flow_from_shortlist_to_employee(): void
    {
        foreach (['Super Admin', 'Employee', 'Team Lead'] as $r) {
            Role::findOrCreate($r, 'web');
        }
        $admin = User::factory()->create(['status' => 'Active']);
        $admin->assignRole('Super Admin');
        $adminToken = $admin->createToken('t')->plainTextToken;
        $asAdmin = ['Authorization' => "Bearer {$adminToken}"];

        // Create
        $id = $this->postJson('/api/candidates', [
            'first_name' => 'Asha', 'last_name' => 'Nair', 'email' => 'asha.candidate@example.com',
            'password' => 'secret-pass-1', 'applied_role' => 'QA Engineer', 'employee_code' => 'CAND001',
        ], $asAdmin)->assertCreated()->json('data.id');

        // Candidate signs in and only reaches the portal
        $login = $this->postJson('/api/login', ['email' => 'asha.candidate@example.com', 'password' => 'secret-pass-1'])->assertOk();
        $this->assertSame('Candidate', $login->json('user.role'));
        $asCandidate = ['Authorization' => 'Bearer ' . $login->json('token')];
        $this->getJson('/api/candidate-portal', $asCandidate)->assertOk()->assertJsonPath('stage', 'Under Process');
        $this->getJson('/api/dashboard', $asCandidate)->assertForbidden();
        $this->getJson('/api/candidates', $asCandidate)->assertForbidden();

        // Selected, offer saved and sent
        $this->postJson("/api/candidates/{$id}/stage", ['stage' => 'Selected'], $asAdmin)->assertOk();
        $this->postJson("/api/candidates/{$id}/send-offer", [], $asAdmin)->assertStatus(422); // no offer yet
        $this->postJson("/api/candidates/{$id}/offer", [
            'position' => 'QA Engineer', 'joining_date' => '2026-12-15', 'annual_ctc' => 480000,
            'signatory_name' => 'HR Manager', 'signatory_designation' => 'Head of HR',
        ], $asAdmin)->assertOk();
        $this->postJson("/api/candidates/{$id}/send-offer", [], $asAdmin)->assertOk();
        $this->getJson('/api/candidate-portal', $asCandidate)->assertJsonPath('stage', 'Offer Sent')->assertJsonPath('offer.position', 'QA Engineer');

        // Start working is refused before acceptance
        $this->postJson("/api/candidates/{$id}/start-working", [], $asAdmin)->assertStatus(422);

        // Accept, admin is notified
        $this->postJson('/api/candidate-portal/respond', ['decision' => 'accept'], $asCandidate)->assertOk();
        $this->assertSame(1, $admin->notifications()->count());

        // Start working: becomes an employee with the same password
        $this->postJson("/api/candidates/{$id}/start-working", [], $asAdmin)->assertOk();
        $user = User::where('email', 'asha.candidate@example.com')->firstOrFail();
        $this->assertTrue($user->hasRole('Employee'));
        $this->assertSame('Active', $user->status);
        $this->assertSame('2026-12-15', substr((string) $user->joining_date, 0, 10));
        $this->assertSame('Joined', Candidate::find($id)->stage);
        $this->getJson('/api/candidates', $asAdmin)->assertJsonCount(0, 'data');
        $this->postJson('/api/login', ['email' => 'asha.candidate@example.com', 'password' => 'secret-pass-1'])
            ->assertOk()->assertJsonPath('user.role', 'Employee');
    }

    public function test_declining_needs_a_reason(): void
    {
        $c = Candidate::create([
            'first_name' => 'Ravi', 'email' => 'ravi@example.com', 'password' => bcrypt('secret-pass-1'),
            'applied_role' => 'Designer', 'stage' => 'Offer Sent', 'offer' => ['position' => 'Designer'],
        ]);
        $token = $c->createToken('t')->plainTextToken;
        $this->postJson('/api/candidate-portal/respond', ['decision' => 'decline'], ['Authorization' => "Bearer {$token}"])->assertStatus(422);
        $this->postJson('/api/candidate-portal/respond', ['decision' => 'decline', 'reason' => 'Accepted another offer'], ['Authorization' => "Bearer {$token}"])->assertOk();
        $this->assertSame('Offer Declined', $c->fresh()->stage);
    }
}
