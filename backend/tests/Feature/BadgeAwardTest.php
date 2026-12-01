<?php

namespace Tests\Feature;

use App\Mail\RecognitionMail;
use App\Models\CommunityPost;
use App\Models\EmployeeBadge;
use App\Models\Recognition;
use App\Models\User;
use App\Services\BadgeService;
use App\Services\WorkTimeStats;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Spatie\Permission\Models\Role;
use Tests\TestCase;

/** Awarding a badge creates the ticker recognition, the Super Admin praise post and the email, once. */
class BadgeAwardTest extends TestCase
{
    use RefreshDatabase;

    public function call($method, $uri, $parameters = [], $cookies = [], $files = [], $server = [], $content = null)
    {
        $this->app['auth']->forgetGuards();

        return parent::call($method, $uri, $parameters, $cookies, $files, $server, $content);
    }

    public function test_weekly_badges_are_awarded_once_with_ticker_post_and_email(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-12-01 10:00', 'Asia/Kolkata'));
        Mail::fake();
        foreach (['Super Admin', 'Employee'] as $r) {
            Role::findOrCreate($r, 'web');
        }
        $admin = User::factory()->create(['status' => 'Active']);
        $admin->assignRole('Super Admin');
        $emp = User::factory()->create(['status' => 'Active', 'first_name' => 'Asha', 'last_name' => 'Nair']);
        $emp->assignRole('Employee');

        $days = [];
        $hs = [];
        foreach (range(23, 29) as $d) {
            $date = "2026-11-{$d}";
            $weekday = $d <= 27;
            $days[] = ['date' => $date, 'status' => $weekday ? 'P' : 'OFF', 'is_working_day' => $weekday, 'total_working_minutes' => $weekday ? 490 : null, 'is_late' => false];
            if ($weekday) {
                $hs[$date] = ['sec' => 485 * 60, 'weighted' => 70.0 * 485 * 60];
            }
        }
        $stats = $this->createMock(WorkTimeStats::class);
        $stats->method('hubstaffPerDay')->willReturn(['hs-1' => $hs]);
        $stats->method('hubstaffIdFor')->willReturnCallback(fn (User $u) => $u->id === $emp->id ? 'hs-1' : null);
        $stats->method('attendanceDays')->willReturn($days);
        $this->app->instance(WorkTimeStats::class, $stats);

        $given = app(BadgeService::class)->award('week', Carbon::parse('2026-11-25'));
        $this->assertCount(2, $given);

        $rec = Recognition::where('user_id', $emp->id)->where('title', 'Time Star')->firstOrFail();
        $this->assertSame('2026-12-01', $rec->start_date->toDateString());
        $this->assertSame('2026-12-07', $rec->end_date->toDateString()); // 5 working days: Tue-Fri, Mon
        $this->assertSame($admin->id, $rec->created_by);

        $post = CommunityPost::where('type', 'praise')->firstOrFail();
        $this->assertSame($admin->id, $post->user_id);
        $this->assertSame([$emp->id], $post->poll_data['praised_user_ids']);
        $this->assertStringContainsString('Asha Nair', $post->content);
        Mail::assertSent(RecognitionMail::class, 2);

        // Running again gives nothing new
        $this->assertCount(0, app(BadgeService::class)->award('week', Carbon::parse('2026-11-25')));
        $this->assertSame(2, EmployeeBadge::count());
        $this->assertSame(2, Recognition::count());

        // Quiet history records an earlier week with no ticker, post or email
        $this->assertCount(2, app(BadgeService::class)->award('week', Carbon::parse('2026-11-18'), true));
        $this->assertSame(4, EmployeeBadge::count());
        $this->assertNull(EmployeeBadge::where('period_start', '2026-11-16')->first()->recognition_id);
        $this->assertSame(2, Recognition::count());
        $this->assertSame(2, CommunityPost::count());
        Mail::assertSent(RecognitionMail::class, 2);

        // An unfinished week is refused
        $this->expectException(\InvalidArgumentException::class);
        app(BadgeService::class)->award('week', Carbon::parse('2026-12-01'));
    }

    public function test_badges_endpoint_and_progress_report_score(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-12-01 10:00', 'Asia/Kolkata'));
        Role::findOrCreate('Super Admin', 'web');
        $admin = User::factory()->create(['status' => 'Active']);
        $admin->assignRole('Super Admin');
        $emp = User::factory()->create(['status' => 'Active']);
        EmployeeBadge::create(['user_id' => $emp->id, 'badge' => 'time_star', 'period_start' => '2026-11-23', 'period_end' => '2026-11-29']);

        $stats = $this->createMock(WorkTimeStats::class);
        $stats->method('hubstaffPerDay')->willReturn([]);
        $stats->method('hubstaffIdFor')->willReturn('hs-1');
        $stats->method('attendanceDays')->willReturn([]);
        $this->app->instance(WorkTimeStats::class, $stats);

        $auth = ['Authorization' => 'Bearer ' . $emp->createToken('t')->plainTextToken];
        $this->getJson("/api/badges?user_id={$emp->id}", $auth)->assertOk()
            ->assertJsonPath('data.0.badge', 'time_star')->assertJsonPath('counts.time_star', 1);

        $adminAuth = ['Authorization' => 'Bearer ' . $admin->createToken('t')->plainTextToken];
        $this->getJson("/api/progress-report?user_id={$emp->id}&start_date=2026-11-23&end_date=2026-11-29", $adminAuth)->assertOk()
            ->assertJsonPath('badges.count', 1)->assertJsonPath('badges.possible', 2)->assertJsonPath('scores.badges', 50);

        // Admin list of all badges: admins only, filterable.
        $this->getJson('/api/badges/all', $auth)->assertForbidden();
        $this->getJson('/api/badges/all', $adminAuth)->assertOk()
            ->assertJsonCount(1, 'data')->assertJsonPath('data.0.user.id', $emp->id);
        $this->getJson('/api/badges/all?badge=activity_star', $adminAuth)->assertOk()->assertJsonCount(0, 'data');
        $this->getJson('/api/badges/all?from=2026-12-01', $adminAuth)->assertOk()->assertJsonCount(0, 'data');
    }
}
