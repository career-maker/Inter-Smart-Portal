<?php

namespace App\Models;

use Illuminate\Foundation\Auth\User as Authenticatable;
use Laravel\Sanctum\HasApiTokens;

/**
 * A shortlisted or selected interviewee. Signs in on the normal login page with a Sanctum token of
 * its own; CheckEmployeeStatus limits that token to the candidate-portal routes.
 */
class Candidate extends Authenticatable
{
    use HasApiTokens;

    public const STAGES = ['Shortlisted', 'Rejected', 'Selected', 'Offer Sent', 'Offer Accepted', 'Offer Declined', 'Joined'];

    protected $guarded = ['id'];

    protected $hidden = ['password'];

    protected $casts = [
        'profile' => 'array',
        'offer' => 'array',
        'offer_sent_at' => 'datetime',
        'responded_at' => 'datetime',
    ];

    public function fullName(): string
    {
        return trim("{$this->first_name} {$this->last_name}");
    }
}
