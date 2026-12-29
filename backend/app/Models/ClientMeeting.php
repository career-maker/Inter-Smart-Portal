<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class ClientMeeting extends Model
{
    protected $guarded = [];

    protected $casts = ['date' => 'date:Y-m-d', 'decided_at' => 'datetime'];

    public function user()
    {
        return $this->belongsTo(User::class);
    }

    public function decider()
    {
        return $this->belongsTo(User::class, 'decided_by');
    }
}
