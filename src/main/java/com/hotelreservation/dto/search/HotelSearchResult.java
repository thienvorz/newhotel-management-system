package com.hotelreservation.dto.search;

import java.math.BigDecimal;
import java.util.Set;

/** A hotel with rooms matching the search. Price and room count cover only those rooms. */
public record HotelSearchResult(
        Long id,
        String name,
        String description,
        String city,
        String address,
        int starRating,
        Set<String> imageUrls,
        Set<Long> amenityIds,
        BigDecimal fromPrice,
        int availableRooms
) {}
