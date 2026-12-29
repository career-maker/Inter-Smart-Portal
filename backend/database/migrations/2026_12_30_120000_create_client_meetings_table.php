<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Client meetings outside the office. Once approved, the time counts as working time (App\Services\ClientMeetingService). */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('client_meetings', function (Blueprint $table) {
            $table->id();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->date('date');
            $table->time('start_time'); // office time (IST)
            $table->time('end_time')->nullable(); // null = not returning that day
            $table->string('client_name');
            $table->text('purpose');
            $table->string('status', 20)->default('Pending'); // Pending, Approved, Rejected, Cancelled
            $table->text('remarks')->nullable();
            $table->foreignId('decided_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('decided_at')->nullable();
            $table->timestamps();
            $table->index(['date', 'status']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('client_meetings');
    }
};
