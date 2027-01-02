package com.hotelreservation.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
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

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.contains;
import static org.hamcrest.Matchers.empty;
import static org.springframework.http.HttpMethod.DELETE;
import static org.springframework.http.HttpMethod.GET;
import static org.springframework.http.HttpMethod.POST;
import static org.springframework.http.HttpMethod.PUT;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Reviews of stays, the hotel's replies, hiding by admins, and the rating of the hotel that follows. */
@AutoConfigureMockMvc
class ReviewTest extends AbstractIntegrationTest {

    private static final LocalDate TODAY = LocalDate.now();

    @Autowired MockMvc mockMvc;
    @Autowired JwtService jwtService;
    @Autowired JdbcTemplate jdbc;
    @Autowired ObjectMapper json;

    private String guestEmail;
    private Long guestId;
    private String guest;
    private String owner;
    private String rival;
    private String admin;
    private Long hotel;
    private Long room;

    @BeforeEach
    void createHotel() {
        guestEmail = UUID.randomUUID() + "@guest.com";
        guestId = user(guestEmail, "Jane Mary Customer", "CUSTOMER");
        guest = jwtService.generateAccessToken(guestEmail, "CUSTOMER", 0);
        String ownerEmail = UUID.randomUUID() + "@owner.com";
        Long ownerId = user(ownerEmail, "Owner", "HOTEL_MANAGER");
        owner = jwtService.generateAccessToken(ownerEmail, "HOTEL_MANAGER", 0);
        String rivalEmail = UUID.randomUUID() + "@rival.com";
        user(rivalEmail, "Rival", "HOTEL_MANAGER");
        rival = jwtService.generateAccessToken(rivalEmail, "HOTEL_MANAGER", 0);
        admin = jwtService.generateAccessToken("admin@hotel.com", "ADMIN", 0);
        hotel = jdbc.queryForObject("INSERT INTO hotels (name, city, star_rating, manager_id) VALUES ('Inn', 'Hue', 3, ?) RETURNING id", Long.class, ownerId);
        room = jdbc.queryForObject("INSERT INTO rooms (hotel_id, room_number, room_type, capacity, price) VALUES (?, '101', 'STANDARD', 2, 1000) RETURNING id", Long.class, hotel);
    }

    @Test
    void guestsReviewTheirOwnStayOnceTheyHaveLeft() throws Exception {
        Long stay = stay("CHECKED_OUT", 1);
        send(GET, mine(stay), guest, null).andExpect(jsonPath("$.canWrite").value(true)).andExpect(jsonPath("$.review").isEmpty())
                .andExpect(jsonPath("$.writeUntil").value(TODAY.plusDays(89).toString()));

        String stranger = jwtService.generateAccessToken("customer@hotel.com", "CUSTOMER", 0);
        for (HttpMethod method : List.of(GET, POST, PUT, DELETE)) {
            String body = method == POST || method == PUT ? review(5, "Not me", 0) : null;
            send(method, mine(stay), stranger, body).andExpect(status().isNotFound());
            send(method, mine(stay), owner, body).andExpect(status().isForbidden());
            send(method, mine(stay), null, body).andExpect(status().isUnauthorized());
        }
        for (String status : List.of("PAYMENT_PENDING", "CONFIRMED", "CHECKED_IN", "CANCELLED")) {
            Long other = stay(status, 1);
            send(GET, mine(other), guest, null).andExpect(jsonPath("$.canWrite").value(false));
            send(POST, mine(other), guest, review(5, "Too early", null)).andExpect(status().isConflict());
        }

        send(POST, mine(stay), guest, review(4, " Quiet.\r\nClean. ", null)).andExpect(status().isOk())
                .andExpect(jsonPath("$.review.rating").value(4)).andExpect(jsonPath("$.review.comment").value("Quiet.\nClean."));
        send(POST, mine(stay), guest, review(5, "Again", null)).andExpect(status().isConflict());
        rating().andExpect(jsonPath("$.reviews").value(1)).andExpect(jsonPath("$.average").value(4.0));
    }

