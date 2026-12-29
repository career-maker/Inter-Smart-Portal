<?php

namespace Tests\Feature;

use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class Holidays2027Test extends TestCase
{
    use RefreshDatabase;

    public function test_the_2027_holidays_are_added_once_and_admin_changes_are_kept(): void
    {
        $rows = fn () => DB::table('holidays')->whereYear('date', 2027);
        $this->assertSame(15, $rows()->count());
        $this->assertSame('Vishu', $rows()->whereDate('date', '2027-04-15')->value('name'));

        DB::table('holidays')->whereDate('date', '2027-03-10')->update(['name' => 'Changed by admin']);
        (require database_path('migrations/2026_12_29_190000_add_2027_company_holidays.php'))->up();

        $this->assertSame(15, $rows()->count());
        $this->assertSame('Changed by admin', $rows()->whereDate('date', '2027-03-10')->value('name'));
    }
}
