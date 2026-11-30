<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('employee_badges', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained('users')->cascadeOnDelete();
            $table->string('badge', 40);
            $table->date('period_start');
            $table->date('period_end');
            $table->json('metrics')->nullable();
            $table->foreignId('recognition_id')->nullable()->constrained('recognitions')->nullOnDelete();
            $table->unsignedBigInteger('community_post_id')->nullable();
            $table->timestamps();

            // One badge of a kind per person per period: the award job can run again safely.
            $table->unique(['user_id', 'badge', 'period_start']);
            $table->index(['period_start', 'period_end']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('employee_badges');
    }
};
