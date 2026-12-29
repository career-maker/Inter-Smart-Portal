<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class LeaveRequest extends Model
{
    protected static function booted(): void
    {
        // One place covers every approval path (approver, admin override, admin-created). Back-dated entries stay silent.
        static::saved(function (self $m) {
            if ($m->status !== 'Approved' || !($m->wasRecentlyCreated || $m->wasChanged('status'))) {
                return;
            }
            if ($m->is_auto) {
                return;
            }
            \App\Services\UnapprovedLeaveService::clearAutomatic($m->user_id, $m->start_date, $m->end_date);
            if ($m->wasRecentlyCreated && \Carbon\Carbon::parse($m->end_date ?: $m->start_date)->lt(\Carbon\Carbon::today('Asia/Kolkata'))) {
                return;
            }
            \App\Services\Email\EmailService::sendRequestApprovedEmail($m);
        });
    }


    protected $guarded = [];

    protected $appends = ['duration_type'];

    public function getDurationTypeAttribute()
    {
        $name = strtolower($this->leaveType->name ?? '');
        if (str_contains($name, 'morning')) {
            return 'Half-Morning';
        }
        if (str_contains($name, 'afternoon')) {
            return 'Half-Afternoon';
        }
        if (str_contains($name, 'half')) {
            return 'Half-Morning'; // default fallback for half day
        }
        return 'Full';
    }

    public function user() {
        return $this->belongsTo(User::class);
    }
    
    public function leaveType() {
        return $this->belongsTo(LeaveType::class);
    }
    
    public function approver() {
        return $this->belongsTo(User::class, 'approved_by');
    }
    

    //
}
