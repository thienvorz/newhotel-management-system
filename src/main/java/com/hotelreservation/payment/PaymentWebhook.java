package com.hotelreservation.payment;

import java.math.BigDecimal;

/** What a gateway sends us once a payment is settled. Repeated deliveries carry the same eventId. */
public record PaymentWebhook(
        String eventId,
        Long reservationId,
        Outcome outcome,
        String transactionRef,
        BigDecimal amount
) {
    public enum Outcome { SUCCEEDED, FAILED }
}
