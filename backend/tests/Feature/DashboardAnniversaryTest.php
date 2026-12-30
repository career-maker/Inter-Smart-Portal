<?php

namespace Tests\Feature;

use App\Models\User;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Spatie\Permission\Models\Role;
use Tests\TestCase;

class DashboardAnniversaryTest extends TestCase
{
    use RefreshDatabase;

    public function test_anniversaries_of_the_next_30_days_also_across_new_year(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-12-30 10:00', 'Asia/Kolkata')->utc());
        Role::firstOrCreate(['name' => 'Employee']);
        foreach (['Today' => '2020-12-30', 'January' => '2024-01-15', 'Last' => '2025-01-29', 'TooFar' => '2024-01-30', 'Past' => '2024-12-29', 'New' => '2026-12-30'] as $name => $joined) {
            $u = User::factory()->create(['first_name' => $name, 'last_name' => 'X', 'status' => 'Active', 'joining_date' => $joined]);
        }
        $u->assignRole('Employee');
        $rows = $this->withHeader('Authorization', 'Bearer ' . $u->createToken('t')->plainTextToken)->getJson('/api/dashboard')->assertOk()->json('widgets.anniversaries');
        Carbon::setTestNow();
        $this->assertSame([['Today X', '2026-12-30', 6], ['January X', '2027-01-15', 3], ['Last X', '2027-01-29', 2]],
            array_map(fn ($r) => [$r['name'], $r['date'], $r['years']], $rows));
    }
}
