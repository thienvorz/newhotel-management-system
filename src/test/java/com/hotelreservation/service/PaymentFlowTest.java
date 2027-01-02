package com.hotelreservation.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.hotelreservation.AbstractIntegrationTest;
import com.hotelreservation.config.KafkaTopicsConfig;
import com.hotelreservation.domain.Payment;
import com.hotelreservation.domain.Reservation;
import com.hotelreservation.domain.enums.PaymentGateway;
import com.hotelreservation.domain.enums.PaymentStatus;
import com.hotelreservation.domain.enums.ReservationStatus;
import com.hotelreservation.dto.reservation.ReservationRequest;
import com.hotelreservation.dto.reservation.ReservationResponse;
import com.hotelreservation.event.EventPublisher;
import com.hotelreservation.exception.BusinessException;
import com.hotelreservation.exception.RoomUnavailableException;
import com.hotelreservation.payment.PaymentWebhook;
import com.hotelreservation.payment.PaymentWebhook.Outcome;
import com.hotelreservation.payment.SimulatedLedger;
import com.hotelreservation.payment.SimulatedWebhookSender;
import com.hotelreservation.payment.WebhookSignature;
import com.hotelreservation.repository.PaymentRepository;
import com.hotelreservation.repository.ReservationRepository;
import com.hotelreservation.repository.RoomInventoryRepository;
import com.hotelreservation.scheduler.ReservationScheduler;
import com.hotelreservation.security.JwtService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.mock.mockito.MockBean;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;

import java.math.BigDecimal;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.timeout;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Payment outcomes arriving normally, twice, forged, late, never, and at the same moment as expiry. */
@AutoConfigureMockMvc
class PaymentFlowTest extends AbstractIntegrationTest {

    private static final Long ROOM_ID = 2L;
    private static final Long CUSTOMER_ID = 3L;
    /** Every booking gets its own dates, so tests never compete for a room. */
    private static final AtomicInteger NEXT_DAY = new AtomicInteger(30);

    @Autowired MockMvc mockMvc;
    @Autowired ObjectMapper objectMapper;
    @Autowired WebhookSignature signature;
    @Autowired JwtService jwtService;
    @Autowired ReservationService reservationService;
    @Autowired PaymentService paymentService;
    @Autowired PaymentWebhookService webhookService;
    @Autowired PaymentReconciliationService reconciliationService;
    @Autowired ReservationScheduler scheduler;
    @Autowired SimulatedLedger ledger;
    @Autowired StringRedisTemplate redis;
    @Autowired ReservationRepository reservationRepository;
    @Autowired PaymentRepository paymentRepository;
    @Autowired RoomInventoryRepository inventoryRepository;
    @MockBean EventPublisher eventPublisher;
    @MockBean SimulatedWebhookSender webhookSender; // tests deliver the webhooks themselves

    @Test
    void bookingReturnsBeforePaymentAndSuccessWebhookConfirmsOnce() throws Exception {
        ReservationResponse held = book();
        assertThat(held.status()).isEqualTo(ReservationStatus.PAYMENT_PENDING);
        verify(webhookSender, timeout(5000)).sendAfter(any(), any()); // the gateway was asked to collect

        PaymentWebhook webhook = webhook(held, Outcome.SUCCEEDED);
        deliver(webhook, 200);
        deliver(webhook, 200); // gateways redeliver

        assertState(held, ReservationStatus.CONFIRMED, PaymentStatus.SUCCESS, true);
        assertThat(reservation(held).getExpiresAt()).isNull();
        verify(eventPublisher, times(1))
                .publish(eq(KafkaTopicsConfig.RESERVATION_CONFIRMED), eq(held.id().toString()), any());
    }

    @Test
    void failedPaymentReleasesTheRoom() throws Exception {
        ReservationResponse held = book();
        deliver(webhook(held, Outcome.FAILED), 200);

        assertState(held, ReservationStatus.CANCELLED, PaymentStatus.FAILED, false);
        assertThat(reservationService.book(sameDates(held), CUSTOMER_ID, null).id()).isNotEqualTo(held.id());
    }