    @Test
    void ninetyDaysAfterCheckOutItIsTooLate() throws Exception {
        Long lastDay = stay("CHECKED_OUT", 90);
        Long tooLate = stay("CHECKED_OUT", 91);
        send(POST, mine(tooLate), guest, review(1, "Late", null)).andExpect(status().isConflict());
        send(POST, mine(lastDay), guest, review(5, "Just in time", null)).andExpect(status().isOk());
        jdbc.update("UPDATE reservations SET check_out = check_out - 1 WHERE id = ?", lastDay);
        send(PUT, mine(lastDay), guest, review(1, "Late", 0)).andExpect(status().isConflict());
        send(DELETE, mine(lastDay), guest, null).andExpect(status().isOk()); // always possible
    }

    @Test
    void everyoneCanReadReviewsButNotWhoWroteThem() throws Exception {
        jdbc.update("UPDATE users SET phone = '+84901234567' WHERE id = ?", guestId);
        write(5, "Great <b>view</b>");

        String answer = send(GET, reviews(), null, null).andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        JsonNode review = json.readTree(answer).at("/content/0");
        assertThat(review.fieldNames()).toIterable()
                .containsExactlyInAnyOrder("id", "guest", "rating", "comment", "createdAt", "editedAt", "reply", "repliedAt");
        assertThat(review.get("guest").asText()).isEqualTo("Jane C.");
        assertThat(review.get("comment").asText()).isEqualTo("Great <b>view</b>"); // plain text, and left as it is
        assertThat(answer).doesNotContain(guestEmail, "Mary", "Customer", "84901234567");
    }

    @Test
    void hotelsWithoutReviewsHaveNoAverageAndClosedOnesNoReviews() throws Exception {
        rating().andExpect(status().isOk()).andExpect(jsonPath("$.average").isEmpty()).andExpect(jsonPath("$.reviews").value(0))
                .andExpect(jsonPath("$.counts[*].rating").value(contains(5, 4, 3, 2, 1)));
        send(GET, reviews(), null, null).andExpect(jsonPath("$.content").value(empty())).andExpect(jsonPath("$.next").isEmpty());

        write(2, "Loud");
        jdbc.update("UPDATE hotels SET active = false WHERE id = ?", hotel);
        rating().andExpect(status().isNotFound());
        send(GET, reviews(), null, null).andExpect(status().isNotFound());
        send(GET, managed("/reviews"), owner, null).andExpect(jsonPath("$.content[0].comment").value("Loud"));
        send(GET, managed("/rating"), owner, null).andExpect(jsonPath("$.average").value(2.0));
    }

    @Test
    void textsAreLimitedAndCleaned() throws Exception {
        Long stay = stay("CHECKED_OUT", 1);
        for (String bad : List.of(review(0, "x", null), review(6, "x", null), review(5, " \\n ", null), review(5, "x".repeat(2001), null),
                "{\"comment\":\"no rating\"}", "{\"rating\":5}")) {
            send(POST, mine(stay), guest, bad).andExpect(status().isBadRequest());
        }
        send(POST, mine(stay), guest, review(5, "a\\u0000b\\u0007" + "x".repeat(1998), null)).andExpect(status().isOk())
                .andExpect(jsonPath("$.review.comment").value("ab" + "x".repeat(1998)));
        Long id = reviewOf(stay);
        send(PUT, reply(id), owner, "{\"text\":\"" + "x".repeat(2001) + "\",\"version\":0}").andExpect(status().isBadRequest());
        send(PUT, hidden(id), admin, "{\"reason\":\" \"}").andExpect(status().isBadRequest());
        send(GET, reviews() + "?size=51", null, null).andExpect(status().isBadRequest());
    }

    @Test
    void reviewsCanBeChangedUntilTheHotelReplies() throws Exception {
        Long stay = write(2, "Bad");
        Long id = reviewOf(stay);
        send(PUT, mine(stay), guest, review(4, "Better", null)).andExpect(status().isBadRequest());
        send(PUT, mine(stay), guest, review(4, "Better", 0)).andExpect(status().isOk())
                .andExpect(jsonPath("$.review.editedAt").isNotEmpty()).andExpect(jsonPath("$.review.version").value(1));
        send(PUT, mine(stay), guest, review(1, "From an old tab", 0)).andExpect(status().isConflict());
        rating().andExpect(jsonPath("$.average").value(4.0)).andExpect(jsonPath("$.reviews").value(1));

        // The manager still sees "Bad" and must not answer what they have not read.
        send(PUT, reply(id), owner, "{\"text\":\"Sorry\",\"version\":0}").andExpect(status().isConflict());
        send(PUT, reply(id), owner, "{\"text\":\"Thank you\",\"version\":1}").andExpect(status().isNoContent());
        send(PUT, mine(stay), guest, review(1, "Changed my mind", 2)).andExpect(status().isConflict());
        send(GET, mine(stay), guest, null).andExpect(jsonPath("$.canWrite").value(false)).andExpect(jsonPath("$.review.reply").value("Thank you"));

        send(PUT, reply(id), owner, "{\"text\":\"Thank you!\",\"version\":2}").andExpect(status().isNoContent());
        send(GET, reviews(), null, null).andExpect(jsonPath("$.content[0].reply").value("Thank you!")).andExpect(jsonPath("$.content[0].comment").value("Better"));
    }

