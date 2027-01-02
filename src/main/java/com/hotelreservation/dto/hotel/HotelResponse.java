package com.hotelreservation.dto.hotel;

import java.util.List;
import java.util.Set;

/**
 * Cached in Redis as JSON: after changing it, raise the number in CacheConfig.
 *
 * @param checkInTime  the earliest, as HH:mm on the hotel's own clock
 * @param checkOutTime the latest, as HH:mm on the hotel's own clock
 * @param version      to be sent back when changing the hotel
 * @param photos       the cover first
 * @param photosVersion to be sent back when changing the order of the photos
 */
public record HotelResponse(
        Long id,
        String name,
        String description,
        String city,
        String address,
        int starRating,
        String phone,
        String checkInTime,
        String checkOutTime,
        String houseRules,
        boolean active,
        Set<Long> amenityIds,
        long version,
        List<PhotoResponse> photos,
        long photosVersion
) {}
