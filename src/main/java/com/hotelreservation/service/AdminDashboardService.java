package com.hotelreservation.service;

import com.hotelreservation.dto.admin.DashboardResponse;
import com.hotelreservation.dto.admin.DashboardResponse.TopHotel;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.util.List;

/** Totals are computed by the database, so the page costs the same however many bookings there are. */
@Service
@RequiredArgsConstructor
public class AdminDashboardService {

    /** Occupancy is the share of rooms booked tonight. Deleted hotels only count towards past money and bookings. */
    private static final String TOTALS = """
            SELECT (SELECT count(*) FROM hotels WHERE active) AS hotels,
                   (SELECT count(*) FROM rooms r JOIN hotels h ON h.id = r.hotel_id WHERE h.active) AS rooms,
                   (SELECT count(*) FROM room_inventory i JOIN rooms r ON r.id = i.room_id JOIN hotels h ON h.id = r.hotel_id
                    WHERE h.active AND i.booked AND i.stay_date = ?) AS booked_tonight,
                   (SELECT coalesce(sum(amount), 0) FROM payments WHERE status = 'SUCCESS') AS revenue,
                   count(*) AS reservations,
                   count(*) FILTER (WHERE status IN ('CONFIRMED', 'CHECKED_IN') AND check_out > ?) AS active,
                   count(*) FILTER (WHERE status = 'CANCELLED') AS cancelled
            FROM reservations""";

    private static final String TOP_HOTELS = """
            SELECT h.id, h.name, count(*) AS bookings
            FROM reservations r JOIN hotels h ON h.id = r.hotel_id
            WHERE h.active AND r.status IN ('CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT', 'COMPLETED')
            GROUP BY h.id ORDER BY bookings DESC, h.id LIMIT 5""";

    private final JdbcTemplate jdbc;

    @Transactional(readOnly = true)
    public DashboardResponse dashboard() {
        LocalDate today = LocalDate.now();
        List<TopHotel> top = jdbc.query(TOP_HOTELS,
                (rs, n) -> new TopHotel(rs.getLong("id"), rs.getString("name"), rs.getLong("bookings")));
        return jdbc.queryForObject(TOTALS, (rs, n) -> new DashboardResponse(
                rs.getLong("hotels"), rs.getLong("rooms"), rs.getLong("active"), rs.getBigDecimal("revenue"),
                ratio(rs.getLong("cancelled"), rs.getLong("reservations")),
                ratio(rs.getLong("booked_tonight"), rs.getLong("rooms")), top), today, today);
    }

    private static double ratio(long part, long whole) {
        return whole == 0 ? 0 : Math.round(10_000.0 * part / whole) / 10_000.0;
    }
}
