<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

class StoreEmployeeRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    protected function prepareForValidation(): void
    {
        $all = $this->all();
        if (array_key_exists('team_id', $all) && ($all['team_id'] === 'none' || $all['team_id'] === '' || $all['team_id'] === 0 || $all['team_id'] === '0')) {
            $all['team_id'] = null;
        }

        $this->merge(
            collect($all)->map(fn($v) => $v === '' ? null : $v)->toArray()
        );
    }

    public function rules(): array
    {
        $employeeCodeRule = ['required', 'string', 'max:50'];

        // Only add unique rule if employee_code is provided and not empty
        if ($this->filled('employee_code')) {
            // Check uniqueness only among non-null values
            $employeeCodeRule[] = function ($attribute, $value, $fail) {
                $exists = \App\Models\User::where('employee_code', $value)
                    ->where('employee_code', '!=', null)
                    ->exists();
                if ($exists) {
                    $fail('The employee code has already been taken.');
                }
            };
        }

        return [
            'employee_code'              => $employeeCodeRule,
            'first_name'                 => ['required', 'string', 'max:100'],
            'last_name'                  => ['nullable', 'string', 'max:100'],
            'email'                      => ['required', 'email', 'unique:users,email'],
            'personal_email'             => ['nullable', 'email'],
            'contact_number'             => ['nullable', 'string', 'max:20'],
            'alternate_contact_number'   => ['nullable', 'string', 'max:20'],
            'official_number'            => ['nullable', 'string', 'max:20'],
            'alternate_contact_name'     => ['nullable', 'string', 'max:100'],
            'spouse_name'                => ['nullable', 'string', 'max:100'],
            'spouse_occupation'          => ['nullable', 'string', 'max:100'],
            // null: not said, []: no children, otherwise one age per child
            'children_ages'              => ['nullable', 'array', 'list', 'max:15'],
            'children_ages.*'            => ['required', 'integer', 'min:0', 'max:80'],
            'designation'                => ['nullable', 'string', 'max:100'],
            'joining_date'               => ['nullable', 'date'],
            'dob'                        => ['nullable', 'date'],
            'gender'                     => ['nullable', 'in:Male,Female,Other'],
            'blood_group'                => ['nullable', 'string', 'max:10'],
            'marital_status'             => ['nullable', 'string', 'max:50'],
            'permanent_address'          => ['nullable', 'string'],
            'current_address'            => ['nullable', 'string'],
            'team_id'                    => ['nullable', 'exists:teams,id'],
            'role'                       => ['nullable', 'string', 'exists:roles,name'],
            'password'                   => ['nullable', 'string', 'min:10'],
            'is_emergency_contact'       => ['sometimes', 'nullable', 'boolean'],
        ];
    }

    public function attributes(): array
    {
        return ['contact_number' => 'personal number', 'alternate_contact_number' => 'alternative contact number', 'alternate_contact_name' => 'alternative contact name', 'children_ages.*' => "child's age"];
    }
}
