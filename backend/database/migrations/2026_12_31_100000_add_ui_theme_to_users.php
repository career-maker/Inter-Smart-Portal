<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasColumn('users', 'ui_theme')) {
            return;
        }
        Schema::table('users', function (Blueprint $table) {
            // The person's own portal theme; empty = the company theme from Customization.
            $table->string('ui_theme', 40)->nullable();
        });
    }

    public function down(): void
    {
        if (Schema::hasColumn('users', 'ui_theme')) {
            Schema::table('users', function (Blueprint $table) {
                $table->dropColumn('ui_theme');
            });
        }
    }
};