    @Test
    void successAfterAFailureIsRefunded() throws Exception {
        ReservationResponse held = book();
        deliver(webhook(held, Outcome.FAILED), 200);
        deliver(webhook(held, Outcome.SUCCEEDED), 200);

        assertState(held, ReservationStatus.CANCELLED, PaymentStatus.REFUND_PENDING, false);
    }

    @Test
    void forgedReplayedOrAlteredWebhooksAreRejected() throws Exception {
        ReservationResponse held = book();
        byte[] body = objectMapper.writeValueAsBytes(webhook(held, Outcome.SUCCEEDED));
        byte[] altered = objectMapper.writeValueAsBytes(webhook(held, Outcome.SUCCEEDED));

        deliver(body, null, 401);
        deliver(body, "t=1,v1=" + "0".repeat(64), 401);
        deliver(body, signature.sign(body, Instant.now().minus(Duration.ofMinutes(10))), 401);
        deliver(altered, signature.sign(body, Instant.now()), 401);
        deliver(new PaymentWebhook("evt-" + UUID.randomUUID(), held.id(), Outcome.SUCCEEDED, "tx", BigDecimal.ONE), 422);

        assertState(held, ReservationStatus.PAYMENT_PENDING, PaymentStatus.INITIATED, true);
    }

    @Test
    void paymentArrivingAfterExpiryIsRefundedAndDoesNotTakeTheRoomBack() throws Exception {
        ReservationResponse late = book();
        letPaymentWindowPass(late);
        assertThat(reservationService.expire(late.id())).isTrue();
        ReservationResponse next = reservationService.book(sameDates(late), CUSTOMER_ID, null);

        deliver(webhook(late, Outcome.SUCCEEDED), 200);

        assertThat(reservation(late).getStatus()).isEqualTo(ReservationStatus.CANCELLED);
        assertThat(payment(late).getStatus()).isEqualTo(PaymentStatus.REFUND_PENDING);
        assertState(next, ReservationStatus.PAYMENT_PENDING, PaymentStatus.INITIATED, true);

        paymentService.processPendingRefunds();
        assertThat(payment(late).getStatus()).isEqualTo(PaymentStatus.REFUNDED);
    }

    @Test
    void paymentRacingWithExpiryEndsPaidOrRefundedNeverInBetween() throws Exception {
        for (int i = 0; i < 25; i++) {
            ReservationResponse held = book();
            letPaymentWindowPass(held);
            PaymentWebhook webhook = webhook(held, Outcome.SUCCEEDED);

            List<Object> results = together(List.of(
                    () -> { webhookService.handle(webhook); return "ok"; },
                    () -> { webhookService.handle(webhook); return "ok"; },
                    () -> { reservationService.expire(held.id()); return "ok"; }));

            assertThat(results).containsOnly("ok");
            if (reservation(held).getStatus() == ReservationStatus.CONFIRMED) {
                assertState(held, ReservationStatus.CONFIRMED, PaymentStatus.SUCCESS, true);
            } else {
                assertState(held, ReservationStatus.CANCELLED, PaymentStatus.REFUND_PENDING, false);
            }
        }
    }

    @Test
    void cancellingAPaidReservationRefundsOnceAndCannotBeRepeated() throws Exception {
        ReservationResponse held = book();
        deliver(webhook(held, Outcome.SUCCEEDED), 200);

        reservationService.cancel(held.id(), CUSTOMER_ID);
        assertState(held, ReservationStatus.CANCELLED, PaymentStatus.REFUND_PENDING, false);

        paymentService.processPendingRefunds();
        assertThatThrownBy(() -> reservationService.cancel(held.id(), CUSTOMER_ID)).isInstanceOf(BusinessException.class);
        assertState(held, ReservationStatus.CANCELLED, PaymentStatus.REFUNDED, false);
    }

