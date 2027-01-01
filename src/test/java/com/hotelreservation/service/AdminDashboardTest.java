package com.hotelreservation.service;

import com.hotelreservation.AbstractIntegrationTest;
import com.hotelreservation.dto.admin.DashboardResponse;
import com.hotelreservation.dto.admin.DashboardResponse.TopHotel;
import com.hotelreservation.scheduler.CleanupJob;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.jdbc.core.JdbcTemplate;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;

@AutoConfigureMockMvc // unused here; same configuration as other tests, so the context is shared
class AdminDashboardTest extends AbstractIntegrationTest {

    private static final LocalDate TODAY = LocalDate.now();

    @Autowired AdminDashboardService dashboardService;
    @Autowired CleanupJob cleanupJob;
    @Autowired JdbcTemplate jdbc;

    /** Other tests share the database, so this compares before and after. */
    @Test
    void countsMoneyBookingsAndRoomsTakenTonight() {
        DashboardResponse before = dashboardService.dashboard();
        Long hotel = insert("INSERT INTO hotels (name, city, star_rating, manager_id) VALUES ('Popular', 'Hue', 3, 2) RETURNING id");
        Long room = insert("INSERT INTO rooms (hotel_id, room_number, room_type, capacity, price) VALUES (?, '1', 'STANDARD', 2, 100) RETURNING id", hotel);
        insert("INSERT INTO rooms (hotel_id, room_number, room_type, capacity, price) VALUES (?, '2', 'STANDARD', 2, 100) RETURNING id", hotel);

        for (int i = 1; i <= 50; i++) reservation(hotel, room, "CONFIRMED", TODAY.minusDays(i + 1), TODAY.minusDays(i), "SUCCESS"); // over
        reservation(hotel, room, "CONFIRMED", TODAY, TODAY.plusDays(1), "SUCCESS");
        jdbc.update("INSERT INTO room_inventory (room_id, stay_date, booked) VALUES (?, ?, true)", room, TODAY);
        reservation(hotel, room, "CANCELLED", TODAY, TODAY.plusDays(1), "REFUNDED");

        DashboardResponse after = dashboardService.dashboard();
        assertThat(after.totalHotels() - before.totalHotels()).isEqualTo(1);
        assertThat(after.totalRooms() - before.totalRooms()).isEqualTo(2);
        assertThat(after.activeReservations() - before.activeReservations()).isEqualTo(1);
        assertThat(after.totalRevenue().subtract(before.totalRevenue())).isEqualByComparingTo("5100");
        assertThat(after.occupancyRate() * after.totalRooms() - before.occupancyRate() * before.totalRooms())
                .isCloseTo(1, org.assertj.core.data.Offset.offset(0.05));
        assertThat(after.cancellationRate()).isBetween(0.0001, 0.9999);
        assertThat(after.mostBookedHotels()).first().isEqualTo(new TopHotel(hotel, "Popular", 51));

        jdbc.update("UPDATE hotels SET active = false WHERE id = ?", hotel);
        DashboardResponse deleted = dashboardService.dashboard();
        assertThat(deleted.totalHotels()).isEqualTo(before.totalHotels());
        assertThat(deleted.occupancyRate()).isEqualTo(before.occupancyRate());
        assertThat(deleted.mostBookedHotels()).extracting(TopHotel::hotelId).doesNotContain(hotel);
    }

    @Test
    void cleanupDeletesOnlyWhatIsNoLongerNeeded() {
        String id = UUID.randomUUID().toString();
        token(id + "-expired", "- interval '1 day'", false);
        token(id + "-used", "+ interval '1 day'", true); // still needed to notice theft
        token(id + "-valid", "+ interval '1 day'", false);
        jdbc.update("INSERT INTO payment_webhook_events (event_id, received_at) VALUES (?, now() - interval '31 days')", id + "-old");
        jdbc.update("INSERT INTO payment_webhook_events (event_id, received_at) VALUES (?, now() - interval '29 days')", id + "-new");

        cleanupJob.deleteOldRecords();

        assertThat(strings("SELECT token FROM refresh_tokens WHERE token LIKE ?", id)).containsExactlyInAnyOrder(id + "-used", id + "-valid");
        assertThat(strings("SELECT event_id FROM payment_webhook_events WHERE event_id LIKE ?", id)).containsExactly(id + "-new");
    }

    private void reservation(Long hotel, Long room, String status, LocalDate checkIn, LocalDate checkOut, String payment) {
        Long id = insert("INSERT INTO reservations (customer_id, hotel_id, room_id, check_in, check_out, guests, total_amount, status) "
                + "VALUES (3, ?, ?, ?, ?, 2, 100, ?) RETURNING id", hotel, room, checkIn, checkOut, status);
        jdbc.update("INSERT INTO payments (reservation_id, gateway, amount, status) VALUES (?, 'STRIPE', 100, ?)", id, payment);
    }

    private void token(String token, String expiry, boolean revoked) {
        jdbc.update("INSERT INTO refresh_tokens (user_id, token, expires_at, revoked) VALUES (3, ?, (now() AT TIME ZONE 'utc') " + expiry + ", ?)", token, revoked);
    }

    private List<String> strings(String sql, String prefix) {
        return jdbc.queryForList(sql, String.class, prefix + "%");
    }

    private Long insert(String sql, Object... args) {
        return jdbc.queryForObject(sql, Long.class, args);
    }
}
