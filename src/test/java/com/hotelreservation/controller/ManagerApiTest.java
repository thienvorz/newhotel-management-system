package com.hotelreservation.controller;

import com.hotelreservation.AbstractIntegrationTest;
import com.hotelreservation.event.EventPublisher;
import com.hotelreservation.payment.SimulatedWebhookSender;
import com.hotelreservation.security.JwtService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.greaterThan;
import static org.springframework.http.HttpMethod.GET;
import static org.springframework.http.HttpMethod.POST;
import static org.springframework.http.HttpMethod.PUT;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@AutoConfigureMockMvc
class ManagerApiTest extends AbstractIntegrationTest {

    private static final LocalDate TODAY = LocalDate.now();
    private static final String ROOM = """
            {"roomNumber":"%s","roomType":"SUITE","capacity":4,"price":%s,"features":"Sea view","version":0}""";

    @Autowired MockMvc mockMvc;
    @Autowired JwtService jwtService;
    @Autowired JdbcTemplate jdbc;
    @MockBean EventPublisher eventPublisher;
    @MockBean SimulatedWebhookSender webhookSender;

    /** New managers per test, so each sees only the hotels made here. */
    private String owner;
    private String rival;
    private String customer;
    private Long hotel;
    private Long room;
    private Long rivalHotel;
    private Long rivalRoom;

    @BeforeEach
    void createHotels() {
        String ownerEmail = UUID.randomUUID() + "@owner.com";
        String rivalEmail = UUID.randomUUID() + "@rival.com";
        hotel = hotel("Mine", user(ownerEmail));
        rivalHotel = hotel("Theirs", user(rivalEmail));
        room = room(hotel, "101");
        rivalRoom = room(rivalHotel, "101");
        owner = jwtService.generateAccessToken(ownerEmail, "HOTEL_MANAGER", 0);
        rival = jwtService.generateAccessToken(rivalEmail, "HOTEL_MANAGER", 0);
        customer = jwtService.generateAccessToken("customer@hotel.com", "CUSTOMER", 0);
    }

    @Test
    void managersListOnlyTheirOwnHotels() throws Exception {
        send(GET, "/api/v1/manager/hotels", owner, null).andExpect(status().isOk())
                .andExpect(jsonPath("$.content[*].name").value(contains("Mine")));
        send(GET, "/api/v1/manager/hotels?size=1", jwtService.generateAccessToken("admin@hotel.com", "ADMIN", 0), null)
                .andExpect(status().isOk()).andExpect(jsonPath("$.totalElements").value(greaterThan(2)));
        send(GET, "/api/v1/manager/hotels?size=1000", owner, null).andExpect(status().isBadRequest());
    }

    @Test
    void onlyTheHotelsManagerGetsIn() throws Exception {
        Long stay = reservation(hotel, room, "CONFIRMED", 0, 2);
        List<Object[]> calls = List.of(
                new Object[]{PUT, "/api/v1/hotels/" + hotel + "/rooms/" + room, ROOM.formatted("1", "1")},
                new Object[]{PUT, "/api/v1/hotels/" + hotel + "/rooms/" + room + "/status", "{\"status\":\"MAINTENANCE\"}"},
                new Object[]{GET, desk(hotel, ""), null},
                new Object[]{POST, desk(hotel, "/" + stay + "/check-in"), null},
                new Object[]{POST, desk(hotel, "/" + stay + "/check-out"), null});
        for (Object[] c : calls) {
            send((HttpMethod) c[0], (String) c[1], rival, (String) c[2]).andExpect(status().isForbidden());
            send((HttpMethod) c[0], (String) c[1], customer, (String) c[2]).andExpect(status().isForbidden());
            send((HttpMethod) c[0], (String) c[1], null, (String) c[2]).andExpect(status().isUnauthorized());
        }
        assertThat(statusOf(stay)).isEqualTo("CONFIRMED");
    }

    /** A manager names their own hotel in the address but someone else's room or guest. */
    @Test
    void otherHotelsCannotBeReachedThroughYourOwn() throws Exception {
        Long rivalStay = reservation(rivalHotel, rivalRoom, "CONFIRMED", 0, 2);

        send(PUT, "/api/v1/hotels/" + hotel + "/rooms/" + rivalRoom, owner, ROOM.formatted("1", "1")).andExpect(status().isNotFound());
        send(PUT, "/api/v1/hotels/" + hotel + "/rooms/" + rivalRoom + "/status", owner, "{\"status\":\"MAINTENANCE\"}").andExpect(status().isNotFound());
        send(POST, desk(hotel, "/" + rivalStay + "/check-in"), owner, null).andExpect(status().isNotFound());
        assertThat(statusOf(rivalStay)).isEqualTo("CONFIRMED");
    }

