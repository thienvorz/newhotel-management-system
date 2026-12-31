package com.hotelreservation.service;

import com.hotelreservation.domain.Payment;
import com.hotelreservation.domain.Reservation;
import com.hotelreservation.domain.enums.PaymentGateway;
import com.hotelreservation.domain.enums.PaymentStatus;
import com.hotelreservation.payment.PaymentGatewayFactory;
import com.hotelreservation.payment.PaymentResult;
import com.hotelreservation.repository.PaymentRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.Instant;

@Slf4j
@Service
@RequiredArgsConstructor
public class PaymentService {

    private final PaymentGatewayFactory gatewayFactory;
    private final PaymentRepository paymentRepository;

    @Value("${app.payment.reconcile-after}")
    private Duration reconcileAfter;

    @Transactional(propagation = Propagation.MANDATORY)
    public void createPending(Reservation reservation, PaymentGateway gateway) {
        paymentRepository.save(Payment.builder()
                .reservationId(reservation.getId())
                .gateway(gateway)
                .amount(reservation.getTotalAmount())
                .status(PaymentStatus.INITIATED)
                .nextCheckAt(Instant.now().plus(reconcileAfter))
                .build());
    }

    /** Records that money must go back, in the caller's transaction; processPendingRefunds() sends it. */
    @Transactional(propagation = Propagation.MANDATORY)
    public void requestRefund(Long reservationId) {
        Payment payment = paymentRepository.findByReservationId(reservationId)
                .orElseThrow(() -> new IllegalStateException("No payment for reservation " + reservationId));
        payment.setStatus(PaymentStatus.REFUND_PENDING);
    }

    /**
     * Not transactional: the gateway call must not hold a DB connection. A refund that was sent
     * but not recorded is sent again, which gateways treat as the same refund.
     */
    public void processPendingRefunds() {
        for (Payment payment : paymentRepository.findByStatus(PaymentStatus.REFUND_PENDING)) {
            try {
                PaymentResult result = gatewayFactory.resolve(payment.getGateway()).refund(payment.getTransactionRef());
                if (result.success()) {
                    paymentRepository.markRefunded(payment.getId(), Instant.now());
                } else {
                    log.warn("Refund for reservation {} rejected, will retry: {}", payment.getReservationId(), result.message());
                }
            } catch (RuntimeException e) {
                log.warn("Refund for reservation {} failed, will retry", payment.getReservationId(), e);
            }
        }
    }
}
