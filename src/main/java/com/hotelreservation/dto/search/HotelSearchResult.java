package com.hotelreservation.dto.search;

import com.hotelreservation.dto.hotel.PhotoResponse;

import java.math.BigDecimal;
import java.util.Set;

/**
 * A hotel with rooms matching the search. Price and room count cover only those rooms. Cached in
 * Redis as JSON: after changing it, raise the number in the key, see SearchService.
 *
 * @param starRating  the class of the hotel
 * @param guestRating the average of its reviews with one decimal, null if it has none
 * @param coverPhoto  null if the hotel has no photos
 */
public record HotelSearchResult(
        Long id,
        String name,
        String description,
        String city,
        String address,
        int starRating,
        BigDecimal guestRating,
        int reviews,
        PhotoResponse coverPhoto,
        Set<Long> amenityIds,
        BigDecimal fromPrice,
        int availableRooms
) {}
