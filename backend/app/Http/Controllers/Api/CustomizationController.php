<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\CustomizationSetting;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Schema;

class CustomizationController extends Controller
{
    /** Every selectable theme; people may also pick one for themselves (AuthController::updatePreferences). */
    public const THEMES = 'recent,jira,bento-dark,dark-bento,desktop-os,media-vault,register,analytics-bento,planner,classic,glass,neumorphism,brutalism,clay,minimal,modern';

    /**
     * Get the current portal customization settings.
     */
    public function getSettings()
    {
        try {
            if (!Schema::hasTable('customization_settings')) {
                return response()->json([
                    'success'  => true,
                    'settings' => CustomizationSetting::defaults(),
                ]);
            }

            $settings = CustomizationSetting::getSettings();
            $data = $settings->toArray();

            $dynamicFields = [
                'welcome_banner_url',
                'login_bg_video_url',
                'planner_hero_url',
                'welcome_banner_media_type',
                'sidebar_hover_color',
                'hover_color',
                'active_color',
                'dark_text_color',
                'secondary_text_color',
                'muted_text_color',
                'light_bg_color',
                'card_bg_color',
                'border_color',
                'ui_theme',
                'season_celebration',
            ];

            $extra = is_array($settings->extra_colors) ? $settings->extra_colors : [];
            foreach ($dynamicFields as $field) {
                $data[$field] = $settings->{$field} ?: ($extra[$field] ?? null);
            }

            return response()->json([
                'success'  => true,
                'settings' => $data,
            ]);
        } catch (\Throwable $e) {
            return response()->json([
                'success'  => true,
                'settings' => CustomizationSetting::defaults(),
            ]);
        }
    }

