package com.hotelreservation.repository;

import com.hotelreservation.dto.PageResponse;
import com.hotelreservation.dto.hotel.PhotoResponse;
import com.hotelreservation.dto.search.HotelSearchRequest;
import com.hotelreservation.dto.search.HotelSearchResult;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/** Availability search in SQL: always three queries, however many hotels are on the page. */
@Repository
@RequiredArgsConstructor
public class HotelSearchRepository {

    /** The class of a hotel is its star rating; the guest rating comes from reviews. */
    public enum Order {
        CLASS_DESC("star_rating DESC"), CLASS_ASC("star_rating ASC"),
        GUEST_RATING_DESC("score DESC"), GUEST_RATING_ASC("score ASC"),
        PRICE_ASC("from_price ASC"), PRICE_DESC("from_price DESC");

        private final String sql;
        Order(String sql) { this.sql = sql; }
    }

    private record Row(Long id, String name, String description, String city, String address,
                       int starRating, BigDecimal guestRating, int reviews, BigDecimal fromPrice, int availableRooms, long total) {}

    private final NamedParameterJdbcTemplate jdbc;

    @Transactional(readOnly = true)
    public PageResponse<HotelSearchResult> search(HotelSearchRequest c, int page, int size, Order order) {
        List<Row> rows = findHotels(c, (long) page * size, size, order);
        long total = !rows.isEmpty() ? rows.get(0).total()
                : page == 0 ? 0
                : findHotels(c, 0, 1, order).stream().findFirst().map(Row::total).orElse(0L); // past the last page

        List<Long> ids = rows.stream().map(Row::id).toList();
        Map<Long, PhotoResponse> covers = coversOf(ids);
        Map<Long, Set<Long>> amenities = amenitiesOf(ids);

        List<HotelSearchResult> content = rows.stream().map(r -> new HotelSearchResult(
                r.id(), r.name(), r.description(), r.city(), r.address(), r.starRating(),
                r.guestRating(), r.reviews(),
                covers.get(r.id()), amenities.getOrDefault(r.id(), Set.of()),
                r.fromPrice(), r.availableRooms())).toList();
        int totalPages = (int) ((total + size - 1) / size);
        return new PageResponse<>(content, page, size, total, totalPages, page + 1 >= totalPages);
    }

    /** Only the given filters end up in the SQL, so Postgres can plan for what was really asked. */
    private List<Row> findHotels(HotelSearchRequest c, long offset, int limit, Order order) {
        MapSqlParameterSource params = new MapSqlParameterSource().addValue("offset", offset).addValue("limit", limit);
        StringBuilder where = new StringBuilder("h.active AND r.status = 'AVAILABLE'");
        if (c.city() != null) {
            where.append(" AND lower(h.city) = lower(:city)");
            params.addValue("city", c.city());
        }
        if (c.starRating() != null) {
            where.append(" AND h.star_rating >= :stars");
            params.addValue("stars", c.starRating());
        }
        if (c.minGuestRating() != null) {
            where.append(" AND g.average >= :minGuestRating"); // rounded as shown: "4.0" belongs to "4 or more"
            params.addValue("minGuestRating", c.minGuestRating());
        }
        if (c.guests() != null) {
            where.append(" AND r.capacity >= :guests");
            params.addValue("guests", c.guests());
        }
        if (c.minPrice() != null) {
            where.append(" AND r.price >= :minPrice");
            params.addValue("minPrice", c.minPrice());
        }
        if (c.maxPrice() != null) {
            where.append(" AND r.price <= :maxPrice");
            params.addValue("maxPrice", c.maxPrice());
        }
        if (c.roomType() != null) {
            where.append(" AND r.room_type = :roomType");
            params.addValue("roomType", c.roomType().name());
        }
        if (c.amenityIds() != null && !c.amenityIds().isEmpty()) {
            where.append(" AND (SELECT count(*) FROM hotel_amenities a WHERE a.hotel_id = h.id AND a.amenity_id IN (:amenities)) = :amenityCount");
            params.addValue("amenities", c.amenityIds()).addValue("amenityCount", c.amenityIds().size());
        }
        if (c.checkIn() != null) {
            // Nights are [checkIn, checkOut): the checkout day may be someone else's first night.
            where.append(" AND NOT EXISTS (SELECT 1 FROM room_inventory i WHERE i.room_id = r.id AND i.booked"
                    + " AND i.stay_date >= :checkIn AND i.stay_date < :checkOut)");
            params.addValue("checkIn", c.checkIn()).addValue("checkOut", c.checkOut());
        }
        // Hotel columns are joined after paging, so sorting doesn't carry long descriptions around.
        // Without reviews the score is 3.5, as in hotel_ratings with all numbers at 0, see V12.
        String sql = """
                SELECT h.id, h.name, h.description, h.city, h.address, h.star_rating, m.average, m.reviews, m.from_price, m.rooms, m.total
                FROM (SELECT h.id, h.star_rating, g.average, coalesce(g.reviews, 0) AS reviews, coalesce(g.score, 3.5) AS score,
                             min(r.price) AS from_price, count(*) AS rooms, count(*) OVER () AS total
                      FROM hotels h JOIN rooms r ON r.hotel_id = h.id LEFT JOIN hotel_ratings g ON g.hotel_id = h.id
                      WHERE %1$s
                      GROUP BY h.id, g.hotel_id
                      ORDER BY %2$s, h.id LIMIT :limit OFFSET :offset) m
                JOIN hotels h ON h.id = m.id
                ORDER BY m.%2$s, h.id""".formatted(where, order.sql);
        return jdbc.query(sql, params, (rs, n) -> new Row(rs.getLong("id"), rs.getString("name"),
                rs.getString("description"), rs.getString("city"), rs.getString("address"), rs.getInt("star_rating"),
                rs.getBigDecimal("average"), rs.getInt("reviews"),
                rs.getBigDecimal("from_price"), rs.getInt("rooms"), rs.getLong("total")));
    }

    private Map<Long, PhotoResponse> coversOf(List<Long> hotelIds) {
        Map<Long, PhotoResponse> byHotel = new HashMap<>();
        if (!hotelIds.isEmpty()) {
            jdbc.query("""
                    SELECT DISTINCT ON (hotel_id) hotel_id, image_id, width, height FROM hotel_photos
                    WHERE hotel_id IN (:ids) ORDER BY hotel_id, position""", Map.of("ids", hotelIds), rs -> {
                byHotel.put(rs.getLong(1), PhotoResponse.of(rs.getObject(2, UUID.class), rs.getInt(3), rs.getInt(4)));
            });
        }
        return byHotel;
    }

    private Map<Long, Set<Long>> amenitiesOf(List<Long> hotelIds) {
        Map<Long, Set<Long>> byHotel = new HashMap<>();
        if (!hotelIds.isEmpty()) {
            jdbc.query("SELECT hotel_id, amenity_id FROM hotel_amenities WHERE hotel_id IN (:ids)", Map.of("ids", hotelIds), rs -> {
                byHotel.computeIfAbsent(rs.getLong(1), id -> new HashSet<>()).add(rs.getLong(2));
            });
        }
        return byHotel;
    }
}
