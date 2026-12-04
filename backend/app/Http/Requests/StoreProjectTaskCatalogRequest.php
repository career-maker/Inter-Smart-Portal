<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class StoreProjectTaskCatalogRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    public function rules(): array
    {
        return [
            'name' => [
                'required',
                'string',
                'max:255',
                Rule::unique('pm_task_catalogs', 'name')->whereNull('deleted_at'),
            ],
            'category' => ['nullable', 'string', 'max:255'],
            'description' => ['nullable', 'string', 'max:5000'],
            'team_ids' => ['sometimes', 'nullable', 'array'],
            'team_ids.*' => ['integer', 'exists:teams,id'],
            'is_active' => ['nullable', 'boolean'],
        ];
    }
}
