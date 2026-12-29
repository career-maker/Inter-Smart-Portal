<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

// contact_number stays the personal number; the office number, the other contact's name and family details are new.
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->string('official_number', 20)->nullable();
            $table->string('alternate_contact_name', 100)->nullable();
            $table->string('spouse_name', 100)->nullable();
            $table->string('spouse_occupation', 100)->nullable();
            $table->json('children_ages')->nullable(); // null: not said, []: no children
        });
    }

    public function down(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->dropColumn(['official_number', 'alternate_contact_name', 'spouse_name', 'spouse_occupation', 'children_ages']);
        });
    }
};
