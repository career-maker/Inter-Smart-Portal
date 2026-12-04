<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

// Which teams may see a predefined task template. A template with no rows here is visible to every team.
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('pm_task_catalog_teams', function (Blueprint $table) {
            $table->id();
            $table->foreignId('catalog_id')->constrained('pm_task_catalogs')->cascadeOnDelete();
            $table->foreignId('team_id')->constrained('teams')->cascadeOnDelete();
            $table->unique(['catalog_id', 'team_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('pm_task_catalog_teams');
    }
};
