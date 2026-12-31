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
import com.hotelreservation.payment.PaymentWebhook.Outcome;
import com.hotelreservation.repository.PaymentRepository;
import com.hotelreservation.repository.ReservationRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.Instant;

/**
 * Applies a payment outcome, whether a webhook or reconciliation learned about it. Outcomes may
 * arrive late, twice, or while the reservation is being cancelled; repeating one changes nothing.
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class PaymentSettlementService {

    private final ReservationRepository reservationRepository;
    private final PaymentRepository paymentRepository;
    private final ReservationService reservationService;
    private final EventPublisher eventPublisher;

    /** Returns false if the payment was already settled. */
    @Transactional
    public boolean settle(Long reservationId, Outcome outcome, String transactionRef, BigDecimal amount) {
        Reservation reservation = lock(reservationId);
        Payment payment = paymentOf(reservationId);
        if (payment.getAmount().compareTo(amount) != 0) {
            throw new BusinessException("Amount does not match the reservation", HttpStatus.UNPROCESSABLE_ENTITY);
        }
        // A success can follow a failure (the customer tried another card): that money must go back.
        boolean paidAfterFailure = payment.getStatus() == PaymentStatus.FAILED && outcome == Outcome.SUCCEEDED;
        if (payment.getStatus() != PaymentStatus.INITIATED && !paidAfterFailure) {
            log.info("Ignoring {} for reservation {}: payment is already {}", outcome, reservationId, payment.getStatus());
            return false;
        }

        boolean awaitingPayment = reservation.getStatus() == ReservationStatus.PAYMENT_PENDING;
        if (outcome == Outcome.SUCCEEDED) {
            payment.setTransactionRef(transactionRef);
            if (awaitingPayment) {
                payment.setStatus(PaymentStatus.SUCCESS);
                reservationService.confirm(reservation);
                publish(KafkaTopicsConfig.PAYMENT_COMPLETED, payment);
            } else {
                // Expired or cancelled before the money arrived; the room may already be someone else's.
                log.info("Reservation {} was paid after it was {}, refunding", reservationId, reservation.getStatus());
                payment.setStatus(PaymentStatus.REFUND_PENDING);
            }
        } else {
            payment.setStatus(PaymentStatus.FAILED);
            if (awaitingPayment) reservationService.cancelAndRelease(reservation);
            publish(KafkaTopicsConfig.PAYMENT_FAILED, payment);
        }
        return true;
    }

    /**
     * Stops tracking a payment the gateway has never heard of, once nobody is waiting for it.
     * If it turns up after all, settle() still refunds it.
     */
    @Transactional
    public void closeIfNeverRequested(Long reservationId) {
        Reservation reservation = lock(reservationId);
        Payment payment = paymentOf(reservationId);
        if (payment.getStatus() == PaymentStatus.INITIATED && reservation.getStatus() != ReservationStatus.PAYMENT_PENDING) {
            payment.setStatus(PaymentStatus.FAILED);
        }
    }

    /** Orders this against cancel(), expire() and other settlements: whoever is second sees the first's result. */
    private Reservation lock(Long reservationId) {
        return reservationRepository.findByIdForUpdate(reservationId)
                .orElseThrow(() -> new ResourceNotFoundException("Reservation not found: " + reservationId));
    }

    private Payment paymentOf(Long reservationId) {
        return paymentRepository.findByReservationId(reservationId)
                .orElseThrow(() -> new ResourceNotFoundException("No payment for reservation " + reservationId));
    }

    private void publish(String topic, Payment p) {
        eventPublisher.publish(topic, p.getReservationId().toString(), new PaymentEvent(p.getId(),
                p.getReservationId(), p.getGateway(), p.getAmount(), p.getStatus(), Instant.now()));
    }
}
