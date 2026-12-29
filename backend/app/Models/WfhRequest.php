<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class WfhRequest extends Model
{

    protected $guarded = [];

    protected static function booted(): void
    {
        // One place covers every approval path (approver, admin override, admin-created). Back-dated entries stay silent.
        static::saved(function (self $m) {
            if ($m->status !== 'Approved' || !($m->wasRecentlyCreated || $m->wasChanged('status'))) {
                return;
            }
            \App\Services\UnapprovedLeaveService::clearAutomatic($m->user_id, $m->start_date ?? $m->wfh_date, $m->end_date);
            if ($m->wasRecentlyCreated && \Carbon\Carbon::parse($m->end_date ?: $m->start_date)->lt(\Carbon\Carbon::today('Asia/Kolkata'))) {
                return;
            }
            \App\Services\Email\EmailService::sendRequestApprovedEmail($m);
        });
    }

    protected $appends = ['days_count', 'has_attachment'];

    protected $hidden = ['attachment_path'];

    public function getHasAttachmentAttribute(): bool
    {
        return !empty($this->attachment_path);
    }

    public function user() {
        return $this->belongsTo(User::class);
    }
    
    public function approver() {
        return $this->belongsTo(User::class, 'approved_by');
    }

    public function getDaysCountAttribute(): float
    {
        if (in_array($this->duration_type, ['Half-Morning', 'Half-Afternoon'])) {
            return 0.5;
        }

        if (!$this->start_date) {
            return 1.0;
        }

        if (!$this->end_date || $this->end_date === $this->start_date) {
            return 1.0;
        }

        try {
            $start = \Carbon\Carbon::parse($this->start_date)->startOfDay();
            $end   = \Carbon\Carbon::parse($this->end_date)->startOfDay();
            if ($end->lessThan($start)) {
                return 1.0;
            }
            return (float) (abs($start->diffInDays($end)) + 1);
        } catch (\Exception $e) {
            return 1.0;
        }
    }
}
