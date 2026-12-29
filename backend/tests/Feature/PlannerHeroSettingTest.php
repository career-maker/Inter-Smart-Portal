<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Spatie\Permission\Models\Role;
use Tests\TestCase;

/** The Planner theme's hero background: saved, read back by everyone, and set back to the drawn scene. */
class PlannerHeroSettingTest extends TestCase
{
    use RefreshDatabase;

    public function test_hero_background_is_saved_and_reset(): void
    {
        Role::findOrCreate('Super Admin', 'web');
        Role::findOrCreate('Employee', 'web');
        $admin = User::factory()->create(['status' => 'Active']);
        $admin->assignRole('Super Admin');
        $this->actingAs($admin, 'sanctum');
        // the live site always has its row
        DB::table('customization_settings')->insertOrIgnore(['id' => 1, 'created_at' => now(), 'updated_at' => now()]);
        $read = fn () => $this->getJson('/api/customization/settings')->assertOk()->json('settings.planner_hero_url');

        $this->postJson('/api/customization/settings', ['planner_hero_url' => '/uploads/customization/planner_hero_1.mp4', 'ui_theme' => 'planner'])
            ->assertOk()->assertJsonPath('settings.planner_hero_url', '/uploads/customization/planner_hero_1.mp4');
        $this->assertSame('/uploads/customization/planner_hero_1.mp4', $read());

        $this->postJson('/api/customization/settings', ['planner_hero_url' => 'javascript:alert(1)'])->assertStatus(422);
        $this->postJson('/api/customization/settings', ['planner_hero_url' => 'scene'])->assertOk();
        $this->assertSame('scene', $read());

        $employee = User::factory()->create(['status' => 'Active']);
        $employee->assignRole('Employee');
        $this->actingAs($employee, 'sanctum');
        $this->postJson('/api/customization/settings', ['planner_hero_url' => '/x.mp4'])->assertStatus(403);
    }
}