    /**
     * Update customization settings (Super Admin only).
     */
    public function updateSettings(Request $request)
    {
        $validated = $request->validate([
            'font_family'             => 'nullable|string|max:100',
            'header_bg_color'         => 'nullable|string|max:50',
            'header_text_color'       => 'nullable|string|max:50',
            'sidebar_bg_color'        => 'nullable|string|max:50',
            'header_subtitle'         => 'nullable|string|max:100',
            'primary_color'           => 'nullable|string|max:50',
            'body_font_size'          => 'nullable|string|max:20',
            'heading_scale'           => 'nullable|string|in:compact,normal,large,extra-large',
            'description_font_size'   => 'nullable|string|max:20',
            'page_title_base'         => 'nullable|string|max:100',
            'page_title_format'       => 'nullable|string|max:100',
            'favicon_url'             => 'nullable|string',
            'logo_url'                => 'nullable|string',
            'welcome_banner_url'        => 'nullable|string',
            'login_bg_video_url'        => 'nullable|string',
            'planner_hero_url'          => ['nullable', 'string', 'max:500', 'regex:#^(scene$|https?://|/)#'], // "scene" is the drawn one
            'welcome_banner_media_type' => 'nullable|string|in:image,video',
            'border_radius'             => 'nullable|string|max:20',
            'sub_header_bg'             => 'nullable|string|max:50',
            'sub_header_active_color'   => 'nullable|string|max:50',
            'login_heading'             => 'nullable|string|max:150',
            'login_subheading'          => 'nullable|string|max:255',
            'title_separator'           => 'nullable|string|max:10',
            'show_header_subtitle'      => 'nullable|boolean',
            'sidebar_active_color'      => 'nullable|string|max:50',
            'sidebar_hover_color'       => 'nullable|string|max:50',
            'hover_color'               => 'nullable|string|max:50',
            'active_color'              => 'nullable|string|max:50',
            'dark_text_color'           => 'nullable|string|max:50',
            'secondary_text_color'      => 'nullable|string|max:50',
            'muted_text_color'          => 'nullable|string|max:50',
            'light_bg_color'            => 'nullable|string|max:50',
            'card_bg_color'             => 'nullable|string|max:50',
            'border_color'              => 'nullable|string|max:50',
            'ui_theme'                  => 'nullable|string|in:' . self::THEMES,
            'season_celebration'        => 'nullable|string|in:none,christmas',
            'card_elevation'            => 'nullable|string|in:flat,subtle,floating,glassmorphic',
            'button_style'              => 'nullable|string|in:rounded,pill,sharp',
            'density'                   => 'nullable|string|in:compact,comfortable,spacious',
            'footer_copyright'          => 'nullable|string|max:255',
            'extra_colors'              => 'nullable|array',
        ]);

        try {
            // Automatically convert any base64 data URLs to stored image files
            if (!empty($validated['favicon_url']) && str_starts_with($validated['favicon_url'], 'data:image/')) {
                $validated['favicon_url'] = $this->saveBase64Image($validated['favicon_url'], 'favicon');
            }
            if (!empty($validated['logo_url']) && str_starts_with($validated['logo_url'], 'data:image/')) {
                $validated['logo_url'] = $this->saveBase64Image($validated['logo_url'], 'logo');
            }
            if (!empty($validated['welcome_banner_url']) && str_starts_with($validated['welcome_banner_url'], 'data:image/')) {
                $validated['welcome_banner_url'] = $this->saveBase64Image($validated['welcome_banner_url'], 'welcome_banner');
            }

            $setting = CustomizationSetting::getSettings();
            $existingColumns = Schema::getColumnListing('customization_settings');

            // Store any dynamic color fields safely in extra_colors JSON if columns don't exist yet on DB
            $extra = $setting->extra_colors ?? [];
            if (!is_array($extra)) {
                $extra = [];
            }
            $extraUpdated = false;

            $dynamicFields = [
                'welcome_banner_url',
                'login_bg_video_url',
                'planner_hero_url',
                'welcome_banner_media_type',
                'sidebar_bg_color',
                'sidebar_active_color',
                'sidebar_hover_color',
                'hover_color',
                'active_color',
                'dark_text_color',
                'secondary_text_color',
                'muted_text_color',
                'light_bg_color',
                'card_bg_color',
                'border_color',
                'sub_header_bg',
                'sub_header_active_color',
                'ui_theme',
                'season_celebration',
            ];

            foreach ($dynamicFields as $field) {
                if (isset($validated[$field]) && !in_array($field, $existingColumns, true)) {
                    $extra[$field] = $validated[$field];
                    $extraUpdated = true;
                }
            }

            if ($extraUpdated) {
                $validated['extra_colors'] = $extra;
            }

            $payload = array_filter(
                $validated,
                fn($val, $key) => !is_null($val) && in_array($key, $existingColumns, true),
                ARRAY_FILTER_USE_BOTH
            );

            $setting->update($payload);

            $fresh = $setting->fresh();
            $data = $fresh->toArray();
            $extraFresh = is_array($fresh->extra_colors) ? $fresh->extra_colors : [];
            foreach ($dynamicFields as $field) {
                $data[$field] = $fresh->{$field} ?: ($extraFresh[$field] ?? null);
            }

            return response()->json([
                'success'  => true,
                'message'  => 'Portal customization updated successfully.',
                'settings' => $data,
            ]);
        } catch (\Throwable $e) {
            \Illuminate\Support\Facades\Log::error('Customization update failed: ' . $e->getMessage());
            return response()->json([
                'success' => false,
                'message' => 'Failed to update portal customization. Please check your settings and try again.',
            ], 500);
        }
    }

    /**
     * Upload an asset file (favicon, logo, welcome banner image/video, or login background video).
     */
    public function uploadAsset(Request $request)
    {
        $request->validate([
            'file' => 'required|file|mimes:png,jpg,jpeg,gif,webp,ico,svg,mp4,webm,ogg,mov|max:51200', // allow up to 50MB for videos
            'type' => 'nullable|string|in:favicon,logo,welcome_banner,login_bg_video,welcome_banner_video,planner_hero',
        ]);

        try {
            $file = $request->file('file');
            $ext  = strtolower($file->getClientOriginalExtension());
            if (!$ext) {
                $ext = 'png';
            }
            $prefix = $request->input('type') ?: 'asset';
            $filename = $prefix . '_' . time() . '_' . substr(md5(uniqid()), 0, 8) . '.' . $ext;

            $dir = public_path('uploads/customization');
            if (!file_exists($dir)) {
                mkdir($dir, 0755, true);
            }

            $file->move($dir, $filename);

            return response()->json([
                'success' => true,
                'url'     => '/uploads/customization/' . $filename,
                'message' => 'Asset uploaded successfully.',
            ]);
        } catch (\Throwable $e) {
            \Illuminate\Support\Facades\Log::error('Customization asset upload failed: ' . $e->getMessage());
            return response()->json([
                'success' => false,
                'message' => 'Failed to upload asset file. Please ensure the file is valid and under the allowed size limit.',
            ], 500);
        }
    }

