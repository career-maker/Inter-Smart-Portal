<?php

namespace Tests\Feature;

use App\Mail\RecognitionMail;
use App\Models\BadgeNomination;
use App\Models\CommunityPost;
use App\Models\EmployeeBadge;
use App\Models\Recognition;
use App\Models\User;
use App\Services\WorkTimeStats;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Mail;
use Spatie\Permission\Models\Role;
use Tests\TestCase;

/** Eligibility list, admin confirmation and override, permissions, and the flash ticker settings. */
class BadgeAwardTest extends TestCase
{
    use RefreshDatabase;

    public function call($method, $uri, $parameters = [], $cookies = [], $files = [], $server = [], $content = null)
    {
        $this->app['auth']->forgetGuards();

        return parent::call($method, $uri, $parameters, $cookies, $files, $server, $content);
    }

    private function user(string $role, array $attributes = []): User
    {
        Role::findOrCreate($role, 'web');
        $user = User::factory()->create(['status' => 'Active'] + $attributes);
        $user->assignRole($role);

        return $user;
    }

    private function auth(User $user): array
    {
        return ['Authorization' => 'Bearer ' . $user->createToken('t')->plainTextToken];
    }

    public function test_eligibility_confirm_override_and_permissions(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-12-01 10:00', 'Asia/Kolkata'));
        Mail::fake();
        $admin = $this->user('Super Admin', ['first_name' => 'Zed']);
        $good = $this->user('Employee', ['first_name' => 'Asha', 'last_name' => 'Nair']);
        $short = $this->user('Employee', ['first_name' => 'Binu']);

        $days = $full = $less = [];
        foreach (range(23, 27) as $d) {
            $date = "2026-11-{$d}";
            $days[] = ['date' => $date, 'status' => 'P', 'total_working_minutes' => 490];
            $full[$date] = ['sec' => 485 * 60, 'basis' => 485 * 60, 'weighted' => 70.0 * 485 * 60];
            $less[$date] = ['sec' => 400 * 60, 'basis' => 400 * 60, 'weighted' => 95.0 * 400 * 60];
        }
        $stats = $this->createMock(WorkTimeStats::class);
        $stats->method('hubstaffPerDay')->willReturn(['hs-good' => $full, 'hs-short' => $less]);
        $stats->method('hubstaffIdFor')->willReturnCallback(fn (User $u) => match ($u->id) {
            $good->id => 'hs-good', $short->id => 'hs-short', default => null,
        });
        $stats->method('attendanceDays')->willReturn($days);
        $this->app->instance(WorkTimeStats::class, $stats);

        $res = $this->getJson('/api/badges/eligibility?period=week&date=2026-11-25', $this->auth($admin))->assertOk()
            ->assertJsonPath('period_start', '2026-11-23')->assertJsonPath('period_end', '2026-11-27')
            ->assertJsonCount(1, 'badges.time_star.eligible')
            ->assertJsonPath('badges.time_star.eligible.0.user_id', $good->id)
            ->assertJsonCount(1, 'badges.activity_star.eligible');
        // The unmapped admin is flagged, the short week is listed but never ranked.
        $others = collect($res->json('badges.time_star.others'))->keyBy('user_id');
        $this->assertSame('not_verifiable', $others[$admin->id]['status']);
        $this->assertSame('not_eligible', $others[$short->id]['status']);
        $this->assertSame(0, EmployeeBadge::count()); // looking assigns nothing

        $assign = ['user_id' => $short->id, 'badge' => 'time_star', 'date' => '2026-11-25'];
        $this->postJson('/api/badges/assign', $assign, $this->auth($good))->assertForbidden();
        $this->getJson('/api/badges/eligibility?period=week&date=2026-11-25', $this->auth($good))->assertForbidden();
        $this->postJson('/api/badges/assign', $assign, $this->auth($admin))->assertStatus(422);
        $this->postJson('/api/badges/assign', $assign + ['override' => true], $this->auth($admin))->assertStatus(422); // no reason
        $this->assertSame(0, Recognition::count());

        $this->postJson('/api/badges/assign', ['user_id' => $good->id] + $assign, $this->auth($admin))->assertCreated();
        $badge = EmployeeBadge::where('user_id', $good->id)->firstOrFail();
        $this->assertSame(['confirmed', 'eligible', $admin->id], [$badge->assignment_type, $badge->eligibility_status, $badge->assigned_by]);
        $this->assertNotNull($badge->assigned_at);
        $this->assertSame('2026-11-27', $badge->period_end->toDateString());
        $this->assertSame('2026-12-07', Recognition::firstOrFail()->end_date->toDateString());
        $this->assertSame([$good->id], CommunityPost::firstOrFail()->poll_data['praised_user_ids']);
        Mail::assertSent(RecognitionMail::class, 1);
        $this->postJson('/api/badges/assign', ['user_id' => $good->id] + $assign, $this->auth($admin))->assertStatus(422); // once only

        $this->postJson('/api/badges/assign', $assign + ['override' => true, 'note' => 'Approved by management'], $this->auth($admin))->assertCreated();
        $override = EmployeeBadge::where('user_id', $short->id)->firstOrFail();
        $this->assertSame(['override', 'not_eligible', 'Approved by management'], [$override->assignment_type, $override->eligibility_status, $override->note]);
        // The override did not change the calculated result.
        $again = $this->getJson('/api/badges/eligibility?period=week&date=2026-11-25', $this->auth($admin));
        $this->assertSame('not_eligible', collect($again->json('badges.time_star.others'))->firstWhere('user_id', $short->id)['status']);

        $this->postJson('/api/badges/assign', ['date' => '2026-12-01', 'user_id' => $good->id, 'badge' => 'time_star'], $this->auth($admin))->assertStatus(422); // unfinished
        $this->postJson('/api/recognitions', ['user_id' => $short->id, 'title' => 'time star', 'start_date' => '2026-12-01', 'end_date' => '2026-12-02', 'description' => 'x'], $this->auth($admin))->assertStatus(422);

        // Rechecking an old automatic badge stores the result and leaves the record alone.
        $old = EmployeeBadge::create(['user_id' => $good->id, 'badge' => 'activity_star', 'period_start' => '2026-11-23', 'period_end' => '2026-11-29']);
        $this->artisan('badges:check --recheck')->assertSuccessful();
        $this->assertSame('eligible', $old->fresh()->recheck['status']);
        $this->assertSame('2026-11-29', $old->fresh()->period_end->toDateString());

        $this->getJson("/api/progress-report?user_id={$good->id}&start_date=2026-11-01&end_date=2026-11-30", $this->auth($admin))->assertOk();
    }

