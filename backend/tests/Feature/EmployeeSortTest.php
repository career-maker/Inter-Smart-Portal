<?php

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Spatie\Permission\Models\Role;
use Tests\TestCase;

/** Employee list order: by date added (id decides between equal times) or by name, which stays the default. */
class EmployeeSortTest extends TestCase
{
    use RefreshDatabase;

    public function test_list_can_be_sorted(): void
    {
        Role::findOrCreate('Super Admin', 'web');
        $make = fn (string $name, string $added) => User::factory()->create(['first_name' => $name, 'status' => 'Active', 'created_at' => $added]);
        $admin = $make('Mia', '2026-08-11 10:00:00');
        $admin->assignRole('Super Admin');
        $make('Zoe', '2026-08-12 10:00:00');
        $make('Abe', '2026-08-12 10:00:00');
        $make('Bob', '2026-09-15 10:00:00');
        $this->withHeader('Authorization', 'Bearer ' . $admin->createToken('t')->plainTextToken);
        $names = fn (string $query) => array_column($this->getJson("/api/employees?{$query}")->assertOk()->json('data'), 'first_name');

        $this->assertSame(['Bob', 'Abe', 'Zoe', 'Mia'], $names('sort=newest'));
        $this->assertSame(['Mia', 'Zoe', 'Abe', 'Bob'], $names('sort=oldest'));
        $this->assertSame(['Zoe'], $names('sort=oldest&per_page=1&exclude_role=Super%20Admin'));
        $this->assertSame(['Zoe', 'Mia', 'Bob', 'Abe'], $names('sort=name_desc'));
        $this->assertSame(['Abe', 'Bob', 'Mia', 'Zoe'], $names('per_page=all'));
        $this->assertSame(['Bob'], $names('per_page=1&sort=newest'));
        $this->assertSame(['Abe', 'Bob', 'Mia', 'Zoe'], $names('sort=anything'));

        $team = fn (string $name) => \App\Models\Team::create(['name' => $name, 'code' => $name])->id;
        User::where('first_name', 'Mia')->update(['team_id' => $web = $team('Web')]);
        User::whereIn('first_name', ['Zoe', 'Bob'])->update(['team_id' => $team('Accounts')]);
        $this->assertSame(['Bob', 'Zoe', 'Mia', 'Abe'], $names('sort=department'));
        $this->assertSame(['Mia'], $names("sort=department&status=Active&team_id={$web}"));
    }
}
