<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Spatie\Permission\Models\Role;
use Tests\TestCase;

/** Office number, the other contact's name, spouse and children: saved, cleared, checked and kept private. */
class EmployeeFamilyDetailsTest extends TestCase
{
    use RefreshDatabase;

    private const FAMILY = ['alternate_contact_name' => 'Mary Demo', 'spouse_name' => 'Sam Demo', 'spouse_occupation' => 'Teacher', 'children_ages' => [3, 0]];

    private function signIn(string $role): User
    {
        Role::findOrCreate($role, 'web');
        $user = User::factory()->create(['status' => 'Active']);
        $user->assignRole($role);
        $this->app['auth']->forgetGuards();
        $this->withHeader('Authorization', 'Bearer ' . $user->createToken('t')->plainTextToken);

        return $user;
    }

    public function test_details_are_saved_changed_and_cleared(): void
    {
        $this->signIn('Super Admin');
        Role::findOrCreate('Employee', 'web');
        $form = ['employee_code' => 'E901', 'first_name' => 'Asha', 'last_name' => 'Demo', 'email' => 'asha@example.test', 'password' => 'Example-pass-1', 'role' => 'Employee',
            'marital_status' => 'Married', 'contact_number' => '9000000001', 'official_number' => '9000000002'] + self::FAMILY;
        $this->postJson('/api/employees', $form)->assertSuccessful();
        $id = User::where('email', 'asha@example.test')->value('id');
        $this->getJson("/api/employees/{$id}")->assertOk()->assertJsonFragment(['official_number' => '9000000002', 'contact_number' => '9000000001'] + self::FAMILY);

        $this->putJson("/api/employees/{$id}", ['marital_status' => 'Single', 'spouse_name' => '', 'spouse_occupation' => '', 'official_number' => '', 'children_ages' => []])->assertOk();
        $saved = User::find($id);
        $this->assertSame([null, null, null, [], 'Mary Demo'], [$saved->spouse_name, $saved->spouse_occupation, $saved->official_number, $saved->children_ages, $saved->alternate_contact_name]);

        $this->putJson("/api/employees/{$id}", ['children_ages' => null])->assertOk();
        $this->assertNull(User::find($id)->children_ages);
    }

    public function test_wrong_ages_are_refused(): void
    {
        $this->signIn('Super Admin');
        $id = User::factory()->create()->id;
        foreach ([[-1], [81], ['x'], [null], range(1, 16)] as $ages) {
            $this->putJson("/api/employees/{$id}", ['children_ages' => $ages])->assertStatus(422);
        }
        $this->assertNull(User::find($id)->children_ages);
    }

    public function test_family_details_are_hidden_from_other_team_leads(): void
    {
        $person = User::factory()->create(self::FAMILY + ['official_number' => '9000000002', 'status' => 'Active']);
        $this->signIn('Team Lead');
        $res = $this->getJson("/api/employees/{$person->id}");
        if ($res->status() === 200) {
            $res->assertJsonFragment(['spouse_name' => null, 'spouse_occupation' => null, 'children_ages' => null, 'alternate_contact_name' => null]);
        } else {
            $res->assertForbidden();
        }
    }
}
