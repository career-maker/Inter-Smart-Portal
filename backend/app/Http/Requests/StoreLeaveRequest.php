<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

class StoreLeaveRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    public function rules(): array
    {
        return [
            'leave_type_id'   => 'required|exists:leave_types,id',
            // Sick leave can be applied up to 7 days later, to replace an automatic LOP day
            'start_date'      => 'required|date|after_or_equal:' . (\App\Models\LeaveType::whereKey($this->input('leave_type_id'))->where('name', 'like', '%Sick%')->exists() ? 'today -7 days' : 'today'),
            'end_date'        => 'required|date|after_or_equal:start_date',
            'reason'          => 'required|string|max:1000',
            'attachment_link' => 'nullable|url|max:2048',
            'duration_type'   => 'nullable|string|in:Full,Half-Morning,Half-Afternoon',
        ];
    }
}
