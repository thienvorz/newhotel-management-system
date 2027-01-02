package com.hotelreservation.controller;

import com.hotelreservation.AbstractIntegrationTest;
import com.hotelreservation.repository.HotelRepository;
import com.hotelreservation.security.JwtService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.List;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.Executors;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.empty;
import static org.hamcrest.Matchers.hasItem;
import static org.springframework.http.HttpMethod.DELETE;
import static org.springframework.http.HttpMethod.GET;
import static org.springframework.http.HttpMethod.POST;
import static org.springframework.http.HttpMethod.PUT;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** What managers tell guests about a hotel, two people changing it at once, and closing and reopening it. */
@AutoConfigureMockMvc
class HotelInfoTest extends AbstractIntegrationTest {

    private static final String ROOM = """
            {"roomNumber":"101","roomType":"STANDARD","capacity":%d,"price":1000,"version":%s}""";

    @Autowired MockMvc mockMvc;
    @Autowired JwtService jwtService;
    @Autowired JdbcTemplate jdbc;
    @Autowired StringRedisTemplate redis;
    @Autowired HotelRepository hotelRepository;
    @Autowired TransactionTemplate transaction;

    private final String city = "City " + UUID.randomUUID();
    private String owner;
    private String rival;
    private Long id;
    private Long room;

    @BeforeEach
    void createHotel() {
        owner = manager();
        id = jdbc.queryForObject("INSERT INTO hotels (name, city, star_rating, manager_id) "
                + "VALUES ('Inn', ?, 3, (SELECT max(id) FROM users)) RETURNING id", Long.class, city);
        room = jdbc.queryForObject("INSERT INTO rooms (hotel_id, room_number, room_type, capacity, price) "
                + "VALUES (?, '101', 'STANDARD', 2, 1000) RETURNING id", Long.class, id);
        rival = manager();
    }

    @Test
    void guestsSeeWhatTheManagerEntered() throws Exception {
        send(GET, hotel(), null, null).andExpect(jsonPath("$.phone").isEmpty()).andExpect(jsonPath("$.checkInTime").isEmpty());

        send(PUT, hotel(), owner, body("Inn", 0, """
                "phone":" +84 90 123 4567 ","checkInTime":"14:00","checkOutTime":"11:30","houseRules":"No smoking.\\nNo pets." """))
                .andExpect(status().isOk());
        for (int i = 0; i < 2; i++) { // the second answer comes from the cache
            send(GET, hotel(), null, null).andExpect(jsonPath("$.phone").value("+84 90 123 4567"))
                    .andExpect(jsonPath("$.checkInTime").value("14:00")).andExpect(jsonPath("$.checkOutTime").value("11:30"))
                    .andExpect(jsonPath("$.houseRules").value("No smoking.\nNo pets."));
        }

        send(PUT, hotel(), owner, body("Inn", 1, "\"phone\":\"\",\"checkInTime\":\"\",\"houseRules\":\" \"")).andExpect(status().isOk());
        send(GET, hotel(), null, null).andExpect(jsonPath("$.phone").isEmpty()).andExpect(jsonPath("$.checkInTime").isEmpty())
                .andExpect(jsonPath("$.checkOutTime").isEmpty()).andExpect(jsonPath("$.houseRules").isEmpty());
    }

    @Test
    void whoeverSavesLaterIsToldAndOverwritesNothing() throws Exception {
        send(PUT, hotel(), owner, body("First", 0, "\"phone\":\"123456\"")).andExpect(status().isOk()).andExpect(jsonPath("$.version").value(1));
        send(PUT, hotel(), owner, body("Second", 0, "\"phone\":\"999999\"")).andExpect(status().isConflict());
        send(PUT, hotel(), owner, "{\"name\":\"No version\",\"city\":\"Hue\",\"starRating\":3}").andExpect(status().isBadRequest());

        send(GET, managed(), owner, null).andExpect(jsonPath("$.name").value("First")).andExpect(jsonPath("$.phone").value("123456"))
                .andExpect(jsonPath("$.version").value(1));
        send(PUT, hotel(), owner, body("Second", 1, "\"amenityIds\":[1]")).andExpect(jsonPath("$.version").value(2));
        send(PUT, hotel(), owner, body("Second", 2, "\"amenityIds\":[1]")).andExpect(jsonPath("$.version").value(2)); // nothing new
        send(PUT, hotel(), owner, body("Second", 2, "\"amenityIds\":[2]")).andExpect(jsonPath("$.version").value(3));
    }

