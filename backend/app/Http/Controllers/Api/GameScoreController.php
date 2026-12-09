<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class GameScoreController extends Controller
{
    private const GAMES = ['runner', 'neongalaxy', 'cybermatrix', 'bugsmart', 'battleroyale', 'imposter'];

    // Games scored as a running win count (+1 per win, submitted value ignored) instead of a best run.
    private const CUMULATIVE = ['imposter'];

    // Plausibility cap so a forged request cannot post an absurd score.
    private const MAX_SCORE = 1000000;

    public function index(string $game)
    {
        abort_unless(in_array($game, self::GAMES, true), 404);

        $rows = DB::table('game_scores as g')
            ->join('users as u', 'u.id', '=', 'g.user_id')
            ->where('g.game_key', $game)
            ->where('g.score', '>', 0)
            ->where('u.status', 'Active')
            ->orderByDesc('g.score')
            ->orderBy('g.updated_at')
            ->limit(100)
            ->get(['u.id', 'u.first_name', 'u.last_name', 'u.designation', 'g.score']);

        return response()->json(['data' => $rows->map(fn ($r) => [
            'id' => (string) $r->id,
            'name' => trim($r->first_name . ' ' . $r->last_name),
            'role' => $r->designation,
            'score' => (int) $r->score,
        ])->values()]);
    }

    public function store(Request $request)
    {
        $data = $request->validate([
            'game' => 'required|string|in:' . implode(',', self::GAMES),
            'score' => 'required|integer|min:1|max:' . self::MAX_SCORE,
        ]);

        $userId = $request->user()->id;

        DB::transaction(function () use ($data, $userId) {
            $row = DB::table('game_scores')
                ->where(['user_id' => $userId, 'game_key' => $data['game']])
                ->lockForUpdate()->first();

            $old = $row->score ?? 0;
            $new = in_array($data['game'], self::CUMULATIVE, true)
                ? $old + 1
                : max($old, $data['score']);

            if ($row) {
                DB::table('game_scores')->where('id', $row->id)->update(['score' => $new, 'updated_at' => now()]);
            } else {
                DB::table('game_scores')->insert([
                    'user_id' => $userId, 'game_key' => $data['game'], 'score' => $new,
                    'created_at' => now(), 'updated_at' => now(),
                ]);
            }
        });

        return $this->index($data['game']);
    }
}