    @Test
    void managersAnswerOnlyReviewsOfTheirOwnHotelsAndHideNone() throws Exception {
        Long id = reviewOf(write(1, "Awful"));
        String body = "{\"text\":\"Hello\",\"version\":0}";
        for (String token : List.of(rival, guest)) {
            send(PUT, reply(id), token, body).andExpect(status().isForbidden());
            send(GET, managed("/reviews"), token, null).andExpect(status().isForbidden());
        }
        Long rivalHotel = jdbc.queryForObject("INSERT INTO hotels (name, city, star_rating, manager_id) VALUES ('Other', 'Hue', 3, (SELECT max(id) FROM users)) RETURNING id", Long.class);
        send(PUT, "/api/v1/manager/hotels/" + rivalHotel + "/reviews/" + id + "/reply", rival, body).andExpect(status().isNotFound());
        for (String token : List.of(owner, rival, guest)) {
            send(PUT, hidden(id), token, "{\"reason\":\"I don't like it\"}").andExpect(status().isForbidden());
            send(DELETE, hidden(id), token, null).andExpect(status().isForbidden());
        }
        send(GET, managed("/reviews"), owner, null).andExpect(jsonPath("$.content[0].guestName").value("Jane Mary Customer"))
                .andExpect(jsonPath("$.content[0].checkOut").value(TODAY.minusDays(1).toString())).andExpect(jsonPath("$.content[0].reply").isEmpty());
    }

    @Test
    void hiddenReviewsAreGoneForGuestsAndCountAgainOnceShown() throws Exception {
        write(5, "Fine");
        Long stay = write(1, "Insulting");
        Long id = reviewOf(stay);
        rating().andExpect(jsonPath("$.average").value(3.0));

        for (int i = 0; i < 2; i++) { // as when the first answer got lost
            send(PUT, hidden(id), admin, "{\"reason\":\"Insults staff\"}").andExpect(status().isNoContent());
            rating().andExpect(jsonPath("$.average").value(5.0)).andExpect(jsonPath("$.reviews").value(1));
        }
        send(GET, reviews(), null, null).andExpect(jsonPath("$.content[*].comment").value(contains("Fine")));
        send(GET, managed("/reviews"), owner, null).andExpect(jsonPath("$.content[0].hiddenReason").value("Insults staff"));
        send(GET, mine(stay), guest, null).andExpect(jsonPath("$.review.hiddenReason").value("Insults staff")).andExpect(jsonPath("$.canWrite").value(false));
        send(PUT, mine(stay), guest, review(1, "Insulting again", 2)).andExpect(status().isConflict());
        send(PUT, reply(id), owner, "{\"text\":\"Hello\",\"version\":2}").andExpect(status().isConflict());

        for (int i = 0; i < 2; i++) {
            send(DELETE, hidden(id), admin, null).andExpect(status().isNoContent());
            rating().andExpect(jsonPath("$.average").value(3.0)).andExpect(jsonPath("$.reviews").value(2));
        }
        send(GET, reviews(), null, null).andExpect(jsonPath("$.content[*].comment").value(contains("Insulting", "Fine")));
    }