    @Test
    void ofSimultaneousSavesOnlyOneSucceeds() throws Exception {
        for (long version = 0; version < 20; version++) {
            long from = version;
            // The names are new each time: saving what is there already succeeds without changing anything.
            List<Integer> answers = atOnce(8, n -> send(PUT, hotel(), owner, body(from + " by " + n, from, null)).andReturn().getResponse().getStatus());
            assertThat(answers).containsOnly(200, 409).containsOnlyOnce(200);
            assertThat(jdbc.queryForMap("SELECT name, version FROM hotels WHERE id = ?", id))
                    .containsEntry("name", from + " by " + answers.indexOf(200)).containsEntry("version", version + 1);
        }
    }

    @Test
    void roomsAreProtectedTheSameWay() throws Exception {
        String url = hotel() + "/rooms/" + room;
        send(PUT, url, owner, ROOM.formatted(3, "0")).andExpect(status().isOk()).andExpect(jsonPath("$.version").value(1));
        send(PUT, url, owner, ROOM.formatted(4, "0")).andExpect(status().isConflict());
        send(PUT, url, owner, ROOM.formatted(4, "null")).andExpect(status().isBadRequest());
        send(PUT, url + "/status", owner, "{\"status\":\"MAINTENANCE\"}").andExpect(jsonPath("$.version").value(2));
        send(GET, hotel() + "/rooms", null, null).andExpect(jsonPath("$[0].capacity").value(3)).andExpect(jsonPath("$[0].version").value(2));
    }

    /** Hibernate writes every column of a hotel. Were photos_version among them, the newer number would be undone. */
    @Test
    void savingDetailsLeavesTheVersionOfThePhotosAlone() {
        transaction.executeWithoutResult(tx -> {
            var hotel = hotelRepository.findById(id).orElseThrow();
            CompletableFuture.runAsync(() -> jdbc.update("UPDATE hotels SET photos_version = photos_version + 1 WHERE id = ?", id)).join();
            hotel.setName("Renamed");
        });
        assertThat(jdbc.queryForMap("SELECT name, version, photos_version FROM hotels WHERE id = ?", id))
                .containsEntry("name", "Renamed").containsEntry("version", 1L).containsEntry("photos_version", 1L);
    }

    @Test
    void closedHotelsAreListedAndCanBeOpenedAgain() throws Exception {
        send(GET, hotel(), null, null).andExpect(status().isOk()); // now cached
        send(DELETE, hotel(), owner, null).andExpect(status().isNoContent());
        send(GET, "/api/v1/manager/hotels", owner, null).andExpect(jsonPath("$.content").value(empty()));
        send(GET, "/api/v1/manager/hotels?closed=true", owner, null).andExpect(jsonPath("$.content[*].id").value(contains(id.intValue())));
        send(GET, "/api/v1/manager/hotels?closed=true", rival, null).andExpect(jsonPath("$.content").value(empty()));
        send(GET, managed(), owner, null).andExpect(jsonPath("$.name").value("Inn")).andExpect(jsonPath("$.active").value(false));
        search().andExpect(jsonPath("$.content").value(empty()));

        send(POST, managed() + "/reopen", rival, null).andExpect(status().isForbidden());
        send(POST, managed() + "/reopen", customer(), null).andExpect(status().isForbidden());
        send(GET, hotel(), null, null).andExpect(status().isNotFound());

        for (int i = 0; i < 2; i++) { // as when the first answer got lost
            send(POST, managed() + "/reopen", owner, null).andExpect(status().isOk()).andExpect(jsonPath("$.active").value(true));
        }
        send(GET, hotel(), null, null).andExpect(status().isOk());
        send(GET, hotel() + "/rooms", null, null).andExpect(jsonPath("$.length()").value(1));
        redis.delete(redis.keys("search:*"));
        search().andExpect(jsonPath("$.content[0].id").value(id));
    }

