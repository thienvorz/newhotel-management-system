package com.hotelreservation.controller;

import com.hotelreservation.AbstractIntegrationTest;
import com.hotelreservation.security.JwtService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.LongStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.http.HttpMethod.DELETE;
import static org.springframework.http.HttpMethod.GET;
import static org.springframework.http.HttpMethod.POST;
import static org.springframework.http.HttpMethod.PUT;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Clients get a 4xx with a reason for their own mistakes, and deleted hotels are gone. */
@AutoConfigureMockMvc
class InvalidDataTest extends AbstractIntegrationTest {

    @Autowired MockMvc mockMvc;
    @Autowired JwtService jwtService;
    @Autowired JdbcTemplate jdbc;

    private String hotel;

    @BeforeEach
    void createHotel() {
        hotel = "/api/v1/hotels/" + jdbc.queryForObject(
                "INSERT INTO hotels (name, city, star_rating, manager_id) VALUES ('Data', 'Hue', 3, 2) RETURNING id", Long.class);
    }

    @Test
    void duplicateRoomNumberIsAConflict() throws Exception {
        send(POST, hotel + "/rooms", room("101", "1000")).andExpect(status().isOk());
        send(POST, hotel + "/rooms", room("101", "1000")).andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value("This hotel already has a room with that number"));
    }

    @Test
    void unknownAmenityIsRejectedOnCreateAndUpdate() throws Exception {
        String body = """
                {"name":"n","city":"c","starRating":1,"amenityIds":[1,999999]}""";
        send(POST, "/api/v1/hotels", body).andExpect(status().isBadRequest()).andExpect(jsonPath("$.message").value("Unknown amenity"));
        send(PUT, hotel, body).andExpect(status().isBadRequest()).andExpect(jsonPath("$.message").value("Unknown amenity"));
    }

    @Test
    void valuesTheDatabaseCannotStoreAreRejectedByField() throws Exception {
        send(POST, hotel + "/rooms", room("1".repeat(33), "1000")).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.roomNumber").exists());
        send(POST, hotel + "/rooms", room("102", "100000000")).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.price").exists());
        send(PUT, hotel, """
                {"name":"%s","city":"%s","address":"%s","starRating":1}""".formatted("n".repeat(256), "c".repeat(129), "a".repeat(513)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.length()").value(3));
        register("long@test.com", "x".repeat(256)).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.fieldErrors.fullName").exists());
    }

    @Test
    void imagesMustBeWebAddresses() throws Exception {
        send(POST, hotel + "/images?url=javascript:alert(1)", null).andExpect(status().isBadRequest());
        send(POST, hotel + "/images?url=https://img.test/" + "x".repeat(1024), null).andExpect(status().isBadRequest());
        send(POST, hotel + "/images?url=https://img.test/a.png", null).andExpect(status().isAccepted());
    }

    @Test
    void searchRejectsHugeOrBrokenAmenityLists() throws Exception {
        String many = LongStream.range(0, 51).mapToObj(String::valueOf).collect(Collectors.joining(","));
        send(POST, "/api/v1/hotels/search", "{\"amenityIds\":[" + many + "]}").andExpect(status().isBadRequest());
        send(POST, "/api/v1/hotels/search", "{\"amenityIds\":[null]}").andExpect(status().isBadRequest());
    }

    @Test
    void emailIgnoresCase() throws Exception {
        String name = UUID.randomUUID().toString();
        register(name.toUpperCase() + "@Test.com", "Ann").andExpect(status().isOk());

        register(name + "@test.com", "Ann").andExpect(status().isConflict())
                .andExpect(jsonPath("$.message").value("Email already registered"));
        send(POST, "/api/v1/auth/login", """
                {"email":"%s@TEST.com","password":"password123"}""".formatted(name)).andExpect(status().isOk());
        assertThat(jdbc.queryForObject("SELECT count(*) FROM users WHERE email = ?", Long.class, name + "@test.com")).isEqualTo(1);
    }

    @Test
    void deletedHotelsAreGone() throws Exception {
        send(POST, hotel + "/rooms", room("101", "1000")).andExpect(status().isOk());
        send(GET, hotel, null).andExpect(status().isOk()); // now cached
        send(DELETE, hotel, null).andExpect(status().isNoContent());

        send(GET, hotel, null).andExpect(status().isNotFound());
        send(GET, hotel + "/rooms", null).andExpect(status().isNotFound());
        send(GET, hotel + "/rooms?checkIn=2030-01-01&checkOut=2030-01-02", null).andExpect(status().isNotFound());
        send(POST, hotel + "/rooms", room("102", "1000")).andExpect(status().isNotFound());
        send(DELETE, hotel, null).andExpect(status().isNotFound());
    }

    private static String room(String number, String price) {
        return """
                {"roomNumber":"%s","roomType":"STANDARD","capacity":2,"price":%s}""".formatted(number, price);
    }

    private ResultActions register(String email, String fullName) throws Exception {
        return send(POST, "/api/v1/auth/register", """
                {"email":"%s","password":"password123","fullName":"%s"}""".formatted(email, fullName));
    }

    private ResultActions send(HttpMethod method, String url, String body) throws Exception {
        var req = request(method, url).header("Authorization", "Bearer " + jwtService.generateAccessToken("manager@hotel.com", "HOTEL_MANAGER", 0));
        if (body != null) req.contentType(MediaType.APPLICATION_JSON).content(body);
        return mockMvc.perform(req);
    }
}