    @Test
    void deletingIsFinalAlsoForHiddenReviews() throws Exception {
        Long stay = write(1, "Insulting");
        Long id = reviewOf(stay);
        send(PUT, hidden(id), admin, "{\"reason\":\"Insults staff\"}").andExpect(status().isNoContent());
        send(DELETE, mine(stay), guest, null).andExpect(status().isOk()).andExpect(jsonPath("$.deleted").value(true))
                .andExpect(jsonPath("$.canWrite").value(false)).andExpect(jsonPath("$.review").isEmpty());

        send(POST, mine(stay), guest, review(1, "Insulting", null)).andExpect(status().isConflict());
        send(PUT, mine(stay), guest, review(1, "Insulting", 2)).andExpect(status().isNotFound());
        send(DELETE, mine(stay), guest, null).andExpect(status().isNotFound());
        send(DELETE, hidden(id), admin, null).andExpect(status().isNotFound());
        send(GET, managed("/reviews"), owner, null).andExpect(jsonPath("$.content").value(empty()));
        rating().andExpect(jsonPath("$.reviews").value(0)).andExpect(jsonPath("$.average").isEmpty());
        assertThat(jdbc.queryForMap("SELECT comment, hidden_reason FROM reviews WHERE id = ?", id)).containsEntry("comment", null).containsEntry("hidden_reason", null);
    }

    @Test
    void readingOnSkipsAndRepeatsNothingWhileReviewsComeAndGo() throws Exception {
        List<Long> stays = new ArrayList<>();
        for (int i = 0; i < 7; i++) stays.add(write(5, "No. " + i));

        JsonNode first = json.readTree(send(GET, reviews() + "?size=3", null, null).andReturn().getResponse().getContentAsString());
        assertThat(first.findValuesAsText("comment")).containsExactly("No. 6", "No. 5", "No. 4");
        write(5, "New");
        send(DELETE, mine(stays.get(4)), guest, null).andExpect(status().isOk()); // the very one to go on from
        send(PUT, hidden(reviewOf(stays.get(2))), admin, "{\"reason\":\"Spam\"}").andExpect(status().isNoContent());

        JsonNode second = json.readTree(send(GET, reviews() + "?size=3&before=" + first.get("next"), null, null).andReturn().getResponse().getContentAsString());
        assertThat(second.findValuesAsText("comment")).containsExactly("No. 3", "No. 1", "No. 0");
        assertThat(second.get("next").isNull()).isTrue();
    }

    @Test
    void ofSimultaneousReviewsOfOneStayOneIsKept() throws Exception {
        for (int round = 1; round <= 10; round++) {
            Long stay = stay("CHECKED_OUT", 1);
            List<Callable<Integer>> attempts = new ArrayList<>();
            for (int n = 1; n <= 8; n++) {
                String body = review(n % 5 + 1, "Attempt " + n, null);
                attempts.add(() -> statusOf(send(POST, mine(stay), guest, body)));
            }
            assertThat(atOnce(attempts)).containsOnly(200, 409).containsOnlyOnce(200);
            rating().andExpect(jsonPath("$.reviews").value(round));
        }
        assertThat(counted()).isEqualTo(actual());
    }

    /** New reviews, edits, deletions, hiding and showing, all at once and several of them on the same review. */
    @Test
    void theRatingStaysRightWhateverHappensAtOnce() throws Exception {
        List<Long> stays = new ArrayList<>();
        for (int i = 0; i < 24; i++) stays.add(stay("CHECKED_OUT", 1));
        List<Callable<Integer>> writes = new ArrayList<>();
        for (int i = 0; i < 16; i++) {
            Long stay = stays.get(i);
            String body = review(i % 5 + 1, "First", null);
            writes.add(() -> statusOf(send(POST, mine(stay), guest, body)));
        }
        assertThat(atOnce(writes)).containsOnly(200); // the very first ones also create the hotel's row together
        assertThat(counted()).isEqualTo(actual());

        List<Callable<Integer>> changes = new ArrayList<>();
        for (int i = 16; i < 24; i++) {
            Long stay = stays.get(i);
            String body = review(i % 5 + 1, "Later", null);
            changes.add(() -> statusOf(send(POST, mine(stay), guest, body)));
        }
        for (int i = 0; i < 16; i++) {
            Long stay = stays.get(i);
            Long id = reviewOf(stay);
            String body = review((i + 2) % 5 + 1, "Edited", 0);
            changes.add(() -> statusOf(send(PUT, mine(stay), guest, body)));
            changes.add(() -> statusOf(send(PUT, hidden(id), admin, "{\"reason\":\"Spam\"}")));
            if (i % 2 == 0) changes.add(() -> statusOf(send(DELETE, hidden(id), admin, null)));
            if (i % 4 == 1) changes.add(() -> statusOf(send(DELETE, mine(stay), guest, null)));
        }
        Collections.shuffle(changes);
        assertThat(atOnce(changes)).containsAnyOf(200, 204).allMatch(status -> status < 500);
        assertThat(counted()).isEqualTo(actual());

        // None of it counts as a change to the hotel: a manager who opened the form before can still save.
        send(PUT, "/api/v1/hotels/" + hotel, owner, "{\"name\":\"Renamed\",\"city\":\"Hue\",\"starRating\":3,\"version\":0}").andExpect(status().isOk());
        assertThat(counted()).isEqualTo(actual());
    }

