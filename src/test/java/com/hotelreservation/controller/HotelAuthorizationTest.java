package com.hotelreservation.controller;

import com.hotelreservation.AbstractIntegrationTest;
import com.hotelreservation.domain.User;
import com.hotelreservation.domain.enums.Role;
import com.hotelreservation.repository.HotelRepository;
import com.hotelreservation.repository.UserRepository;
import com.hotelreservation.security.JwtService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.junit.jupiter.Container;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.http.HttpMethod.DELETE;
import static org.springframework.http.HttpMethod.GET;
import static org.springframework.http.HttpMethod.POST;
import static org.springframework.http.HttpMethod.PUT;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Seeded hotel 1 belongs to manager@hotel.com. */
@AutoConfigureMockMvc
class HotelAuthorizationTest extends AbstractIntegrationTest {

    private static final String OWNER = "manager@hotel.com";
    private static final String OTHER_MANAGER = "other-manager@hotel.com";
    private static final String HOTEL = "/api/v1/hotels/1";
    private static final String HOTEL_BODY = """
            {"name":"%s","city":"Bengaluru","starRating":5}""";
    private static final String ROOM_BODY = """
            {"roomNumber":"%s","roomType":"STANDARD","capacity":2,"price":1000}""";

    /** Hotel reads go through the Redis cache. */
    @Container
    static GenericContainer<?> redis = new GenericContainer<>("redis:7-alpine").withExposedPorts(6379);

    @DynamicPropertySource
    static void redisProps(DynamicPropertyRegistry registry) {
        registry.add("spring.data.redis.host", redis::getHost);
        registry.add("spring.data.redis.port", () -> redis.getMappedPort(6379));
    }

    @Autowired MockMvc mockMvc;
    @Autowired JwtService jwtService;
    @Autowired UserRepository userRepository;
    @Autowired HotelRepository hotelRepository;
    @Value("${app.jwt.secret}") String jwtSecret;

    @BeforeEach
    void createOtherManager() {
        if (!userRepository.existsByEmail(OTHER_MANAGER)) {
            userRepository.save(User.builder().email(OTHER_MANAGER).password("not-a-login")
                    .fullName("Other Manager").role(Role.HOTEL_MANAGER).enabled(true).build());
        }
    }

    @Test
    void visitorsCanViewHotelAndRooms() throws Exception {
        // Twice: the first read fills the cache, the second is served from it.
        for (int i = 0; i < 2; i++) {
            send(GET, HOTEL, null, null).andExpect(status().isOk())
                    .andExpect(jsonPath("$.id").value(1))
                    .andExpect(jsonPath("$.amenityIds.length()").value(4));
        }
        send(GET, HOTEL + "/rooms", null, null).andExpect(status().isOk())
                .andExpect(jsonPath("$[0].hotelId").value(1));
    }

    @Test
    void missingOrExpiredTokenIsUnauthorized() throws Exception {
        String expired = new JwtService(jwtSecret, -1000).generateAccessToken("customer@hotel.com", "CUSTOMER");

        send(GET, "/api/v1/reservations/me", expired, null).andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.status").value(401));
        send(GET, "/api/v1/reservations/me", null, null).andExpect(status().isUnauthorized());
        send(PUT, HOTEL, null, HOTEL_BODY.formatted("Hacked")).andExpect(status().isUnauthorized());
    }

    @Test
    void customersAreForbiddenFromStaffEndpoints() throws Exception {
        String customer = token("customer@hotel.com");

        send(POST, "/api/v1/hotels", customer, HOTEL_BODY.formatted("Mine")).andExpect(status().isForbidden())
                .andExpect(jsonPath("$.status").value(403));
        send(GET, "/api/v1/admin/dashboard", customer, null).andExpect(status().isForbidden())
                .andExpect(jsonPath("$.status").value(403));
    }

    @Test
    void managersCannotChangeSomeoneElsesHotel() throws Exception {
        String other = token(OTHER_MANAGER);

        send(PUT, HOTEL, other, HOTEL_BODY.formatted("Hacked")).andExpect(status().isForbidden());
        send(DELETE, HOTEL, other, null).andExpect(status().isForbidden());
        send(POST, HOTEL + "/images?url=http://evil.test/x.png", other, null).andExpect(status().isForbidden());
        send(POST, HOTEL + "/rooms", other, ROOM_BODY.formatted("666")).andExpect(status().isForbidden());

        assertThat(hotelRepository.findById(1L).orElseThrow())
                .satisfies(h -> assertThat(h.getName()).isNotEqualTo("Hacked"))
                .satisfies(h -> assertThat(h.isActive()).isTrue());
    }

    @Test
    void ownerAndAdminCanChangeHotel() throws Exception {
        for (String email : new String[]{OWNER, "admin@hotel.com"}) {
            String name = "Renamed by " + email;
            send(GET, HOTEL, null, null).andExpect(status().isOk()); // cached copy must not go stale
            send(PUT, HOTEL, token(email), HOTEL_BODY.formatted(name)).andExpect(status().isOk());
            send(GET, HOTEL, null, null).andExpect(jsonPath("$.name").value(name));
            send(POST, HOTEL + "/rooms", token(email), ROOM_BODY.formatted("new-" + email))
                    .andExpect(status().isOk());
        }
    }

    private String token(String email) {
        User user = userRepository.findByEmail(email).orElseThrow();
        return jwtService.generateAccessToken(email, user.getRole().name());
    }

    private ResultActions send(HttpMethod method, String url, String token, String body) throws Exception {
        MockHttpServletRequestBuilder req = request(method, url);
        if (token != null) req.header("Authorization", "Bearer " + token);
        if (body != null) req.contentType(MediaType.APPLICATION_JSON).content(body);
        return mockMvc.perform(req);
    }
}
