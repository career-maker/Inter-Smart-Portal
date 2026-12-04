<?php

namespace App\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Queue\SerializesModels;

/** Tells an employee their leave or WFH request was approved. $kind is "leave" or "WFH". */
class RequestApprovedMail extends Mailable
{
    use Queueable, SerializesModels;

    public function __construct(
        public string $kind,
        public string $firstName,
        public string $dateText,
        public string $detail = '',
    ) {}

    public function envelope(): Envelope
    {
        return new Envelope(subject: "Your {$this->kind} of {$this->dateText} has been approved");
    }

    public function content(): Content
    {
        return new Content(view: 'emails.request-approved');
    }
}
