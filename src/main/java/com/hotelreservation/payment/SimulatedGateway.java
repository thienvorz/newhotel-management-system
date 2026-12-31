package com.hotelreservation.payment;

import com.hotelreservation.domain.enums.PaymentGateway;
import com.hotelreservation.payment.PaymentWebhook.Outcome;

import java.time.Duration;
import java.util.UUID;
import java.util.concurrent.ThreadLocalRandom;

/** Stand-in for a real provider: settles after a delay, approving the given share of payments. */
public record SimulatedGateway(PaymentGateway gateway, int successPercent, Duration delay,
                               SimulatedWebhookSender sender) implements PaymentGatewayStrategy {

    @Override
    public void requestPayment(PaymentRequest request) {
        boolean approved = ThreadLocalRandom.current().nextInt(100) < successPercent;
        sender.sendAfter(delay, new PaymentWebhook(UUID.randomUUID().toString(), request.reservationId(),
                approved ? Outcome.SUCCEEDED : Outcome.FAILED,
                approved ? gateway.name().toLowerCase() + "_" + UUID.randomUUID() : null, request.amount()));
    }

    @Override
    public PaymentResult refund(String transactionRef) {
        return PaymentResult.ok("refund_" + transactionRef);
    }
}
