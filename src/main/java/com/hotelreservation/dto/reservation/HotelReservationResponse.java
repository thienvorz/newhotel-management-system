package com.hotelreservation.dto.reservation;

import com.hotelreservation.domain.enums.ReservationStatus;

import java.math.BigDecimal;
import java.time.LocalDate;

/**
 * A reservation as the hotel sees it, with who is coming and to which room.
 *
 * @param pointsUsed loyalty points that pay for part of the total, 1 cent each
 */
public record HotelReservationResponse(
        Long id,
        Long roomId,
        String roomNumber,
        String guestName,
        String guestEmail,
        LocalDate checkIn,
        LocalDate checkOut,
        int guests,
        BigDecimal totalAmount,
        long pointsUsed,
        ReservationStatus status
) {}