    @Test
    void paidStaysCannotBeRefundedOnceTheyBegin() throws Exception {
        ReservationResponse held = book();
        deliver(webhook(held, Outcome.SUCCEEDED), 200);

        for (int daysAgo : new int[]{0, 10}) {
            moveCheckInTo(held, LocalDate.now().minusDays(daysAgo));
            assertThatThrownBy(() -> reservationService.cancel(held.id(), CUSTOMER_ID))
                    .isInstanceOf(BusinessException.class).hasMessageContaining("before its check-in day");
        }
        moveCheckInTo(held, held.checkIn());
        assertState(held, ReservationStatus.CONFIRMED, PaymentStatus.SUCCESS, true);

        moveCheckInTo(held, LocalDate.now().plusDays(1));
        assertThat(reservationService.cancel(held.id(), CUSTOMER_ID).status()).isEqualTo(ReservationStatus.CANCELLED);
    }

    @Test
    void sameIdempotencyKeyBooksOnce() throws Exception {
        ReservationRequest request = newRequest();
        String key = UUID.randomUUID().toString();
        List<Callable<Object>> clicks = new ArrayList<>();
        for (int i = 0; i < 10; i++) clicks.add(() -> reservationService.book(request, CUSTOMER_ID, key).id());

        Set<Object> ids = new HashSet<>();
        for (Object result : together(clicks)) {
            // A twin that arrives before the first commits is told to retry; it never books again.
            if (result instanceof Throwable t) assertThat(t).isInstanceOf(RoomUnavailableException.class);
            else ids.add(result);
        }
        assertThat(ids).hasSize(1);
        assertThat(reservationService.book(request, CUSTOMER_ID, key).id()).isIn(ids);

        ReservationRequest other = newRequest();
        assertThatThrownBy(() -> reservationService.book(other, CUSTOMER_ID, key))
                .isInstanceOf(BusinessException.class).hasMessageContaining("different booking");
    }

    @Test
    void customersSeeOnlyTheirOwnReservation() throws Exception {
        ReservationResponse held = book();
        String owner = jwtService.generateAccessToken("customer@hotel.com", "CUSTOMER", 0);
        mockMvc.perform(get("/api/v1/reservations/" + held.id()).header("Authorization", "Bearer " + owner))
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("PAYMENT_PENDING"));

