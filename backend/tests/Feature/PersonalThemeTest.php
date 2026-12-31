<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Spatie\Permission\Models\Role;
use Tests\TestCase;

/** 31 Dec 2026: everybody may pick a theme for their own login; only a Super Admin changes the company theme. */
class PersonalThemeTest extends TestCase
{
    use RefreshDatabase;

    public function test_a_personal_theme_touches_only_its_owner(): void
    {
        Role::findOrCreate('Super Admin', 'web');
        Role::findOrCreate('Employee', 'web');
        DB::table('customization_settings')->insertOrIgnore(['id' => 1, 'created_at' => now(), 'updated_at' => now()]);
        [$admin, $one, $two] = User::factory()->count(3)->create(['status' => 'Active']);
        $admin->assignRole('Super Admin');
        $one->assignRole('Employee');
        $two->assignRole('Employee');

        $this->actingAs($admin, 'sanctum');
        $this->postJson('/api/customization/settings', ['ui_theme' => 'planner'])->assertOk();

        $this->actingAs($one, 'sanctum');
        $this->getJson('/api/me')->assertOk()->assertJsonPath('user.ui_theme', null);
        $this->putJson('/api/me/preferences', ['ui_theme' => 'dark-bento'])->assertOk()->assertJsonPath('ui_theme', 'dark-bento');
        $this->getJson('/api/me')->assertJsonPath('user.ui_theme', 'dark-bento');
        $this->putJson('/api/me/preferences', ['ui_theme' => 'nonsense'])->assertStatus(422);
        $this->putJson('/api/me/preferences', [])->assertStatus(422);
        // the sound switch alone leaves the theme as it is
        $this->putJson('/api/me/preferences', ['ui_sounds_off' => true])->assertOk()->assertJsonPath('ui_theme', 'dark-bento')->assertJsonPath('ui_sounds_off', true);
        $this->postJson('/api/customization/settings', ['ui_theme' => 'dark-bento'])->assertStatus(403);

        $this->assertNull($two->fresh()->ui_theme);
        $this->getJson('/api/customization/settings')->assertJsonPath('settings.ui_theme', 'planner');

        // a new company theme leaves personal choices alone; null goes back to the company theme
        $this->actingAs($admin, 'sanctum');
        $this->postJson('/api/customization/settings', ['ui_theme' => 'dark-bento'])->assertOk()->assertJsonPath('settings.ui_theme', 'dark-bento');
        $this->assertSame('dark-bento', $one->fresh()->ui_theme);
        $this->actingAs($one, 'sanctum');
        $this->putJson('/api/me/preferences', ['ui_theme' => null])->assertOk()->assertJsonPath('ui_theme', null);
    }
}
