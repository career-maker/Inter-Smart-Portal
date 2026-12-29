<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Hash;
use Spatie\Permission\Models\Role;
use Tests\TestCase;

class AuthTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        // Create necessary roles for tests
        Role::firstOrCreate(['name' => 'Super Admin']);
        Role::firstOrCreate(['name' => 'HR']);
        Role::firstOrCreate(['name' => 'Employee']);
    }

    public function test_user_can_login_with_valid_credentials()
    {
        $user = User::factory()->create([
            'email' => 'test@example.com',
            'password' => Hash::make('password123'),
            'status' => 'Active',
        ]);
        $user->assignRole('Employee');

        $response = $this->postJson('/api/login', [
            'email' => 'test@example.com',
            'password' => 'password123',
        ]);

        $response->assertStatus(200)
                 ->assertJsonStructure([
                     'user' => [
                         'id',
                         'first_name',
                         'last_name',
                         'email',
                         'role',
                         'permissions'
                     ],
                     'token',
                 ]);
    }

    public function test_user_cannot_login_with_invalid_credentials()
    {
        $user = User::factory()->create([
            'email' => 'test@example.com',
            'password' => Hash::make('password123'),
        ]);

        $response = $this->postJson('/api/login', [
            'email' => 'test@example.com',
            'password' => 'wrongpassword',
        ]);

        $response->assertStatus(401)
                 ->assertJson([
                     'message' => 'Invalid credentials',
                 ]);
    }

    public function test_disabled_user_cannot_login()
    {
        $user = User::factory()->create([
            'email' => 'test@example.com',
            'password' => Hash::make('password123'),
            'status' => 'Disabled'
        ]);
        $user->assignRole('Employee');

        $response = $this->postJson('/api/login', [
            'email' => 'test@example.com',
            'password' => 'password123',
        ]);

        $response->assertStatus(403)
                 ->assertJson([
                     'message' => 'Account is inactive or disabled',
                 ]);
    }

    public function test_user_can_logout()
    {
        $user = User::factory()->create();
        $token = $user->createToken('auth_token')->plainTextToken;

        $response = $this->withHeaders([
            'Authorization' => 'Bearer ' . $token,
        ])->postJson('/api/logout');

        $response->assertStatus(200)
                 ->assertJson([
                     'message' => 'Logged out successfully',
                 ]);
    }

    public function test_a_new_sign_in_keeps_the_session_in_use_and_drops_the_longest_idle_one()
    {
        $user = User::factory()->create(['email' => 'test@example.com', 'password' => Hash::make('password123'), 'status' => 'Active']);
        $user->assignRole('Employee');
        $ids = [];
        foreach (range(1, 5) as $n) {
            $token = $user->createToken('auth_token')->accessToken;
            // the oldest sign-in is the one being worked in; the rest have been idle for hours
            $token->forceFill(['created_at' => now()->subDays(10 - $n), 'last_used_at' => $n === 1 ? now() : now()->subHours(10 - $n)])->save();
            $ids[$n] = $token->id;
        }

        $this->postJson('/api/login', ['email' => 'test@example.com', 'password' => 'password123'])->assertOk();

        $left = $user->tokens()->pluck('id')->all();
        $this->assertCount(5, $left);
        $this->assertContains($ids[1], $left);
        $this->assertNotContains($ids[2], $left);
    }

    public function test_logout_ends_only_the_session_that_was_sent()
    {
        $user = User::factory()->create(['status' => 'Active']);
        $gone = $user->createToken('auth_token');
        $stays = $user->createToken('auth_token');

        $this->withToken($gone->plainTextToken)->postJson('/api/logout')->assertOk();

        $this->assertSame([$stays->accessToken->id], $user->tokens()->pluck('id')->all());
    }
}
