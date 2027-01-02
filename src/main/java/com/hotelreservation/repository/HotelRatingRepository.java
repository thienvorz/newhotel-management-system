package com.hotelreservation.repository;

import com.hotelreservation.dto.review.HotelRatingResponse;
import com.hotelreservation.dto.review.HotelRatingResponse.RatingCount;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.stream.IntStream;

/** How many guests gave a hotel each rating. */
@Repository
@RequiredArgsConstructor
public class HotelRatingRepository {

    private final JdbcTemplate jdbc;

    /**
     * Replaces what one review adds: null for nothing, so (null, 4) is a new review and (4, null) one
     * that was hidden or deleted. The database does the adding, on a row it locks until the end of the
     * transaction. Reading the numbers here and writing them back would lose reviews sent at the same time.
     *
     * Must be part of the transaction that changes the review, with that review locked.
     */
    @Transactional(propagation = Propagation.MANDATORY)
    public void replace(Long hotelId, Integer before, Integer after) {
        if (Objects.equals(before, after)) return;
        jdbc.update("INSERT INTO hotel_ratings (hotel_id) VALUES (?) ON CONFLICT DO NOTHING", hotelId);
        jdbc.update("""
                UPDATE hotel_ratings SET rated_1 = rated_1 + ?, rated_2 = rated_2 + ?, rated_3 = rated_3 + ?,
                    rated_4 = rated_4 + ?, rated_5 = rated_5 + ?
                WHERE hotel_id = ?""",
                change(1, before, after), change(2, before, after), change(3, before, after),
                change(4, before, after), change(5, before, after), hotelId);
    }

    private static int change(int rating, Integer before, Integer after) {
        return (after != null && after == rating ? 1 : 0) - (before != null && before == rating ? 1 : 0);
    }

    public HotelRatingResponse find(Long hotelId) {
        return jdbc.query("SELECT average, reviews, rated_1, rated_2, rated_3, rated_4, rated_5 FROM hotel_ratings WHERE hotel_id = ?",
                (rs, n) -> {
                    List<RatingCount> counts = new ArrayList<>();
                    for (int rating = 5; rating >= 1; rating--) counts.add(new RatingCount(rating, rs.getInt("rated_" + rating)));
                    return new HotelRatingResponse(rs.getBigDecimal("average"), rs.getInt("reviews"), counts);
                }, hotelId).stream().findFirst()
                .orElseGet(() -> new HotelRatingResponse(null, 0, IntStream.of(5, 4, 3, 2, 1).mapToObj(r -> new RatingCount(r, 0)).toList()));
    }
}
