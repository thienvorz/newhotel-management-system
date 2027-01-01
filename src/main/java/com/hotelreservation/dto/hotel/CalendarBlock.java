package com.hotelreservation.dto.hotel;

import com.hotelreservation.domain.enums.ReservationStatus;

import java.time.LocalDate;

/**
 * Nights of one room taken by one reservation or one flash sale, both ends included and cut off at
 * the ends of the calendar. Without a {@code reservationId} they are held for the flash sale and not
 * sold; with both ids, the room was bought in that sale.
 */
public record CalendarBlock(
        Long roomId,
        LocalDate firstNight,
        LocalDate lastNight,
        Long reservationId,
        ReservationStatus reservationStatus,
        String guestName,
        Long flashSaleId,
        String flashSaleName
) {}
