package com.hotelreservation.dto.review;

import com.hotelreservation.domain.Review;

import java.time.Instant;
import java.time.LocalDate;

/**
 * A review as the hotel and admins see it, with whose stay it is about.
 *
 * @param hiddenReason why an admin has hidden it from guests, null if they see it
 * @param version      to be sent back with the reply
 */
public record HotelReviewResponse(
        Long id,
        Long reservationId,
        String guestName,
        LocalDate checkIn,
        LocalDate checkOut,
        int rating,
        String comment,
        Instant createdAt,
        Instant editedAt,
        String reply,
        Instant repliedAt,
        String hiddenReason,
        long version
) {
    public static HotelReviewResponse of(ReviewRow row) {
        Review r = row.review();
        return new HotelReviewResponse(r.getId(), r.getReservationId(), row.guestName(), row.checkIn(), row.checkOut(),
                r.getRating(), r.getComment(), r.getCreatedAt(), r.getEditedAt(), r.getReply(), r.getRepliedAt(),
                r.getHiddenReason(), r.getVersion());
    }
}