    /** As kept in hotel_ratings, and as it really is. */
    private Map<String, Object> counted() {
        return jdbc.queryForMap("SELECT rated_1, rated_2, rated_3, rated_4, rated_5, reviews, average FROM hotel_ratings WHERE hotel_id = ?", hotel);
    }

    private Map<String, Object> actual() {
        return jdbc.queryForMap("""
                SELECT count(*) FILTER (WHERE rating = 1)::int AS rated_1, count(*) FILTER (WHERE rating = 2)::int AS rated_2,
                       count(*) FILTER (WHERE rating = 3)::int AS rated_3, count(*) FILTER (WHERE rating = 4)::int AS rated_4,
                       count(*) FILTER (WHERE rating = 5)::int AS rated_5, count(*)::int AS reviews, round(avg(rating), 1) AS average
                FROM reviews WHERE hotel_id = ? AND hidden_at IS NULL AND deleted_at IS NULL""", hotel);
    }

    private static <T> List<T> atOnce(List<Callable<T>> attempts) throws Exception {
        CyclicBarrier together = new CyclicBarrier(attempts.size());
        try (var threads = Executors.newFixedThreadPool(attempts.size())) {
            List<Callable<T>> started = attempts.stream().<Callable<T>>map(attempt -> () -> {
                together.await();
                return attempt.call();
            }).toList();
            return threads.invokeAll(started).stream().map(f -> f.resultNow()).toList();
        }
    }

    private static int statusOf(ResultActions result) { return result.andReturn().getResponse().getStatus(); }

    private Long write(int rating, String comment) throws Exception {
        Long stay = stay("CHECKED_OUT", 1);
        send(POST, mine(stay), guest, review(rating, comment, null)).andExpect(status().isOk());
        return stay;
    }

    private Long stay(String status, int endedDaysAgo) {
        return jdbc.queryForObject("""
                INSERT INTO reservations (customer_id, hotel_id, room_id, check_in, check_out, guests, total_amount, status)
                VALUES (?, ?, ?, ?, ?, 2, 1000, ?) RETURNING id""", Long.class,
                guestId, hotel, room, TODAY.minusDays(endedDaysAgo + 2), TODAY.minusDays(endedDaysAgo), status);
    }

    private Long user(String email, String name, String role) {
        return jdbc.queryForObject("INSERT INTO users (email, password, full_name, role) VALUES (?, 'not-a-login', ?, ?) RETURNING id", Long.class, email, name, role);
    }

    private Long reviewOf(Long stay) { return jdbc.queryForObject("SELECT id FROM reviews WHERE reservation_id = ?", Long.class, stay); }

    private ResultActions rating() throws Exception { return send(GET, "/api/v1/hotels/" + hotel + "/rating", null, null); }

    private String reviews() { return "/api/v1/hotels/" + hotel + "/reviews"; }

    private String managed(String more) { return "/api/v1/manager/hotels/" + hotel + more; }

    private String reply(Long id) { return managed("/reviews/" + id + "/reply"); }

    private static String hidden(Long id) { return "/api/v1/admin/reviews/" + id + "/hidden"; }

    private static String mine(Long stay) { return "/api/v1/reservations/" + stay + "/review"; }

    private static String review(int rating, String comment, Integer version) {
        return "{\"rating\":%d,\"comment\":\"%s\",\"version\":%s}".formatted(rating, comment.replace("\r", "\\r").replace("\n", "\\n"), version);
    }

    private ResultActions send(HttpMethod method, String url, String token, String body) throws Exception {
        var req = request(method, url);
        if (token != null) req.header("Authorization", "Bearer " + token);
        if (body != null) req.contentType(MediaType.APPLICATION_JSON).content(body);
        return mockMvc.perform(req);
    }
}