    @Test
    void priceChangesApplyToNewBookingsAndNeverSilently() throws Exception {
        Long before = reservation(hotel, room, "CONFIRMED", 5, 6);

        send(PUT, "/api/v1/hotels/" + hotel + "/rooms/" + room, owner, ROOM.formatted("201", "2500.50")).andExpect(status().isOk())
                .andExpect(jsonPath("$.roomNumber").value("201")).andExpect(jsonPath("$.price").value(2500.50))
                .andExpect(jsonPath("$.capacity").value(4)).andExpect(jsonPath("$.features").value("Sea view"));

        book(10, "1000").andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value("The price has changed, the stay now costs 2500.50"));
        book(10, "2500.5").andExpect(status().isOk()).andExpect(jsonPath("$.totalAmount").value(2500.50));
        book(20, "null").andExpect(status().isOk());
        assertThat(jdbc.queryForObject("SELECT total_amount FROM reservations WHERE id = ?", java.math.BigDecimal.class, before)).isEqualByComparingTo("1000");
    }

    @Test
    void roomNumbersStayUniqueWhenChanged() throws Exception {
        room(hotel, "102");
        send(PUT, "/api/v1/hotels/" + hotel + "/rooms/" + room, owner, ROOM.formatted("102", "1000")).andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value("This hotel already has a room with that number"));
    }

    @Test
    void roomsOutOfUseCannotBeBookedUntilTheyReturn() throws Exception {
        String status = "/api/v1/hotels/" + hotel + "/rooms/" + room + "/status";
        send(PUT, status, owner, "{\"status\":\"MAINTENANCE\"}").andExpect(status().isOk()).andExpect(jsonPath("$.status").value("MAINTENANCE"));
        book(10, "null").andExpect(status().isConflict());

        send(PUT, status, owner, "{\"status\":\"AVAILABLE\"}").andExpect(status().isOk());
        book(10, "null").andExpect(status().isOk());

        send(PUT, status, owner, "{\"status\":\"OCCUPIED\"}").andExpect(status().isBadRequest());
        send(PUT, status, owner, "{}").andExpect(status().isBadRequest());
    }

    @Test
    void listsStaysTouchingThePeriod() throws Exception {
        reservation(hotel, room, "CHECKED_OUT", -5, -1);
        Long leavesToday = reservation(hotel, room, "CHECKED_IN", -2, 0);
        Long arrivesToday = reservation(hotel, room, "CONFIRMED", 0, 2);
        Long later = reservation(hotel, room, "CONFIRMED", 7, 9);
        reservation(rivalHotel, rivalRoom, "CONFIRMED", 0, 2);

        send(GET, desk(hotel, ""), owner, null).andExpect(status().isOk())
                .andExpect(jsonPath("$.content[*].id").value(contains(leavesToday.intValue(), arrivesToday.intValue())))
                .andExpect(jsonPath("$.content[1].roomNumber").value("101"))
                .andExpect(jsonPath("$.content[1].guestName").value("Jane Customer"))
                .andExpect(jsonPath("$.content[1].guestEmail").value("customer@hotel.com"));
        send(GET, desk(hotel, "?status=CONFIRMED&from=" + TODAY + "&to=" + TODAY.plusDays(7)), owner, null)
                .andExpect(jsonPath("$.content[*].id").value(contains(arrivesToday.intValue(), later.intValue())));
        send(GET, desk(hotel, "?size=1&page=1&from=" + TODAY + "&to=" + TODAY.plusDays(7)), owner, null)
                .andExpect(jsonPath("$.totalElements").value(3)).andExpect(jsonPath("$.content[*].id").value(contains(arrivesToday.intValue())));
        send(GET, desk(hotel, "?from=" + TODAY + "&to=" + TODAY.minusDays(1)), owner, null).andExpect(status().isBadRequest());
        send(GET, desk(hotel, "?status=NONSENSE"), owner, null).andExpect(status().isBadRequest());
    }

    @Test
    void guestsCheckInOnceDuringTheirPaidStay() throws Exception {
        for (Long tooEarlyLateOrUnpaid : List.of(
                reservation(hotel, room, "CONFIRMED", 1, 3), reservation(hotel, room, "CONFIRMED", -3, 0),
                reservation(hotel, room, "PAYMENT_PENDING", 0, 2), reservation(hotel, room, "CANCELLED", 0, 2))) {
            checkIn(tooEarlyLateOrUnpaid).andExpect(status().isConflict());
        }
        Long stay = reservation(hotel, room, "CONFIRMED", -1, 2);
        checkOut(stay).andExpect(status().isConflict()); // not here yet
        checkIn(stay).andExpect(status().isOk()).andExpect(jsonPath("$.status").value("CHECKED_IN"));
        checkIn(stay).andExpect(status().isConflict());
        send(POST, "/api/v1/reservations/" + stay + "/cancel", customer, null).andExpect(status().isConflict());
    }

    @Test
    void nextGuestWaitsUntilThePreviousOneLeaves() throws Exception {
        Long previous = reservation(hotel, room, "CHECKED_IN", -2, 0);
        Long next = reservation(hotel, room, "CONFIRMED", 0, 2);

        checkIn(next).andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value("The previous guest has not checked out of this room"));
        checkOut(previous).andExpect(status().isOk());
        checkIn(next).andExpect(status().isOk());
        assertThat(bookedNights(next)).isEqualTo(2); // the earlier check-out touched only its own nights
    }

    @Test
    void leavingEarlyPutsTheRemainingNightsBackOnSale() throws Exception {
        Long stay = reservation(hotel, room, "CHECKED_IN", -1, 3);
        checkOut(stay).andExpect(status().isOk()).andExpect(jsonPath("$.status").value("CHECKED_OUT"));

        assertThat(bookedNights(stay)).isEqualTo(1); // last night stays on record
        book(1, "null").andExpect(status().isOk());
        checkOut(stay).andExpect(status().isConflict());
    }

    @Test
    void guestsWhoOverstayCanStillLeave() throws Exception {
        Long stay = reservation(hotel, room, "CHECKED_IN", -4, -2);
        checkOut(stay).andExpect(status().isOk()).andExpect(jsonPath("$.status").value("CHECKED_OUT"));
        assertThat(bookedNights(stay)).isEqualTo(2);
    }

    @Test
    void guestsOfADeletedHotelCanStillLeave() throws Exception {
        Long stay = reservation(hotel, room, "CHECKED_IN", -1, 0);
        send(HttpMethod.DELETE, "/api/v1/hotels/" + hotel, owner, null).andExpect(status().isNoContent());

        send(GET, desk(hotel, ""), owner, null).andExpect(jsonPath("$.totalElements").value(1));
        checkOut(stay).andExpect(status().isOk());
    }

    private ResultActions checkIn(Long id) throws Exception {
        return send(POST, desk(hotel, "/" + id + "/check-in"), owner, null);
    }

    private ResultActions checkOut(Long id) throws Exception {
        return send(POST, desk(hotel, "/" + id + "/check-out"), owner, null);
    }

    private static String desk(Long hotelId, String rest) {
        return "/api/v1/manager/hotels/" + hotelId + "/reservations" + rest;
    }

    /** Books one night that many days from now. */
    private ResultActions book(int inDays, String expectedTotal) throws Exception {
        return send(POST, "/api/v1/reservations", customer, """
                {"roomId":%d,"checkIn":"%s","checkOut":"%s","guests":2,"gateway":"STRIPE","expectedTotal":%s}"""
                .formatted(room, TODAY.plusDays(inDays), TODAY.plusDays(inDays + 1), expectedTotal));
    }

    private ResultActions send(HttpMethod method, String url, String token, String body) throws Exception {
        var req = request(method, url);
        if (token != null) req.header("Authorization", "Bearer " + token);
        if (body != null) req.contentType(MediaType.APPLICATION_JSON).content(body);
        return mockMvc.perform(req);
    }

    private Long user(String email) {
        return insert("INSERT INTO users (email, password, full_name, role) VALUES (?, 'not-a-login', 'Manager', 'HOTEL_MANAGER') RETURNING id", email);
    }

    private Long hotel(String name, Long managerId) {
        return insert("INSERT INTO hotels (name, city, star_rating, manager_id) VALUES (?, 'Hue', 3, ?) RETURNING id", name, managerId);
    }

    private Long room(Long hotelId, String number) {
        return insert("INSERT INTO rooms (hotel_id, room_number, room_type, capacity, price) VALUES (?, ?, 'STANDARD', 2, 1000) RETURNING id", hotelId, number);
    }

    /** Days are relative to today. Live reservations hold their nights, as booking would. */
    private Long reservation(Long hotelId, Long roomId, String status, int from, int to) {
        Long id = insert("INSERT INTO reservations (customer_id, hotel_id, room_id, check_in, check_out, guests, total_amount, status) "
                + "VALUES (3, ?, ?, ?, ?, 2, 1000, ?) RETURNING id", hotelId, roomId, TODAY.plusDays(from), TODAY.plusDays(to), status);
        if (status.equals("CONFIRMED") || status.equals("CHECKED_IN")) {
            for (int d = from; d < to; d++) {
                jdbc.update("INSERT INTO room_inventory (room_id, stay_date, booked, reservation_id) VALUES (?, ?, true, ?) "
                        + "ON CONFLICT (room_id, stay_date) DO UPDATE SET reservation_id = excluded.reservation_id", roomId, TODAY.plusDays(d), id);
            }
        }
        return id;
    }

    private int bookedNights(Long reservationId) {
        return jdbc.queryForObject("SELECT count(*) FROM room_inventory WHERE reservation_id = ? AND booked", Integer.class, reservationId);
    }

    private String statusOf(Long reservationId) {
        return jdbc.queryForObject("SELECT status FROM reservations WHERE id = ?", String.class, reservationId);
    }

    private Long insert(String sql, Object... args) {
        return jdbc.queryForObject(sql, Long.class, args);
    }
}
