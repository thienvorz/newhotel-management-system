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

import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.UUID;

import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.hasSize;
import static org.springframework.http.HttpMethod.DELETE;
import static org.springframework.http.HttpMethod.GET;
import static org.springframework.http.HttpMethod.POST;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@AutoConfigureMockMvc
class HotelCalendarTest extends AbstractIntegrationTest {

    private static final LocalDate TODAY = LocalDate.now();

    @Autowired MockMvc mockMvc;
    @Autowired JwtService jwtService;
    @Autowired JdbcTemplate jdbc;
    @MockBean EventPublisher eventPublisher;
    @MockBean SimulatedWebhookSender webhookSender;

    private String owner;
    private String customer;
    private Long hotel;
    private Long room;
    private Long other;

    @BeforeEach
    void createHotel() {
        String email = UUID.randomUUID() + "@owner.com";
        hotel = hotel(user(email));
        room = room(hotel, "101");
        other = room(hotel, "102");
        owner = jwtService.generateAccessToken(email, "HOTEL_MANAGER", 0);
        customer = jwtService.generateAccessToken("customer@hotel.com", "CUSTOMER", 0);
    }

    @Test
    void tellsFreeBookedAndHeldNightsApart() throws Exception {
        book(room, 5, 8).andExpect(status().isOk());
        putOnSale(room, 10, 12).andExpect(status().isOk());

        calendar(0, 30).andExpect(status().isOk())
                .andExpect(jsonPath("$.rooms[*].roomNumber").value(contains("101", "102")))
                .andExpect(jsonPath("$.blocks").value(hasSize(2)))
                .andExpect(jsonPath("$.blocks[0].roomId").value(room))
                .andExpect(jsonPath("$.blocks[0].firstNight").value(day(5)))
                .andExpect(jsonPath("$.blocks[0].lastNight").value(day(7))) // leaves on day 8
                .andExpect(jsonPath("$.blocks[0].reservationId").isNumber())
                .andExpect(jsonPath("$.blocks[0].reservationStatus").value("PAYMENT_PENDING"))
                .andExpect(jsonPath("$.blocks[0].guestName").value("Jane Customer"))
                .andExpect(jsonPath("$.blocks[0].flashSaleId").isEmpty())
                .andExpect(jsonPath("$.blocks[1].firstNight").value(day(10)))
                .andExpect(jsonPath("$.blocks[1].lastNight").value(day(11)))
                .andExpect(jsonPath("$.blocks[1].reservationId").isEmpty())
                .andExpect(jsonPath("$.blocks[1].guestName").isEmpty())
                .andExpect(jsonPath("$.blocks[1].flashSaleId").isNumber())
                .andExpect(jsonPath("$.blocks[1].flashSaleName").value("Spring"));
    }

    /** One guest leaves on the day the next arrives: two blocks, not one long stay. */
    @Test
    void keepsStaysThatFollowEachOtherApart() throws Exception {
        book(room, 5, 7).andExpect(status().isOk());
        book(room, 7, 9).andExpect(status().isOk());
        calendar(0, 30).andExpect(jsonPath("$.blocks[*].firstNight").value(contains(day(5), day(7))))
                .andExpect(jsonPath("$.blocks[*].lastNight").value(contains(day(6), day(8))));
    }

    @Test
    void cutsStaysOffAtTheEndsOfThePeriod() throws Exception {
        book(room, 5, 10).andExpect(status().isOk());
        calendar(6, 7).andExpect(jsonPath("$.blocks[0].firstNight").value(day(6))).andExpect(jsonPath("$.blocks[0].lastNight").value(day(7)));
        calendar(9, 9).andExpect(jsonPath("$.blocks").value(hasSize(1)));
        calendar(10, 12).andExpect(jsonPath("$.blocks").isEmpty());
        calendar(1, 4).andExpect(jsonPath("$.blocks").isEmpty());
    }

    @Test
    void showsNightsGivenBackAsFree() throws Exception {
        book(room, 5, 8).andExpect(status().isOk());
        Long id = jdbc.queryForObject("SELECT max(id) FROM reservations WHERE room_id = ?", Long.class, room);
        send(POST, "/api/v1/reservations/" + id + "/cancel", customer, null).andExpect(status().isOk());
        calendar(0, 30).andExpect(jsonPath("$.blocks").isEmpty());
    }

