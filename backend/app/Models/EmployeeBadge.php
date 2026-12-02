<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class EmployeeBadge extends Model
{
    /** Badge catalogue: name, emoji (also used on the recognition), period and the rule in words. */
    public const BADGES = [
        'time_star' => ['name' => 'Time Star', 'icon' => '⏱️', 'period' => 'week',
            'rule' => '40 hours in ESSL and 40 hours in Hubstaff, Monday to Friday'],
        'activity_star' => ['name' => 'Activity Star', 'icon' => '⚡', 'period' => 'week',
            'rule' => '40 Hubstaff hours at 65% weighted activity, with time on all five weekdays'],
        'productivity_star' => ['name' => 'Productivity Star', 'icon' => '🚀', 'period' => 'month',
            'rule' => '192 Hubstaff hours at 70% weighted activity in the month'],
        'performance_star' => ['name' => 'Performance Star', 'icon' => '🏆', 'period' => 'month',
            'rule' => '192 ESSL hours and 192 Hubstaff hours at 65% weighted activity in the month'],
    ];

    protected $guarded = [];

    protected $casts = [
        'period_start' => 'date:Y-m-d',
        'period_end' => 'date:Y-m-d',
        'metrics' => 'array',
        'assigned_at' => 'datetime',
        'recheck' => 'array',
    ];

    public function user()
    {
        return $this->belongsTo(User::class);
    }

    public function assigner()
    {
        return $this->belongsTo(User::class, 'assigned_by');
    }
}
