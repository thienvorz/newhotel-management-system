package com.hotelreservation.service;

import com.hotelreservation.AbstractIntegrationTest;
import com.hotelreservation.domain.enums.PaymentGateway;
import com.hotelreservation.domain.enums.ReservationStatus;
import com.hotelreservation.dto.reservation.ReservationRequest;
import com.hotelreservation.event.EventPublisher;
import com.hotelreservation.payment.SimulatedWebhookSender;
import com.hotelreservation.security.JwtService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

import java.time.LocalDate;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Clients can call the API without searching first, so booking must enforce what search filters on. */
@AutoConfigureMockMvc
class BookingValidationTest extends AbstractIntegrationTest {

    private static final LocalDate FRIDAY = LocalDate.of(2031, 3, 7);

    @Autowired MockMvc mockMvc;
    @Autowired JwtService jwtService;
    @Autowired ReservationService reservationService;
    @Autowired JdbcTemplate jdbc;
    @MockBean EventPublisher eventPublisher;
    @MockBean SimulatedWebhookSender webhookSender; // payments never settle here

    private Long hotelId;
    private Long roomId; // sleeps 2

    @BeforeEach
    void createRoom() {
        hotelId = jdbc.queryForObject("INSERT INTO hotels (name, city, star_rating, manager_id) VALUES ('Validation', 'Hue', 3, 2) RETURNING id", Long.class);
        roomId = jdbc.queryForObject("INSERT INTO rooms (hotel_id, room_number, room_type, capacity, price) VALUES (?, '1', 'STANDARD', 2, 1000) RETURNING id",
                Long.class, hotelId);
    }

    @Test
    void acceptsAFullRoomForTheLongestStay() throws Exception {
        book(2, FRIDAY, FRIDAY.plusDays(30)).andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("PAYMENT_PENDING"));
    }

    @Test
    void rejectsMoreGuestsThanTheRoomSleeps() throws Exception {
        book(3, FRIDAY, FRIDAY.plusDays(1)).andExpect(status().isBadRequest());
        assertNothingHeld();
    }

    @Test
    void rejectsRoomsThatAreOutOfUse() throws Exception {
        jdbc.update("UPDATE rooms SET status = 'MAINTENANCE' WHERE id = ?", roomId);
        book(2, FRIDAY, FRIDAY.plusDays(1)).andExpect(status().isConflict());
        assertNothingHeld();
    }

    @Test
    void rejectsRoomsOfDeletedHotels() throws Exception {
        jdbc.update("UPDATE hotels SET active = false WHERE id = ?", hotelId);
        book(2, FRIDAY, FRIDAY.plusDays(1)).andExpect(status().isConflict());
        assertNothingHeld();
    }

    @Test
    void rejectsStaysThatAreTooLongOrEndBeforeTheyStart() throws Exception {
        book(2, FRIDAY, FRIDAY.plusDays(31)).andExpect(status().isBadRequest());
        book(2, FRIDAY, FRIDAY).andExpect(status().isBadRequest());
        book(2, FRIDAY, FRIDAY.minusDays(1)).andExpect(status().isBadRequest());
        assertNothingHeld();
    }

    /** A client that lost the first response must still learn it has the room. */
    @Test
    void retryReturnsTheEarlierBookingEvenIfTheRoomWentOutOfUse() {
        ReservationRequest request = new ReservationRequest(roomId, FRIDAY, FRIDAY.plusDays(1), 2, PaymentGateway.STRIPE, null, 0);
        String key = UUID.randomUUID().toString();
        Long first = reservationService.book(request, 3L, key).id();
        jdbc.update("UPDATE rooms SET status = 'MAINTENANCE' WHERE id = ?", roomId);

        assertThat(reservationService.book(request, 3L, key)).satisfies(again -> {
            assertThat(again.id()).isEqualTo(first);
            assertThat(again.status()).isEqualTo(ReservationStatus.PAYMENT_PENDING);
        });
    }

    private ResultActions book(int guests, LocalDate checkIn, LocalDate checkOut) throws Exception {
        return mockMvc.perform(post("/api/v1/reservations")
                .header("Authorization", "Bearer " + jwtService.generateAccessToken("customer@hotel.com", "CUSTOMER", 0))
                .contentType(MediaType.APPLICATION_JSON).content("""
                        {"roomId":%d,"checkIn":"%s","checkOut":"%s","guests":%d,"gateway":"STRIPE"}"""
                        .formatted(roomId, checkIn, checkOut, guests)));
    }

    private void assertNothingHeld() {
        assertThat(jdbc.queryForObject("SELECT count(*) FROM reservations WHERE room_id = ?", Long.class, roomId)).isZero();
        assertThat(jdbc.queryForObject("SELECT count(*) FROM room_inventory WHERE room_id = ?", Long.class, roomId)).isZero();
    }
}
