<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\SystemSetting;
use Illuminate\Http\Request;

/**
 * Super Admin control of the flash ticker: switch it off for everyone, hide single running items and add own
 * messages. Item keys are built by the frontend ("announcement:12", "birthday:5:2026", "recognition:3").
 */
class TickerController extends Controller
{
    private const KEY = 'ticker_settings';

    private const DEFAULTS = ['enabled' => true, 'hidden' => [], 'messages' => []];

    public function show()
    {
        $saved = json_decode((string) SystemSetting::where('key', self::KEY)->value('value'), true);

        return response()->json((is_array($saved) ? $saved : []) + self::DEFAULTS);
    }

    public function update(Request $request)
    {
        $data = $request->validate([
            'enabled' => 'required|boolean',
            'hidden' => 'present|array|max:200',
            'hidden.*' => ['string', 'regex:/^(announcement|birthday|recognition):\d+(:\d{4})?$/'],
            'messages' => 'present|array|max:10',
            'messages.*' => 'required|string|max:200',
        ]);
        $settings = [
            'enabled' => (bool) $data['enabled'],
            'hidden' => array_values(array_unique($data['hidden'])),
            'messages' => array_values($data['messages']),
        ];
        SystemSetting::updateOrCreate(['key' => self::KEY], ['value' => json_encode($settings)]);

        return response()->json($settings);
    }
}
