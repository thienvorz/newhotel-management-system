package com.hotelreservation.dto.search;

import com.hotelreservation.domain.enums.RoomType;

import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.Set;

/**
 * Search criteria. Null fields are ignored so callers can mix and match filters.
 *
 * @param starRating     the lowest class of the hotel
 * @param minGuestRating the lowest average of its reviews, as shown; leaves out hotels without reviews
 */
public record HotelSearchRequest(
        String city,
        LocalDate checkIn,
        LocalDate checkOut,
        Integer guests,
        BigDecimal minPrice,
        BigDecimal maxPrice,
        Integer starRating,
        @Size(max = 50) Set<@NotNull Long> amenityIds,
        RoomType roomType,
        @DecimalMin("1") @DecimalMax("5") BigDecimal minGuestRating
) {}