    public function test_nominations_wait_for_the_super_admin_who_may_choose_another_person(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-11-30 10:00', 'Asia/Kolkata')); // the Monday after
        Mail::fake();
        $admin = $this->user('Super Admin', ['first_name' => 'Zed']);
        $people = collect(['Asha', 'Binu', 'Cyril', 'Dona'])->mapWithKeys(fn ($n) => [$n => $this->user('Employee', ['first_name' => $n])]);
        [$asha, $binu, $cyril, $dona] = $people->values()->all();
        $days = $full = [];
        foreach (range(23, 27) as $d) {
            $days[] = ['date' => "2026-11-{$d}", 'status' => 'P', 'total_working_minutes' => 490];
            $full["2026-11-{$d}"] = ['sec' => 485 * 60, 'basis' => 485 * 60, 'weighted' => 50.0 * 485 * 60]; // Time Star only
        }
        $stats = $this->createMock(WorkTimeStats::class);
        $stats->method('hubstaffPerDay')->willReturn(['hs' => $full]);
        $stats->method('hubstaffIdFor')->willReturnCallback(fn (User $u) => in_array($u->id, [$asha->id, $binu->id, $cyril->id], true) ? 'hs' : null);
        $stats->method('attendanceDays')->willReturn($days);
        $this->app->instance(WorkTimeStats::class, $stats);

        $this->artisan('badges:nominate week')->assertSuccessful();
        $this->artisan('badges:nominate week')->assertSuccessful(); // the afternoon run adds nothing
        $this->assertSame(3, BadgeNomination::where('status', 'Pending')->count());
        $this->assertSame([0, 0, 0], [EmployeeBadge::count(), Recognition::count(), CommunityPost::count()]);
        Mail::assertNothingSent();
        $this->assertSame(1, $admin->notifications()->count());
        $this->assertSame('/badges', $admin->notifications()->first()->data['action_url']);

        $id = fn (User $u) => BadgeNomination::where('user_id', $u->id)->value('id');
        $approve = fn (User $nominee, User $by, array $data = []) => $this->postJson("/api/badges/nominations/{$id($nominee)}/approve", $data, $this->auth($by));
        $this->getJson('/api/badges/nominations', $this->auth($asha))->assertForbidden();
        $this->getJson('/api/badges/nominations', $this->auth($admin))->assertOk()->assertJsonCount(3, 'data')->assertJsonCount(5, 'people');
        $approve($asha, $asha)->assertForbidden();
        $this->postJson("/api/badges/nominations/{$id($asha)}/reject", [], $this->auth($asha))->assertForbidden();

        // Approved as nominated: the usual award follows, once.
        $approve($asha, $admin)->assertCreated();
        $this->assertSame(['confirmed', $admin->id], [EmployeeBadge::firstOrFail()->assignment_type, EmployeeBadge::firstOrFail()->assigned_by]);
        Mail::assertSent(RecognitionMail::class, 1);
        $approve($asha, $admin)->assertStatus(422);

        // Someone else instead: a reason is needed when they do not qualify, and a refusal leaves the nomination waiting.
        $approve($binu, $admin, ['user_id' => $dona->id])->assertStatus(422);
        $this->assertSame('Pending', BadgeNomination::find($id($binu))->status);
        $approve($binu, $admin, ['user_id' => $dona->id, 'note' => 'Covered the release'])->assertCreated();
        $this->assertSame($dona->id, BadgeNomination::find($id($binu))->awarded_user_id);
        $this->assertSame('override', EmployeeBadge::where('user_id', $dona->id)->firstOrFail()->assignment_type);
        $this->assertFalse(EmployeeBadge::where('user_id', $binu->id)->exists());

        // Rejected stays rejected, and gives nothing.
        $this->postJson("/api/badges/nominations/{$id($cyril)}/reject", [], $this->auth($admin))->assertOk();
        $approve($cyril, $admin)->assertStatus(422);
        $this->artisan('badges:nominate week')->assertSuccessful();
        $this->assertSame(0, BadgeNomination::where('status', 'Pending')->whereNotIn('user_id', [$binu->id])->count());
        $this->assertSame(2, EmployeeBadge::count());

        // Assigned directly on the page: that person's own nomination is settled as well.
        BadgeNomination::where('user_id', $cyril->id)->update(['status' => 'Pending']);
        $this->postJson('/api/badges/assign', ['user_id' => $cyril->id, 'badge' => 'time_star', 'date' => '2026-11-25'], $this->auth($admin))->assertCreated();
        $this->assertSame('Approved', BadgeNomination::find($id($cyril))->status);
    }

    public function test_ticker_settings(): void
    {
        $admin = $this->user('Super Admin');
        $emp = $this->user('Employee');
        $this->getJson('/api/ticker', $this->auth($emp))->assertOk()->assertJson(['enabled' => true, 'hidden' => [], 'messages' => []]);

        $settings = ['enabled' => false, 'hidden' => ['announcement:3', 'birthday:5:2026'], 'messages' => ['Office closed Friday']];
        $this->putJson('/api/ticker', $settings, $this->auth($emp))->assertForbidden();
        $this->putJson('/api/ticker', ['hidden' => ['<script>']] + $settings, $this->auth($admin))->assertStatus(422);
        $this->putJson('/api/ticker', $settings, $this->auth($admin))->assertOk();
        $this->getJson('/api/ticker', $this->auth($emp))->assertJson($settings);
    }
}
