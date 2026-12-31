package com.hotelreservation.service;

import com.hotelreservation.AbstractIntegrationTest;
import com.hotelreservation.domain.Reservation;
import com.hotelreservation.domain.enums.PaymentGateway;
import com.hotelreservation.domain.enums.PaymentStatus;
import com.hotelreservation.domain.enums.ReservationStatus;
import com.hotelreservation.dto.reservation.ReservationRequest;
import com.hotelreservation.dto.reservation.ReservationResponse;
import com.hotelreservation.event.EventPublisher;
import com.hotelreservation.exception.RoomUnavailableException;
import com.hotelreservation.repository.PaymentRepository;
import com.hotelreservation.repository.ReservationRepository;
import com.hotelreservation.repository.RoomInventoryRepository;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.test.context.ActiveProfiles;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;

/**
 * CONCURRENCY TEST: fire N simultaneous booking requests at the SAME room for
 * the SAME dates. Exactly ONE must be CONFIRMED and every other must be rejected
 * as unavailable. This is the acceptance test for "no double booking".
 *
 * The "loadtest" profile makes STRIPE always succeed; the default mock declines
 * some payments at random, which would leave no winner.
 */
@ActiveProfiles("loadtest")
class ReservationConcurrencyTest extends AbstractIntegrationTest {

    private static final int THREADS = 20;
    private static final Long ROOM_ID = 1L;      // seeded room
    private static final Long CUSTOMER_ID = 3L;  // seeded customer

    @Autowired ReservationService reservationService;
    @Autowired ReservationRepository reservationRepository;
    @Autowired RoomInventoryRepository inventoryRepository;
    @Autowired PaymentRepository paymentRepository;
    @MockBean EventPublisher eventPublisher;

    @Test
    void exactlyOneBookingSucceedsUnderContention() throws Exception {
        LocalDate checkIn = LocalDate.now().plusDays(10);
        LocalDate checkOut = checkIn.plusDays(2);
        ReservationRequest request = new ReservationRequest(ROOM_ID, checkIn, checkOut, 2, PaymentGateway.STRIPE);

        List<ReservationResponse> winners = new ArrayList<>();
        List<Throwable> rejections = new ArrayList<>();
        CyclicBarrier startTogether = new CyclicBarrier(THREADS);
        ExecutorService pool = Executors.newFixedThreadPool(THREADS);
        try {
            List<Future<ReservationResponse>> attempts = new ArrayList<>();
            for (int i = 0; i < THREADS; i++) {
                attempts.add(pool.submit(() -> {
                    startTogether.await(10, TimeUnit.SECONDS);
                    return reservationService.book(request, CUSTOMER_ID);
                }));
            }
            for (Future<ReservationResponse> attempt : attempts) {
                try {
                    winners.add(attempt.get(60, TimeUnit.SECONDS));
                } catch (ExecutionException e) {
                    rejections.add(e.getCause());
                }
            }
        } finally {
            pool.shutdownNow();
        }

        // Losers must be turned away cleanly: any other exception is a bug, not a lost race.
        assertThat(rejections).allSatisfy(e -> assertThat(e).isInstanceOf(RoomUnavailableException.class));
        assertThat(winners).singleElement()
                .satisfies(r -> assertThat(r.status()).isEqualTo(ReservationStatus.CONFIRMED));
        assertThat(rejections).hasSize(THREADS - 1);

        // The database must agree with what callers were told.
        Long winnerId = winners.get(0).id();
        assertThat(reservationRepository.findByCustomerId(CUSTOMER_ID))
                .filteredOn(r -> r.getRoomId().equals(ROOM_ID) && r.getCheckIn().equals(checkIn))
                .extracting(Reservation::getId, Reservation::getStatus)
                .containsExactly(tuple(winnerId, ReservationStatus.CONFIRMED));
        assertThat(inventoryRepository.findByRoomIdAndStayDateBetween(ROOM_ID, checkIn, checkOut))
                .hasSize(2)
                .allSatisfy(night -> {
                    assertThat(night.isBooked()).isTrue();
                    assertThat(night.getReservationId()).isEqualTo(winnerId);
                });
        assertThat(paymentRepository.findByReservationId(winnerId)).get()
                .satisfies(p -> assertThat(p.getStatus()).isEqualTo(PaymentStatus.SUCCESS));
    }
}
