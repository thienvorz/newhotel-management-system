package com.hotelreservation.dto.flashsale;

import com.hotelreservation.domain.enums.RoomType;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;

/** {@code roomsLeft} counts rooms nobody is paying for right now; it can rise again if a payment fails. */
public record FlashSaleResponse(
        Long id,
        Long hotelId,
        String hotelName,
        String name,
        RoomType roomType,
        int capacity,
        LocalDate checkIn,
        LocalDate checkOut,
        BigDecimal price,
        int rooms,
        long roomsLeft,
        Instant startsAt,
        Instant endsAt
) {}
