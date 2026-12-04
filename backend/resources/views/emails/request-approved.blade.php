@extends('emails.layout')
@section('title', 'Request approved')
@section('body')
<p>Hi {{ $firstName }},</p>
<p>Your {{ $kind }} of <strong>{{ $dateText }}</strong> has been approved.@if($detail) ({{ $detail }})@endif</p>
<p><a href="{{ config('app.frontend_url', 'https://www.workplace.intersmart.in') }}/leaves" class="btn">View my requests</a></p>
@endsection