    @Test
    void adminsReopenAnyHotelAndOthersSeeNoManagedHotel() throws Exception {
        String admin = jwtService.generateAccessToken("admin@hotel.com", "ADMIN", 0);
        send(DELETE, hotel(), admin, null).andExpect(status().isNoContent());
        send(GET, "/api/v1/manager/hotels?closed=true&size=50", admin, null).andExpect(jsonPath("$.content[*].id").value(hasItem(id.intValue())));
        send(POST, managed() + "/reopen", admin, null).andExpect(status().isOk());

        send(GET, managed(), rival, null).andExpect(status().isForbidden());
        send(GET, managed(), customer(), null).andExpect(status().isForbidden());
        send(GET, managed(), null, null).andExpect(status().isUnauthorized());
        send(GET, "/api/v1/manager/hotels/999999999", owner, null).andExpect(status().isNotFound());
    }

    /** What the release before this one left in Redis has links where photos are expected now. */
    @Test
    void entriesCachedByAnOlderReleaseDoNoHarm() throws Exception {
        search().andExpect(status().isOk());
        String key = redis.keys("search:*").stream().filter(k -> k.contains(city.toLowerCase())).findFirst().orElseThrow();
        assertThat(key).startsWith("search:v2:");
        String hotel = """
                "id":%d,"name":"Old","city":"Hue","starRating":3,"imageUrls":["https://img.test/a.jpg"],"amenityIds":[]""".formatted(id);
        redis.delete(key);
        redis.opsForValue().set(key.replace("v2", "v1"), Long.MAX_VALUE + "|{\"content\":[{" + hotel
                + ",\"fromPrice\":1,\"availableRooms\":1}],\"page\":0,\"size\":20,\"totalElements\":1,\"totalPages\":1,\"last\":true}");
        redis.opsForValue().set("hotels::" + id, "{" + hotel + ",\"active\":true}");

        search().andExpect(status().isOk()).andExpect(jsonPath("$.content[0].name").value("Inn"));
        send(GET, hotel(), null, null).andExpect(status().isOk()).andExpect(jsonPath("$.name").value("Inn")).andExpect(jsonPath("$.photos").isArray());
    }

    private interface Attempt { int run(int n) throws Exception; }

    private static List<Integer> atOnce(int count, Attempt attempt) throws Exception {
        try (var threads = Executors.newFixedThreadPool(count)) {
            List<Callable<Integer>> attempts = IntStream.range(0, count).<Callable<Integer>>mapToObj(n -> () -> attempt.run(n)).toList();
            return threads.invokeAll(attempts).stream().map(f -> f.resultNow()).toList();
        }
    }

    private String hotel() { return "/api/v1/hotels/" + id; }

    private String managed() { return "/api/v1/manager/hotels/" + id; }

    private String body(String name, long version, String more) {
        return "{\"name\":\"%s\",\"city\":\"%s\",\"starRating\":3,\"version\":%d%s}".formatted(name, city, version, more == null ? "" : "," + more);
    }

    private ResultActions search() throws Exception {
        return send(POST, "/api/v1/hotels/search", null, "{\"city\":\"" + city + "\"}");
    }

    private String manager() {
        String email = UUID.randomUUID() + "@owner.com";
        jdbc.update("INSERT INTO users (email, password, full_name, role) VALUES (?, 'not-a-login', 'Manager', 'HOTEL_MANAGER')", email);
        return jwtService.generateAccessToken(email, "HOTEL_MANAGER", 0);
    }

    private String customer() {
        return jwtService.generateAccessToken("customer@hotel.com", "CUSTOMER", 0);
    }

    private ResultActions send(HttpMethod method, String url, String token, String body) throws Exception {
        var req = request(method, url);
        if (token != null) req.header("Authorization", "Bearer " + token);
        if (body != null) req.contentType(MediaType.APPLICATION_JSON).content(body);
        return mockMvc.perform(req);
    }
}