    @Test
    void showsRoomsOutOfUse() throws Exception {
        jdbc.update("UPDATE rooms SET status = 'MAINTENANCE' WHERE id = ?", other);
        calendar(0, 1).andExpect(jsonPath("$.rooms[?(@.id == " + other + ")].status").value(contains("MAINTENANCE")));
    }

    /** Guests who had booked still arrive. */
    @Test
    void worksForADeletedHotel() throws Exception {
        book(room, 5, 8).andExpect(status().isOk());
        send(DELETE, "/api/v1/hotels/" + hotel, owner, null).andExpect(status().isNoContent());
        calendar(0, 30).andExpect(status().isOk()).andExpect(jsonPath("$.rooms").value(hasSize(2))).andExpect(jsonPath("$.blocks").value(hasSize(1)));
    }

    @Test
    void isOnlyForTheHotelsManagerAndAdmins() throws Exception {
        String url = url(0, 30);
        send(GET, url, null, null).andExpect(status().isUnauthorized());
        send(GET, url, customer, null).andExpect(status().isForbidden());
        send(GET, url, jwtService.generateAccessToken("manager@hotel.com", "HOTEL_MANAGER", 0), null).andExpect(status().isForbidden());
        send(GET, url, jwtService.generateAccessToken("admin@hotel.com", "ADMIN", 0), null).andExpect(status().isOk());
        send(GET, url.replace("hotels/" + hotel, "hotels/999999999"), owner, null).andExpect(status().isNotFound());
    }

    @Test
    void showsOnlyThisHotel() throws Exception {
        Long elsewhere = room(hotel(user(UUID.randomUUID() + "@rival.com")), "101");
        book(elsewhere, 5, 8).andExpect(status().isOk());
        calendar(0, 30).andExpect(jsonPath("$.rooms").value(hasSize(2))).andExpect(jsonPath("$.blocks").isEmpty());
    }

    @Test
    void needsAPeriodOfAtMostAYear() throws Exception {
        calendar(0, 366).andExpect(status().isOk());
        calendar(0, 367).andExpect(status().isBadRequest());
        calendar(1, 0).andExpect(status().isBadRequest());
        send(GET, "/api/v1/manager/hotels/" + hotel + "/calendar", owner, null).andExpect(status().isBadRequest());
        send(GET, "/api/v1/manager/hotels/" + hotel + "/calendar?from=soon&to=" + day(1), owner, null).andExpect(status().isBadRequest());
    }

    private static String day(int fromToday) {
        return TODAY.plusDays(fromToday).toString();
    }

    private String url(int from, int to) {
        return "/api/v1/manager/hotels/" + hotel + "/calendar?from=" + day(from) + "&to=" + day(to);
    }

    private ResultActions calendar(int from, int to) throws Exception {
        return send(GET, url(from, to), owner, null);
    }

    private ResultActions book(Long roomId, int from, int to) throws Exception {
        return send(POST, "/api/v1/reservations", customer, """
                {"roomId":%d,"checkIn":"%s","checkOut":"%s","guests":2,"gateway":"STRIPE"}""".formatted(roomId, day(from), day(to)));
    }

    private ResultActions putOnSale(Long roomId, int from, int to) throws Exception {
        Instant start = Instant.now().plus(1, ChronoUnit.HOURS);
        return send(POST, "/api/v1/manager/hotels/" + hotel + "/flash-sales", owner, """
                {"name":"Spring","roomIds":[%d],"checkIn":"%s","checkOut":"%s","price":10,"startsAt":"%s","endsAt":"%s"}"""
                .formatted(roomId, day(from), day(to), start, start.plus(1, ChronoUnit.HOURS)));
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

    private Long hotel(Long managerId) {
        return insert("INSERT INTO hotels (name, city, star_rating, manager_id) VALUES ('Calendar', 'Hue', 3, ?) RETURNING id", managerId);
    }

    private Long room(Long hotelId, String number) {
        return insert("INSERT INTO rooms (hotel_id, room_number, room_type, capacity, price) VALUES (?, ?, 'STANDARD', 2, 1000) RETURNING id", hotelId, number);
    }

    private Long insert(String sql, Object... args) {
        return jdbc.queryForObject(sql, Long.class, args);
    }
}
