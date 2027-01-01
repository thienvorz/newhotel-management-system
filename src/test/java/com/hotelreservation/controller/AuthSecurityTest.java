package com.hotelreservation.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.hotelreservation.AbstractIntegrationTest;
import com.hotelreservation.security.DemoAccounts;
import com.hotelreservation.security.JwtService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.ThreadLocalRandom;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.not;
import static org.hamcrest.Matchers.containsString;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Stolen tokens, disabled accounts, password guessing, leaky errors and public demo passwords. */
@AutoConfigureMockMvc
class AuthSecurityTest extends AbstractIntegrationTest {

    private static final String PASSWORD = "correct-horse";

    @Autowired MockMvc mockMvc;
    @Autowired ObjectMapper objectMapper;
    @Autowired JdbcTemplate jdbc;
    @Autowired JwtService jwtService;

    /** A new account and address per test, so attempts counted by one don't affect another. */
    private final String email = UUID.randomUUID() + "@test.com";
    private final String address = randomAddress();

    @Test
    void refreshTokenWorksOnceAndReuseEndsEverySession() throws Exception {
        JsonNode phone = register();
        String laptop = refreshTokenOf(login(PASSWORD));

        String phoneNext = refreshTokenOf(refresh(refreshTokenOf(phone)).andExpect(status().isOk()));
        refresh(refreshTokenOf(phone)).andExpect(status().isUnauthorized()); // the copied token

        refresh(phoneNext).andExpect(status().isUnauthorized());
        refresh(laptop).andExpect(status().isUnauthorized());
        login(PASSWORD).andExpect(status().isOk());
    }

    @Test
    void simultaneousUseOfOneTokenLeavesNoWorkingSession() throws Exception {
        String token = refreshTokenOf(register());

        List<String> issued = new ArrayList<>();
        for (String body : together(8, () -> {
            var response = refresh(token).andReturn().getResponse();
            return response.getStatus() == 200 ? response.getContentAsString() : null;
        })) {
            if (body != null) issued.add(refreshTokenOf(objectMapper.readTree(body)));
        }

        assertThat(issued).hasSize(1);
        refresh(issued.get(0)).andExpect(status().isUnauthorized());
    }

    @Test
    void logoutEndsOnlyThisSession() throws Exception {
        String phone = refreshTokenOf(register());
        String laptop = refreshTokenOf(login(PASSWORD));

        postJson("/api/v1/auth/logout", "{\"refreshToken\":\"%s\"}".formatted(phone)).andExpect(status().isNoContent());

        refresh(phone).andExpect(status().isUnauthorized());
        refresh(laptop).andExpect(status().isOk());
    }

    @Test
    void disablingAnAccountLocksItOutAtOnce() throws Exception {
        JsonNode session = register();
        myReservations(session.get("accessToken").asText()).andExpect(status().isOk());

        jdbc.update("UPDATE users SET enabled = false WHERE email = ?", email);

        myReservations(session.get("accessToken").asText()).andExpect(status().isUnauthorized());
        refresh(refreshTokenOf(session)).andExpect(status().isUnauthorized());
    }

    @Test
    void guessingOnePasswordIsBlockedWithoutLockingOutTheOwner() throws Exception {
        register();
        for (int i = 0; i < 5; i++) login("wrong-password").andExpect(status().isUnauthorized());

        login(PASSWORD).andExpect(status().isTooManyRequests()).andExpect(header().exists("Retry-After"));
        loginFrom(address, email.toUpperCase(), PASSWORD).andExpect(status().isTooManyRequests());
        loginFrom(randomAddress(), email, PASSWORD).andExpect(status().isOk());
    }

    @Test
    void simultaneousGuessesCannotSlipPastTheLimit() throws Exception {
        register();
        List<Integer> statuses = together(20, () -> login("wrong-password").andReturn().getResponse().getStatus());

        assertThat(statuses).filteredOn(s -> s == 401).hasSize(5);
        assertThat(statuses).filteredOn(s -> s == 429).hasSize(15);
    }

    @Test
    void signingInClearsEarlierTypos() throws Exception {
        register();
        for (int round = 0; round < 3; round++) {
            for (int i = 0; i < 4; i++) login("wrong-password").andExpect(status().isUnauthorized());
            login(PASSWORD).andExpect(status().isOk());
        }
    }

