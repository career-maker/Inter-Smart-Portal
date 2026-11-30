<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class EmployeeBadge extends Model
{
    /** Badge catalogue: name, emoji (also used on the recognition), period and the rule in words. */
    public const BADGES = [
        'time_star' => ['name' => 'Time Star', 'icon' => '⏱️', 'period' => 'week',
            'rule' => '8 hours per working day in ESSL (office days) and in Hubstaff, over the week'],
        'activity_star' => ['name' => 'Activity Star', 'icon' => '⚡', 'period' => 'week',
            'rule' => 'At least 65% average Hubstaff activity over a full week of tracked time'],
        'productivity_star' => ['name' => 'Productivity Star', 'icon' => '🚀', 'period' => 'month',
            'rule' => 'At least 70% average Hubstaff activity over the month'],
        'performance_star' => ['name' => 'Performance Star', 'icon' => '🏆', 'period' => 'month',
            'rule' => 'Average 8 hours per working day in ESSL and in Hubstaff, with at least 65% average activity, over the month'],
    ];

    protected $guarded = [];

    protected $casts = [
        'period_start' => 'date:Y-m-d',
        'period_end' => 'date:Y-m-d',
        'metrics' => 'array',
    ];

    public function user()
    {
        return $this->belongsTo(User::class);
    }
}
