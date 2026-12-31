package com.hotelreservation.payment;

import com.hotelreservation.domain.enums.PaymentGateway;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.retry.support.RetryTemplate;
import org.springframework.stereotype.Component;

/**
 * Calls the gateway off the request thread, holding neither a DB connection nor a lock.
 * If every attempt fails, or the app dies first, the reservation expires and reconciliation
 * finds out whether the gateway charged anyone, so nothing here needs to be durable.
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class PaymentInitiator {

    private final PaymentGatewayFactory gatewayFactory;
    private final RetryTemplate retry = RetryTemplate.builder()
            .maxAttempts(3).exponentialBackoff(200, 2, 2000).build();

    /** Call only after the reservation is committed: the webhook may arrive immediately. */
    public void start(PaymentGateway gateway, PaymentRequest request) {
        Thread.startVirtualThread(() -> {
            try {
                retry.execute(attempt -> {
                    gatewayFactory.resolve(gateway).requestPayment(request);
                    return null;
                });
            } catch (RuntimeException e) {
                log.warn("Could not start payment for reservation {}: {}", request.reservationId(), e.toString());
            }
        });
    }
}
