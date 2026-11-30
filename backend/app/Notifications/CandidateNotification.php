<?php

namespace App\Notifications;

use Illuminate\Notifications\Notification;

/** Tells Super Admins that a candidate answered their offer letter. */
class CandidateNotification extends Notification
{
    public function __construct(
        public string $title,
        public string $message,
        public int $candidateId
    ) {}

    public function via($notifiable): array
    {
        return ['database'];
    }

    public function toDatabase($notifiable): array
    {
        return [
            'title' => $this->title,
            'message' => $this->message,
            'event' => 'candidate_offer_response',
            'candidate_id' => $this->candidateId,
            'action_url' => '/candidates?id=' . $this->candidateId,
        ];
    }
}