    /**
     * Public route to serve customization assets if needed.
     */
    public function showAsset($filename)
    {
        $clean = basename($filename);
        $path = public_path('uploads/customization' . DIRECTORY_SEPARATOR . $clean);
        if (!file_exists($path)) {
            abort(404);
        }

        $ext = strtolower(pathinfo($clean, PATHINFO_EXTENSION));
        $mimeTypes = [
            'mp4'  => 'video/mp4',
            'webm' => 'video/webm',
            'ogg'  => 'video/ogg',
            'mov'  => 'video/quicktime',
            'png'  => 'image/png',
            'jpg'  => 'image/jpeg',
            'jpeg' => 'image/jpeg',
            'gif'  => 'image/gif',
            'svg'  => 'image/svg+xml',
            'webp' => 'image/webp',
            'ico'  => 'image/x-icon',
        ];

        $mime = $mimeTypes[$ext] ?? (mime_content_type($path) ?: 'application/octet-stream');
        return response()->file($path, [
            'Content-Type'  => $mime,
            'Accept-Ranges' => 'bytes',
            'Cache-Control' => 'public, max-age=86400',
        ]);
    }

    /**
     * Convert data URL base64 image into file on disk.
     */
    private function saveBase64Image(string $dataUrl, string $prefix = 'asset'): string
    {
        if (!preg_match('/^data:image\/(\w+);base64,/', $dataUrl, $type)) {
            return $dataUrl;
        }

        $imageType = strtolower($type[1]);
        if (!in_array($imageType, ['jpg', 'jpeg', 'png', 'gif', 'svg', 'webp', 'x-icon', 'vnd.microsoft.icon'])) {
            $imageType = 'png';
        }
        if ($imageType === 'x-icon' || $imageType === 'vnd.microsoft.icon') {
            $imageType = 'ico';
        }

        $data = substr($dataUrl, strpos($dataUrl, ',') + 1);
        $data = base64_decode($data);
        if ($data === false) {
            return $dataUrl;
        }

        $dir = public_path('uploads/customization');
        if (!file_exists($dir)) {
            mkdir($dir, 0755, true);
        }

        $filename = $prefix . '_' . time() . '_' . substr(md5(uniqid()), 0, 8) . '.' . $imageType;
        file_put_contents($dir . DIRECTORY_SEPARATOR . $filename, $data);

        return '/uploads/customization/' . $filename;
    }

    /**
     * Reset customization settings back to default InterSmart branding.
     */
    public function resetSettings()
    {
        try {
            $defaults = CustomizationSetting::defaults();
            $setting = CustomizationSetting::getSettings();
            $existingColumns = Schema::getColumnListing('customization_settings');

            $dynamicFields = [
                'welcome_banner_url',
                'login_bg_video_url',
                'welcome_banner_media_type',
                'sidebar_hover_color',
                'hover_color',
                'active_color',
                'dark_text_color',
                'light_bg_color',
                'card_bg_color',
                'border_color',
                'ui_theme',
            ];

            $extra = [];
            foreach ($dynamicFields as $field) {
                if (!in_array($field, $existingColumns, true) && isset($defaults[$field])) {
                    $extra[$field] = $defaults[$field];
                }
            }
            if (in_array('extra_colors', $existingColumns, true)) {
                $defaults['extra_colors'] = !empty($extra) ? $extra : null;
            }

            $payload = array_filter(
                $defaults,
                fn($val, $key) => in_array($key, $existingColumns, true),
                ARRAY_FILTER_USE_BOTH
            );

            $setting->update($payload);

            $fresh = $setting->fresh();
            $data = $fresh->toArray();
            $extraFresh = is_array($fresh->extra_colors) ? $fresh->extra_colors : [];
            foreach ($dynamicFields as $field) {
                $data[$field] = $fresh->{$field} ?: ($extraFresh[$field] ?? $defaults[$field] ?? null);
            }

            return response()->json([
                'success'  => true,
                'message'  => 'Portal customization reset to defaults successfully.',
                'settings' => $data,
            ]);
        } catch (\Throwable $e) {
            \Illuminate\Support\Facades\Log::error('Customization reset failed: ' . $e->getMessage());
            return response()->json([
                'success' => false,
                'message' => 'Failed to reset customization: ' . $e->getMessage(),
            ], 500);
        }
    }
}
