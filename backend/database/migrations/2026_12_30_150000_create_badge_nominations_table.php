<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Star awards proposed by the system; nothing is given until a Super Admin approves (App\Services\BadgeService). */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('badge_nominations', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->string('badge', 40);
            $table->date('period_start');
            $table->date('period_end');
            $table->json('metrics')->nullable();
            $table->string('status', 20)->default('Pending'); // Pending, Approved, Rejected
            $table->foreignId('awarded_user_id')->nullable()->constrained('users')->nullOnDelete(); // differs from user_id when the Super Admin changed the person
            $table->foreignId('decided_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('decided_at')->nullable();
            $table->timestamps();
            // Nominated once per award and period, so the job can run again and a rejection stays.
            $table->unique(['user_id', 'badge', 'period_start']);
            $table->index('status');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('badge_nominations');
    }
};