        assertThatThrownBy(() -> reservationService.get(held.id(), 999L)).hasMessageContaining("not found");
    }

    @Test
    void lostWebhookIsRecoveredByAskingTheGateway() {
        ReservationResponse paid = book();
        ReservationResponse declined = book();
        gatewaySays(paid, Outcome.SUCCEEDED, Instant.now());
        gatewaySays(declined, Outcome.FAILED, Instant.now());

        reconciliationService.reconcileDuePayments(); // too early: the webhook may still come
        assertState(paid, ReservationStatus.PAYMENT_PENDING, PaymentStatus.INITIATED, true);

        makeDue(paid);
        makeDue(declined);
        reconciliationService.reconcileDuePayments();
        assertState(paid, ReservationStatus.CONFIRMED, PaymentStatus.SUCCESS, true);
        assertState(declined, ReservationStatus.CANCELLED, PaymentStatus.FAILED, false);
    }

    @Test
    void expiryAsksTheGatewayBeforeTakingAPaidRoomAway() {
        ReservationResponse paid = book();
        ReservationResponse unpaid = book();
        gatewaySays(paid, Outcome.SUCCEEDED, Instant.now());
        gatewaySays(unpaid, Outcome.SUCCEEDED, Instant.now().plusSeconds(600));
        letPaymentWindowPass(paid);
        letPaymentWindowPass(unpaid);

        scheduler.releaseExpiredReservations();

        assertState(paid, ReservationStatus.CONFIRMED, PaymentStatus.SUCCESS, true);
        assertState(unpaid, ReservationStatus.CANCELLED, PaymentStatus.INITIATED, false);

        // The second customer's payment goes through later, and that webhook is lost too.
        gatewaySays(unpaid, Outcome.SUCCEEDED, Instant.now());
        makeDue(unpaid);
        reconciliationService.reconcileDuePayments();
        assertState(unpaid, ReservationStatus.CANCELLED, PaymentStatus.REFUND_PENDING, false);
    }

    @Test
    void roomsAreReleasedEvenWhenTheGatewayIsDown() {
        ReservationResponse held = book();
        gatewayIsDownFor(held);
        letPaymentWindowPass(held);

        scheduler.releaseExpiredReservations();

        // Still INITIATED, so reconciliation keeps asking until it knows about the money.
        assertState(held, ReservationStatus.CANCELLED, PaymentStatus.INITIATED, false);
    }

    @Test
    void unansweredChecksBackOff() {
        ReservationResponse held = book();
        gatewayIsDownFor(held);
        makeDue(held);

        reconciliationService.reconcileDuePayments();
        assertThat(payment(held).getAttempts()).isEqualTo(1);
        reconciliationService.reconcileDuePayments(); // not due again yet
        assertThat(payment(held).getAttempts()).isEqualTo(1);

        makeDue(held);
        reconciliationService.reconcileDuePayments();
        assertThat(payment(held).getAttempts()).isEqualTo(2);
        assertThat(payment(held).getNextCheckAt())
                .isBetween(Instant.now().plusSeconds(90), Instant.now().plusSeconds(150));
    }

    @Test
    void paymentTheGatewayNeverSawIsClosedButStillRefundedIfItTurnsUp() throws Exception {
        ReservationResponse held = book();
        awaitPaymentRequest(held);
        redis.delete(SimulatedLedger.key(held.id()));

        reconciliationService.check(List.of(held.id())); // customer may still be waiting
        assertState(held, ReservationStatus.PAYMENT_PENDING, PaymentStatus.INITIATED, true);

        reservationService.cancel(held.id(), CUSTOMER_ID);
        reconciliationService.check(List.of(held.id()));
        assertState(held, ReservationStatus.CANCELLED, PaymentStatus.FAILED, false);

        deliver(webhook(held, Outcome.SUCCEEDED), 200);
        assertState(held, ReservationStatus.CANCELLED, PaymentStatus.REFUND_PENDING, false);
    }

    @Test
    void reconciliationRacingWithTheWebhookSettlesOnce() throws Exception {
        for (int i = 0; i < 10; i++) {
            ReservationResponse held = book();
            gatewaySays(held, Outcome.SUCCEEDED, Instant.now());
            makeDue(held);
            PaymentWebhook webhook = webhook(held, Outcome.SUCCEEDED);

            List<Object> results = together(List.of(
                    () -> { webhookService.handle(webhook); return "ok"; },
                    () -> { reconciliationService.reconcileDuePayments(); return "ok"; },
                    () -> { reconciliationService.reconcileDuePayments(); return "ok"; }));

            assertThat(results).containsOnly("ok");
            assertState(held, ReservationStatus.CONFIRMED, PaymentStatus.SUCCESS, true);
            verify(eventPublisher, times(1))
                    .publish(eq(KafkaTopicsConfig.RESERVATION_CONFIRMED), eq(held.id().toString()), any());
        }
    }

    /** Overwrites the simulated gateway's random decision, once it has made one. */
    private void gatewaySays(ReservationResponse r, Outcome outcome, Instant settlesAt) {
        awaitPaymentRequest(r);
        redis.delete(SimulatedLedger.key(r.id()));
        ledger.recordOnce(new SimulatedLedger.Entry(webhook(r, outcome), settlesAt));
    }

    private void gatewayIsDownFor(ReservationResponse r) {
        awaitPaymentRequest(r);
        redis.opsForValue().set(SimulatedLedger.key(r.id()), "unreadable"); // makes lookUp() throw
    }

    private void awaitPaymentRequest(ReservationResponse r) {
        verify(webhookSender, timeout(5000)).sendAfter(any(), argThat(w -> w.reservationId().equals(r.id())));
    }

    private void makeDue(ReservationResponse r) {
        Payment payment = payment(r);
        payment.setNextCheckAt(Instant.now().minusSeconds(1));
        paymentRepository.save(payment);
    }

    private ReservationResponse book() {
        return reservationService.book(newRequest(), CUSTOMER_ID, null);
    }

    private ReservationRequest newRequest() {
        LocalDate checkIn = LocalDate.now().plusDays(NEXT_DAY.getAndAdd(2));
        return new ReservationRequest(ROOM_ID, checkIn, checkIn.plusDays(2), 2, PaymentGateway.STRIPE, null, 0);
    }

    private ReservationRequest sameDates(ReservationResponse r) {
        return new ReservationRequest(r.roomId(), r.checkIn(), r.checkOut(), 2, PaymentGateway.STRIPE, null, 0);
    }

    private PaymentWebhook webhook(ReservationResponse r, Outcome outcome) {
        return new PaymentWebhook("evt-" + UUID.randomUUID(), r.id(), outcome,
                outcome == Outcome.SUCCEEDED ? "tx-" + r.id() : null, r.amountDue());
    }

    private void deliver(PaymentWebhook webhook, int expectedStatus) throws Exception {
        byte[] body = objectMapper.writeValueAsBytes(webhook);
        deliver(body, signature.sign(body, Instant.now()), expectedStatus);
    }

    private void deliver(byte[] body, String header, int expectedStatus) throws Exception {
        var request = post("/api/v1/payments/webhook").contentType(MediaType.APPLICATION_JSON).content(body);
        if (header != null) request.header(WebhookSignature.HEADER, header);
        mockMvc.perform(request).andExpect(status().is(expectedStatus));
    }

    private void moveCheckInTo(ReservationResponse r, LocalDate checkIn) {
        Reservation reservation = reservation(r);
        reservation.setCheckIn(checkIn);
        reservationRepository.save(reservation);
    }

    private void letPaymentWindowPass(ReservationResponse r) {
        Reservation reservation = reservation(r);
        reservation.setExpiresAt(Instant.now().minusSeconds(1));
        reservationRepository.save(reservation);
    }

    /** Runs the tasks at the same moment; a task's result is its return value or the exception it threw. */
    private List<Object> together(List<Callable<Object>> tasks) throws Exception {
        CyclicBarrier start = new CyclicBarrier(tasks.size());
        ExecutorService pool = Executors.newFixedThreadPool(tasks.size());
        try {
            List<Future<Object>> futures = new ArrayList<>();
            for (Callable<Object> task : tasks) {
                futures.add(pool.submit(() -> {
                    start.await(10, TimeUnit.SECONDS);
                    return task.call();
                }));
            }
            List<Object> results = new ArrayList<>();
            for (Future<Object> future : futures) {
                try {
                    results.add(future.get(30, TimeUnit.SECONDS));
                } catch (ExecutionException e) {
                    results.add(e.getCause());
                }
            }
            return results;
        } finally {
            pool.shutdownNow();
        }
    }

    private void assertState(ReservationResponse r, ReservationStatus status, PaymentStatus payment, boolean roomHeld) {
        assertThat(reservation(r).getStatus()).isEqualTo(status);
        assertThat(payment(r).getStatus()).isEqualTo(payment);
        assertThat(inventoryRepository.findByRoomIdAndStayDateBetween(r.roomId(), r.checkIn(), r.checkOut().minusDays(1)))
                .hasSize(2)
                .allSatisfy(night -> {
                    assertThat(night.isBooked()).isEqualTo(roomHeld);
                    assertThat(night.getReservationId()).isEqualTo(roomHeld ? r.id() : null);
                });
    }

    private Reservation reservation(ReservationResponse r) {
        return reservationRepository.findById(r.id()).orElseThrow();
    }

    private Payment payment(ReservationResponse r) {
        return paymentRepository.findByReservationId(r.id()).orElseThrow();
    }
}
