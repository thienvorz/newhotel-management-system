package com.hotelreservation.dto.review;

import com.hotelreservation.domain.Review;

import java.time.Instant;

/**
 * A review as anyone can see it. Must not tell who wrote it or which booking it belongs to.
 *
 * @param guest shortened, see {@link GuestName}
 */
public record ReviewResponse(
        Long id,
        String guest,
        int rating,
        String comment,
        Instant createdAt,
        Instant editedAt,
        String reply,
        Instant repliedAt
) {
    public static ReviewResponse of(ReviewRow row) {
        Review r = row.review();
        return new ReviewResponse(r.getId(), GuestName.shorten(row.guestName()), r.getRating(), r.getComment(),
                r.getCreatedAt(), r.getEditedAt(), r.getReply(), r.getRepliedAt());
    }
}
