<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

/**
 * The 15 company holidays of 2027, as approved in the Employee Mini Handbook (section 7).
 * A date that already has a holiday is left alone, so anything an admin added is kept.
 */
return new class extends Migration
{
    public function up(): void
    {
        $moon = 'Subject to change depending on the appearance of the moon';
        $holidays = [
            ['2027-01-01', "New Year's Day", 'Company Holiday', null, null],
            ['2027-01-26', 'Republic Day', 'National Holiday', null, '1532375810709-75b1da00537c'],
            ['2027-03-10', 'Eid Ul Fitr', 'Festival Holiday', $moon, '1584551246679-0daf3d275d0f'],
            ['2027-03-26', 'Good Friday', 'Festival Holiday', null, '1765497108822-cfbac993e446'],
            ['2027-03-28', 'Easter', 'Festival Holiday', null, '1450558415837-1f5e21a17709'],
            ['2027-04-15', 'Vishu', 'Festival Holiday', null, '1609828913552-f9138ed9e42d'],
            ['2027-05-01', 'May Day', 'Company Holiday', null, '1577199001468-44c049e7603f'],
            ['2027-05-17', 'Bakrid', 'Festival Holiday', $moon, '1763965367087-589990c8f1a3'],
            ['2027-08-15', 'Independence Day', 'National Holiday', null, '1709545900940-f86b833d5704'],
            ['2027-09-19', 'Thiruvonam', 'Festival Holiday', null, '1602216056096-3b40cc0c9944'],
            ['2027-09-20', '3rd Onam (Avittam)', 'Festival Holiday', null, '1609828913552-f9138ed9e42d'],
            ['2027-10-02', 'Gandhi Jayanthi', 'National Holiday', null, '1532375810709-75b1da00537c'],
            ['2027-10-08', 'Maha Navami', 'Festival Holiday', null, '1606285461069-80ba562575dd'],
            ['2027-10-27', 'Deepavali', 'Festival Holiday', null, '1605292356183-a77d0a9c9d1d'],
            ['2027-12-25', 'Christmas', 'Festival Holiday', null, '1482517967863-00e15c9b44be'],
        ];

        foreach ($holidays as [$date, $name, $type, $description, $photo]) {
            if (DB::table('holidays')->whereDate('date', $date)->exists()) {
                continue;
            }
            DB::table('holidays')->insert([
                'name' => $name,
                'date' => $date,
                'type' => $type,
                'description' => $description,
                'image_url' => $photo ? "https://images.unsplash.com/photo-{$photo}?auto=format&fit=crop&w=1000&q=70" : null,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }

        Cache::forget('all_holidays');
    }

    public function down(): void
    {
        // Left empty on purpose: admins may have changed these rows since.
    }
};
