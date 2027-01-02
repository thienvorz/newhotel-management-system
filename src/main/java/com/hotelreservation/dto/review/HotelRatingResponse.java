package com.hotelreservation.dto.review;

import java.math.BigDecimal;
import java.util.List;

/**
 * What guests think of a hotel, not its class (starRating).
 *
 * @param average with one decimal, null without reviews
 * @param counts  how many gave each rating, from 5 down to 1
 */
public record HotelRatingResponse(BigDecimal average, int reviews, List<RatingCount> counts) {

    public record RatingCount(int rating, int reviews) {}
}
