package com.hotelreservation.payment;

import com.hotelreservation.domain.enums.PaymentGateway;
import com.hotelreservation.payment.PaymentLookup.State;
import com.hotelreservation.payment.PaymentWebhook.Outcome;

import java.time.Duration;
import java.time.Instant;
import java.util.UUID;
import java.util.concurrent.ThreadLocalRandom;

/** Stand-in for a real provider: settles after a delay, approving the given share of payments. */
public record SimulatedGateway(PaymentGateway gateway, int successPercent, Duration delay,
                               SimulatedLedger ledger, SimulatedWebhookSender sender) implements PaymentGatewayStrategy {

    @Override
    public void requestPayment(PaymentRequest request) {
        boolean approved = ThreadLocalRandom.current().nextInt(100) < successPercent;
        PaymentWebhook result = new PaymentWebhook(UUID.randomUUID().toString(), request.reservationId(),
                approved ? Outcome.SUCCEEDED : Outcome.FAILED,
                approved ? gateway.name().toLowerCase() + "_" + UUID.randomUUID() : null, request.amount());
        sender.sendAfter(delay, ledger.recordOnce(new SimulatedLedger.Entry(result, Instant.now().plus(delay))).result());
    }

    @Override
    public PaymentLookup lookUp(Long reservationId) {
        return ledger.find(reservationId).map(entry -> {
            if (entry.settlesAt().isAfter(Instant.now())) return PaymentLookup.pending();
            PaymentWebhook r = entry.result();
            return new PaymentLookup(r.outcome() == Outcome.SUCCEEDED ? State.SUCCEEDED : State.FAILED,
                    r.transactionRef(), r.amount());
        }).orElseGet(PaymentLookup::notFound);
    }

    @Override
    public PaymentResult refund(String transactionRef) {
        return PaymentResult.ok("refund_" + transactionRef);
    }
}
