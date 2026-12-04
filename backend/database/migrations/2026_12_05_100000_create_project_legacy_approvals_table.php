<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Projects that were added to the tracker before the Sales -> Accounts -> Project Office flow existed. Sales approves them first,
 * then Accounts; once Accounts approves, the project reaches the Project Office. Add-only: nothing existing is changed.
 */
return new class extends Migration {
    public function up(): void
    {
        Schema::create('project_legacy_approvals', function (Blueprint $table) {
            $table->id();
            $table->foreignId('project_id')->unique()->constrained('pm_projects')->cascadeOnDelete();
            $table->foreignId('sales_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('sales_at')->nullable();
            $table->foreignId('accounts_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('accounts_at')->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('project_legacy_approvals');
    }
};
