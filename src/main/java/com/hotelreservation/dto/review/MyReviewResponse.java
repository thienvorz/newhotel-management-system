package com.hotelreservation.dto.review;

import com.hotelreservation.domain.Review;

import java.time.Instant;
import java.time.LocalDate;

/**
 * What the guest of a booking can do about its review, and what they wrote.
 *
 * @param canWrite   whether it can be written or changed now
 * @param writeUntil the last day for that
 * @param deleted    once deleted, there is no second review for the same booking
 * @param review     null if there is none or it was deleted
 */
public record MyReviewResponse(boolean canWrite, LocalDate writeUntil, boolean deleted, MyReview review) {

    /** @param hiddenReason why an admin has hidden it, null if everyone sees it */
    public record MyReview(
            int rating,
            String comment,
            Instant createdAt,
            Instant editedAt,
            String reply,
            Instant repliedAt,
            String hiddenReason,
            long version
    ) {
        public static MyReview of(Review r) {
            return new MyReview(r.getRating(), r.getComment(), r.getCreatedAt(), r.getEditedAt(),
                    r.getReply(), r.getRepliedAt(), r.getHiddenReason(), r.getVersion());
        }
    }
}
