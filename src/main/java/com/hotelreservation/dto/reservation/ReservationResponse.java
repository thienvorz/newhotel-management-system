package com.hotelreservation.dto.reservation;

import com.hotelreservation.domain.enums.ReservationStatus;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;

/**
 * @param totalAmount the price of the stay
 * @param pointsUsed  loyalty points that pay for part of it, 1 cent each
 * @param amountDue   the rest, which is charged and, if need be, refunded
 */
public record ReservationResponse(
        Long id,
        Long customerId,
        Long hotelId,
        Long roomId,
        LocalDate checkIn,
        LocalDate checkOut,
        int guests,
        BigDecimal totalAmount,
        long pointsUsed,
        BigDecimal amountDue,
        ReservationStatus status,
        Instant expiresAt
) {}
