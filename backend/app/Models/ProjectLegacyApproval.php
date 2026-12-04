<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

class ProjectLegacyApproval extends Model
{
    protected $table = 'project_legacy_approvals';
    protected $guarded = [];
    protected $casts = ['sales_at' => 'datetime', 'accounts_at' => 'datetime'];

    public function project()
    {
        return $this->belongsTo(Project::class);
    }

    public function salesUser()
    {
        return $this->belongsTo(User::class, 'sales_user_id');
    }
}
