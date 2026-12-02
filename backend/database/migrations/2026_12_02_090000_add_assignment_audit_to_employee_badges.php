<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('employee_badges', function (Blueprint $table) {
            $table->foreignId('assigned_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('assigned_at')->nullable();
            // automatic (given by the old schedule), confirmed (eligible) or override
            $table->string('assignment_type', 20)->default('automatic');
            $table->string('eligibility_status', 20)->nullable();
            $table->string('note', 500)->nullable();
            // Result under the current rules for a badge given earlier; the original record is never changed.
            $table->json('recheck')->nullable();
        });
        DB::table('employee_badges')->whereNull('assigned_at')->update(['assigned_at' => DB::raw('created_at')]);
    }

    public function down(): void
    {
        Schema::table('employee_badges', function (Blueprint $table) {
            $table->dropConstrainedForeignId('assigned_by');
            $table->dropColumn(['assigned_at', 'assignment_type', 'eligibility_status', 'note', 'recheck']);
        });
    }
};
