<?php

namespace Tests\Feature;

use App\Models\LeaveBalance;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Spatie\Permission\Models\Role;
use Tests\TestCase;

/** Employee import: a bad row never stops the others, and the answer names who was imported and why a row was not. */
class EmployeeImportTest extends TestCase
{
    use RefreshDatabase;

    private function import(string $csv)
    {
        return $this->post('/api/employees/import/csv', ['file' => UploadedFile::fake()->createWithContent('staff.csv', $csv)], ['Accept' => 'application/json']);
    }

    public function test_bad_rows_are_reported_and_good_rows_imported(): void
    {
        foreach (['Super Admin', 'Employee', 'Team Lead'] as $r) {
            Role::findOrCreate($r, 'web');
        }
        $admin = User::factory()->create(['status' => 'Active', 'email' => 'taken@example.test']);
        $admin->assignRole('Super Admin');
        $this->withHeader('Authorization', 'Bearer ' . $admin->createToken('t')->plainTextToken);

        $res = $this->import("\xEF\xBB\xBFfirst_name,Last Name,email,employee_code,joining_date,gender,current_address,role\r\n"
            . "Asha,Demo,asha@example.test,E1,15-01-2024,female,\"12 Main St, City\",Team Lead\r\n"
            . "Ben,Demo,ben@example.test\r\n"                                       // short row: the rest is blank
            . "Chen,Demo,chen@example.test,E3,2024-01-15,Male,12 Main St, City,Employee\r\n" // comma without quotes
            . ",,,,,,,\r\n"
            . "Dara,Demo,taken@example.test,E4,,,,\r\n"
            . "Eli,Demo,eli@example.test,E1,,,,\r\n"
            . "Fay,Demo,fay@example.test,E6,31/02/2024,,,\r\n"
            . "Gia,Demo,gia@example.test,E7,,,,Pilot\r\n"
            . "Hal,,hal@example.test,E8,16/01/2024,,,,,\r\n")                       // extra blank cells are fine
            ->assertStatus(207)->json('results');

        $this->assertSame(['Asha Demo', 'Ben Demo', 'Hal Hal'], array_column($res['employees'], 'name'));
        $this->assertSame([3, 5], [$res['imported'], $res['failed']]);
        foreach (['Row 4 (Chen Demo): has more columns', 'Row 6 (Dara Demo): This email', 'Row 7 (Eli Demo): This employee code', 'Row 8 (Fay Demo): joining_date', 'Row 9 (Gia Demo): There is no role'] as $i => $start) {
            $this->assertStringStartsWith($start, $res['errors'][$i]);
        }

        $asha = User::where('email', 'asha@example.test')->first();
        $this->assertTrue($asha->hasRole('Team Lead'));
        $this->assertSame(['2024-01-15', '12 Main St, City', 'Female'], [substr($asha->joining_date, 0, 10), $asha->current_address, $asha->gender]);
        $this->assertTrue(LeaveBalance::where('user_id', $asha->id)->exists());
        $this->assertNull(User::where('email', 'gia@example.test')->first());
        $this->assertTrue(User::where('email', 'ben@example.test')->first()->hasRole('Employee'));

        $this->import("name,mail\r\nA,b\r\n")->assertStatus(422)->assertJsonFragment(['message' => 'The first row must hold the column names, including first_name and email. Download the sample file to see the layout.']);
        $this->import("first_name;email\nIvy;ivy@example.test\n")->assertOk()->assertJsonPath('results.employees.0.name', 'Ivy Ivy');
    }
}
