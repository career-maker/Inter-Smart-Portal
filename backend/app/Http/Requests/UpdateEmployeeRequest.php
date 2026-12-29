<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class UpdateEmployeeRequest extends FormRequest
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

        // Treat every empty string as null so nullable rules work correctly
        // and date/email fields don't receive "" which the database rejects
        $this->merge(
            collect($all)->map(fn($v) => $v === '' ? null : $v)->toArray()
        );
    }

    public function rules(): array
    {
        $userId = $this->route('employee');

        return [
            'employee_code'              => ['sometimes', 'required', 'string', 'max:50', Rule::unique('users', 'employee_code')->ignore($userId)],
            'first_name'                 => ['sometimes', 'nullable', 'string', 'max:100'],
            'last_name'                  => ['sometimes', 'nullable', 'string', 'max:100'],
            'email'                      => ['sometimes', 'nullable', 'email', Rule::unique('users')->ignore($userId)],
            'personal_email'             => ['sometimes', 'nullable', 'string', 'email', 'max:255'],
            'contact_number'             => ['sometimes', 'nullable', 'string', 'max:20'],
            'alternate_contact_number'   => ['sometimes', 'nullable', 'string', 'max:20'],
            'official_number'            => ['sometimes', 'nullable', 'string', 'max:20'],
            'alternate_contact_name'     => ['sometimes', 'nullable', 'string', 'max:100'],
            'spouse_name'                => ['sometimes', 'nullable', 'string', 'max:100'],
            'spouse_occupation'          => ['sometimes', 'nullable', 'string', 'max:100'],
            // null: not said, []: no children, otherwise one age per child
            'children_ages'              => ['sometimes', 'nullable', 'array', 'list', 'max:15'],
            'children_ages.*'            => ['required', 'integer', 'min:0', 'max:80'],
            'designation'                => ['sometimes', 'nullable', 'string', 'max:100'],
            'joining_date'               => ['sometimes', 'nullable', 'date'],
            'dob'                        => ['sometimes', 'nullable', 'date'],
            'gender'                     => ['sometimes', 'nullable', 'in:Male,Female,Other'],
            'blood_group'                => ['sometimes', 'nullable', 'string', 'max:10'],
            'marital_status'             => ['sometimes', 'nullable', 'string', 'max:50'],
            'permanent_address'          => ['sometimes', 'nullable', 'string'],
            'current_address'            => ['sometimes', 'nullable', 'string'],
            'team_id'                    => ['sometimes', 'nullable', 'exists:teams,id'],
            'role'                       => ['sometimes', 'nullable', 'string', 'exists:roles,name'],
            'status'                     => ['sometimes', 'nullable', 'string', 'in:Active,Disabled,Resigned,Terminated'],
            'is_emergency_contact'       => ['sometimes', 'nullable', 'boolean'],
        ];
    }

    public function attributes(): array
    {
        return (new StoreEmployeeRequest())->attributes();
    }
}
