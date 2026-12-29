<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class Team extends Model
{
    protected $guarded = [];

    protected static function boot()
    {
        parent::boot();

        static::creating(function ($team) {
            if (!$team->code) {
                $base = strtoupper(preg_replace('/[^A-Za-z]/', '', $team->name));
                $base = substr($base, 0, 4);
                do {
                    $code = $base . '-' . str_pad(rand(1, 9999), 4, '0', STR_PAD_LEFT);
                } while (static::where('code', $code)->exists());
                $team->code = $code;
            }
        });
    }

    public function teamLead() {
        return $this->belongsTo(User::class, 'team_lead_id');
    }

    /** They see the team's data; approvals stay with teamLead unless the approval routing names them. */
    public function secondaryLeads() {
        return $this->belongsToMany(User::class, 'team_secondary_leads');
    }

    public function members() {
        return $this->hasMany(User::class);
    }

    public function addons() {
        return $this->belongsToMany(PmAddon::class, 'pm_team_addons', 'team_id', 'addon_id')
            ->withTimestamps();
    }
}
