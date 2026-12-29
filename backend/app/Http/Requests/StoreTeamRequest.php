<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

class StoreTeamRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    public function rules(): array
    {
        return [
            'name' => ['required', 'string', 'max:255', 'unique:teams,name'],
            'description' => ['nullable', 'string'],
            'team_lead_id' => ['nullable', 'exists:users,id'],
            'secondary_lead_ids' => ['sometimes', 'array'],
            'secondary_lead_ids.*' => ['integer', 'exists:users,id'],
        ];
    }
}
