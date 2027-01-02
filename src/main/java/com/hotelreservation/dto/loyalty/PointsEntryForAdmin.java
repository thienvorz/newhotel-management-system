package com.hotelreservation.dto.loyalty;

import com.hotelreservation.domain.enums.PointsEntryType;

import java.time.Instant;

/** With the admin who made an adjustment; null for all other entries. */
public record PointsEntryForAdmin(Long id, PointsEntryType type, long points, Long reservationId, String reason, Instant createdAt,
                                  String adjustedBy, String adjustedByEmail) {}