    @Test
    void oneAddressCannotTryManyAccounts() throws Exception {
        for (int i = 0; i < 50; i++) {
            loginFrom(address, "victim" + i + "-" + email, "wrong-password").andExpect(status().isUnauthorized());
        }
        loginFrom(address, "victim50-" + email, "wrong-password").andExpect(status().isTooManyRequests());
    }

    @Test
    void errorsDoNotRevealInternals() throws Exception {
        String manager = jwtService.generateAccessToken("manager@hotel.com", "HOTEL_MANAGER");
        String room = """
                {"roomNumber":"101","roomType":"DELUXE","capacity":2,"price":1}"""; // hotel 1 already has a 101
        mockMvc.perform(post("/api/v1/hotels/1/rooms").header("Authorization", "Bearer " + manager)
                        .contentType(MediaType.APPLICATION_JSON).content(room))
                .andExpect(status().isInternalServerError())
                .andExpect(jsonPath("$.message").value("Something went wrong on our side"));

        postJson("/api/v1/auth/login", "{bad").andExpect(status().isBadRequest())
                .andExpect(content().string(not(containsString("JSON"))));
        mockMvc.perform(get("/api/v1/hotels/abc")).andExpect(status().isBadRequest())
                .andExpect(content().string(not(containsString("java."))));
        mockMvc.perform(get("/api/v1/auth/login")).andExpect(status().isMethodNotAllowed());
    }

    @Test
    void demoAccountsWorkOnlyWhereTurnedOn() throws Exception {
        try {
            new DemoAccounts(jdbc, false).apply();
            loginFrom(address, "admin@hotel.com", "password123").andExpect(status().isUnauthorized());
        } finally {
            new DemoAccounts(jdbc, true).apply();
        }
        loginFrom(address, "admin@hotel.com", "password123").andExpect(status().isOk());
    }

    private JsonNode register() throws Exception {
        return json(postJson("/api/v1/auth/register", """
                {"email":"%s","password":"%s","fullName":"Test"}""".formatted(email, PASSWORD)).andExpect(status().isOk()));
    }

    private ResultActions login(String password) throws Exception {
        return loginFrom(address, email, password);
    }

    private ResultActions loginFrom(String from, String email, String password) throws Exception {
        return mockMvc.perform(post("/api/v1/auth/login").with(r -> { r.setRemoteAddr(from); return r; })
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"%s\",\"password\":\"%s\"}".formatted(email, password)));
    }

    private ResultActions refresh(String refreshToken) throws Exception {
        return postJson("/api/v1/auth/refresh", "{\"refreshToken\":\"%s\"}".formatted(refreshToken));
    }

    private ResultActions myReservations(String accessToken) throws Exception {
        return mockMvc.perform(get("/api/v1/reservations/me").header("Authorization", "Bearer " + accessToken));
    }

    private ResultActions postJson(String url, String body) throws Exception {
        return mockMvc.perform(post(url).contentType(MediaType.APPLICATION_JSON).content(body));
    }

    private JsonNode json(ResultActions result) throws Exception {
        return objectMapper.readTree(result.andReturn().getResponse().getContentAsString());
    }

    private String refreshTokenOf(ResultActions result) throws Exception {
        return refreshTokenOf(json(result));
    }

    private static String refreshTokenOf(JsonNode session) {
        return session.get("refreshToken").asText();
    }

    private static String randomAddress() {
        ThreadLocalRandom r = ThreadLocalRandom.current();
        return "203.%d.%d.%d".formatted(r.nextInt(256), r.nextInt(256), r.nextInt(256));
    }

    private interface Call<T> { T run() throws Exception; }

    private static <T> List<T> together(int threads, Call<T> call) throws Exception {
        CyclicBarrier start = new CyclicBarrier(threads);
        try (ExecutorService pool = Executors.newFixedThreadPool(threads)) {
            List<Future<T>> futures = new ArrayList<>();
            for (int i = 0; i < threads; i++) futures.add(pool.submit(() -> { start.await(); return call.run(); }));
            List<T> results = new ArrayList<>();
            for (Future<T> f : futures) results.add(f.get());
            return results;
        }
    }
}
