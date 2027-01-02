package com.hotelreservation.dto.loyalty;

import com.hotelreservation.domain.enums.PointsEntryType;

import java.time.Instant;

/**
 * As the customer sees it.
 *
 * @param points negative if they were spent or taken away
 * @param reason given by the admin who made an adjustment, whom the customer is not told
 */
public record PointsEntryResponse(Long id, PointsEntryType type, long points, Long reservationId, String reason, Instant createdAt) {

    public static PointsEntryResponse of(PointsEntryForAdmin e) {
        return new PointsEntryResponse(e.id(), e.type(), e.points(), e.reservationId(), e.reason(), e.createdAt());
    }
}
