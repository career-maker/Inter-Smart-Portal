<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class BadgeNomination extends Model
{
    protected $guarded = [];

    protected $casts = ['period_start' => 'date:Y-m-d', 'period_end' => 'date:Y-m-d', 'metrics' => 'array', 'decided_at' => 'datetime'];

    public function user()
    {
        return $this->belongsTo(User::class);
    }
}
