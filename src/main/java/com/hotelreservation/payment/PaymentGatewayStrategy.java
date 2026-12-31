package com.hotelreservation.payment;

import com.hotelreservation.domain.enums.PaymentGateway;

/**
 * Strategy pattern: one implementation per payment provider. The engine picks a
 * strategy at runtime by gateway, so adding a provider never touches call sites.
 */
public interface PaymentGatewayStrategy {
    PaymentGateway gateway();

    /**
     * Asks the provider to collect a payment. The outcome arrives later as a {@link PaymentWebhook}.
     * Must be safe to repeat for the same reservation, because failed calls are retried.
     */
    void requestPayment(PaymentRequest request);

    /** Must be safe to repeat for the same transaction. */
    PaymentResult refund(String transactionRef);
}
