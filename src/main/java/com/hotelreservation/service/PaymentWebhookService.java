package com.hotelreservation.service;

import com.hotelreservation.config.KafkaTopicsConfig;
import com.hotelreservation.domain.Payment;
import com.hotelreservation.domain.Reservation;
import com.hotelreservation.domain.enums.PaymentStatus;
import com.hotelreservation.domain.enums.ReservationStatus;
import com.hotelreservation.event.EventPublisher;
import com.hotelreservation.event.PaymentEvent;
import com.hotelreservation.exception.BusinessException;
import com.hotelreservation.exception.ResourceNotFoundException;
import com.hotelreservation.payment.PaymentWebhook;
import com.hotelreservation.payment.PaymentWebhook.Outcome;
import com.hotelreservation.repository.PaymentRepository;
import com.hotelreservation.repository.ReservationRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;

/** Applies payment outcomes, which may arrive late, twice, or while the reservation is being cancelled. */
@Slf4j
@Service
@RequiredArgsConstructor
public class PaymentWebhookService {

    private final JdbcTemplate jdbc;
    private final ReservationRepository reservationRepository;
    private final PaymentRepository paymentRepository;
    private final ReservationService reservationService;
    private final EventPublisher eventPublisher;

    @Transactional
    public void handle(PaymentWebhook webhook) {
        // Same transaction as the changes below: if they roll back, the redelivery is processed again.
        // A concurrent duplicate waits here until the first one commits, then inserts nothing.
        int inserted = jdbc.update(
                "INSERT INTO payment_webhook_events (event_id) VALUES (?) ON CONFLICT DO NOTHING", webhook.eventId());
        if (inserted == 0) {
            log.info("Ignoring repeated webhook {}", webhook.eventId());
            return;
        }

        // The row lock orders this against cancel() and expire(): whoever is second sees the first's result.
        Reservation reservation = reservationRepository.findByIdForUpdate(webhook.reservationId())
                .orElseThrow(() -> new ResourceNotFoundException("Reservation not found: " + webhook.reservationId()));
        Payment payment = paymentRepository.findByReservationId(reservation.getId())
                .orElseThrow(() -> new ResourceNotFoundException("No payment for reservation " + reservation.getId()));
        if (payment.getAmount().compareTo(webhook.amount()) != 0) {
            throw new BusinessException("Amount does not match the reservation", HttpStatus.UNPROCESSABLE_ENTITY);
        }
        // A success can follow a failure (the customer tried another card): that money must go back.
        boolean paidAfterFailure = payment.getStatus() == PaymentStatus.FAILED && webhook.outcome() == Outcome.SUCCEEDED;
        if (payment.getStatus() != PaymentStatus.INITIATED && !paidAfterFailure) {
            log.warn("Webhook {} ignored: payment {} is already {}", webhook.eventId(), payment.getId(), payment.getStatus());
            return;
        }

        boolean awaitingPayment = reservation.getStatus() == ReservationStatus.PAYMENT_PENDING;
        if (webhook.outcome() == Outcome.SUCCEEDED) {
            payment.setTransactionRef(webhook.transactionRef());
            if (awaitingPayment) {
                payment.setStatus(PaymentStatus.SUCCESS);
                reservationService.confirm(reservation);
                publish(KafkaTopicsConfig.PAYMENT_COMPLETED, payment);
            } else {
                // Expired or cancelled before the money arrived; the room may already be someone else's.
                log.info("Reservation {} was paid after it was {}, refunding", reservation.getId(), reservation.getStatus());
                payment.setStatus(PaymentStatus.REFUND_PENDING);
            }
        } else {
            payment.setStatus(PaymentStatus.FAILED);
            if (awaitingPayment) reservationService.cancelAndRelease(reservation);
            publish(KafkaTopicsConfig.PAYMENT_FAILED, payment);
        }
    }

    private void publish(String topic, Payment p) {
        eventPublisher.publish(topic, p.getReservationId().toString(), new PaymentEvent(p.getId(),
                p.getReservationId(), p.getGateway(), p.getAmount(), p.getStatus(), Instant.now()));
    }
}
