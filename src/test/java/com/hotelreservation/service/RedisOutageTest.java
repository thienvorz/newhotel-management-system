package com.hotelreservation.service;

import com.hotelreservation.AbstractIntegrationTest;
import com.hotelreservation.domain.enums.PaymentGateway;
import com.hotelreservation.dto.reservation.ReservationRequest;
import com.hotelreservation.event.EventPublisher;
import com.hotelreservation.exception.RoomUnavailableException;
import com.hotelreservation.payment.SimulatedWebhookSender;
import com.hotelreservation.security.JwtService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.web.servlet.MockMvc;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Redis makes things faster; nothing customers do may depend on it. */
@AutoConfigureMockMvc
class RedisOutageTest extends AbstractIntegrationTest {

    @Autowired MockMvc mockMvc;
    @Autowired JwtService jwtService;
    @Autowired ReservationService reservationService;
    @Autowired JdbcTemplate jdbc;
    @MockBean EventPublisher eventPublisher;
    @MockBean SimulatedWebhookSender webhookSender;

    private Long hotelId;
    private Long roomId;

    /** A paused server accepts connections but never answers, the slowest way for Redis to fail. */
    @BeforeEach
    void stopRedis() {
        hotelId = jdbc.queryForObject("INSERT INTO hotels (name, city, star_rating, manager_id) VALUES ('Outage', 'Hue', 3, 2) RETURNING id", Long.class);
        roomId = jdbc.queryForObject("INSERT INTO rooms (hotel_id, room_number, room_type, capacity, price) VALUES (?, '1', 'STANDARD', 2, 1000) RETURNING id",
                Long.class, hotelId);
        redis.getDockerClient().pauseContainerCmd(redis.getContainerId()).exec();
    }

    @AfterEach
    void startRedis() {
        redis.getDockerClient().unpauseContainerCmd(redis.getContainerId()).exec();
    }

    @Test
    void simultaneousBookingsStillHaveOneWinner() throws Exception {
        LocalDate checkIn = LocalDate.now().plusDays(10);
        ReservationRequest request = new ReservationRequest(roomId, checkIn, checkIn.plusDays(2), 2, PaymentGateway.STRIPE, null, 0);
        int threads = 10;
        int winners = 0;
        List<Throwable> rejections = new ArrayList<>();
        CyclicBarrier start = new CyclicBarrier(threads);
        try (ExecutorService pool = Executors.newFixedThreadPool(threads)) {
            List<Future<?>> attempts = new ArrayList<>();
            for (int i = 0; i < threads; i++) {
                attempts.add(pool.submit(() -> { start.await(); return reservationService.book(request, 3L, null); }));
            }
            for (Future<?> attempt : attempts) {
                try {
                    attempt.get();
                    winners++;
                } catch (ExecutionException e) {
                    rejections.add(e.getCause());
                }
            }
        }

        assertThat(rejections).allSatisfy(e -> assertThat(e).isInstanceOf(RoomUnavailableException.class));
        assertThat(winners).isEqualTo(1);
        assertThat(jdbc.queryForObject("SELECT count(*) FROM reservations WHERE room_id = ?", Long.class, roomId)).isEqualTo(1);
    }

    /** The one exception: without a queue the whole crowd would arrive at once. It gets a clear answer instead. */
    @Test
    void flashSalesPause() throws Exception {
        mockMvc.perform(get("/api/v1/flash-sales/1/queue/some-ticket")).andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.message").value("The queue is not available at the moment, please try again"));
    }

    @Test
    void hotelsCanBeReadAndChanged() throws Exception {
        String url = "/api/v1/hotels/" + hotelId;
        mockMvc.perform(get(url)).andExpect(status().isOk()).andExpect(jsonPath("$.name").value("Outage"));
        mockMvc.perform(put(url).header("Authorization", "Bearer " + jwtService.generateAccessToken("manager@hotel.com", "HOTEL_MANAGER", 0))
                        .contentType(MediaType.APPLICATION_JSON).content("{\"name\":\"Renamed\",\"city\":\"Hue\",\"starRating\":3,\"version\":0}"))
                .andExpect(status().isOk());
        mockMvc.perform(get(url)).andExpect(status().isOk()).andExpect(jsonPath("$.name").value("Renamed"));
    }
}
