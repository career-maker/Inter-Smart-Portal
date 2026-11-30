<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Candidates (shortlisted / selected interviewees). Kept out of `users` on purpose so they never
 * appear in employee lists, chats, reports or team pages; a user row is created only when the
 * Super Admin marks them "Start working".
 */
return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('candidates')) {
            return;
        }
        Schema::create('candidates', function (Blueprint $table) {
            $table->id();
            $table->string('first_name', 100);
            $table->string('last_name', 100)->nullable();
            $table->string('email')->unique();
            $table->string('password');
            $table->string('applied_role', 150);
            // Shortlisted, Rejected, Selected, Offer Sent, Offer Accepted, Offer Declined, Joined
            $table->string('stage', 30)->default('Shortlisted')->index();
            $table->json('profile')->nullable();      // the same fields as the employee form
            $table->json('offer')->nullable();        // offer letter details
            $table->timestamp('offer_sent_at')->nullable();
            $table->timestamp('responded_at')->nullable();
            $table->text('decline_reason')->nullable();
            $table->foreignId('user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('candidates');
    }
};
