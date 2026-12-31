package com.hotelreservation.payment;

import com.hotelreservation.domain.enums.PaymentGateway;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;

import java.time.Duration;

/**
 * Deterministic gateways for load-test/ (profile "loadtest" only). STRIPE settles at once;
 * RAZORPAY settles after a fixed delay; PAYPAL always throws, simulating a gateway timeout
 * that leaves the reservation PAYMENT_PENDING for the scheduler to expire.
 */
@Configuration
@Profile("loadtest")
public class LoadTestGatewayConfig {

    @Bean PaymentGatewayStrategy loadTestStripe(SimulatedLedger ledger, SimulatedWebhookSender sender) {
        return new SimulatedGateway(PaymentGateway.STRIPE, 100, Duration.ZERO, ledger, sender);
    }

    @Bean PaymentGatewayStrategy loadTestRazorpay(SimulatedLedger ledger, SimulatedWebhookSender sender,
                                                  @Value("${app.loadtest.slow-gateway-ms:1000}") long delayMs) {
        return new SimulatedGateway(PaymentGateway.RAZORPAY, 100, Duration.ofMillis(delayMs), ledger, sender);
    }

    @Bean PaymentGatewayStrategy loadTestPaypal() {
        return new PaymentGatewayStrategy() {
            @Override public PaymentGateway gateway() { return PaymentGateway.PAYPAL; }
            @Override public void requestPayment(PaymentRequest request) { throw new IllegalStateException("Simulated gateway timeout"); }
            @Override public PaymentLookup lookUp(Long reservationId) { throw new IllegalStateException("Simulated gateway timeout"); }
            @Override public PaymentResult refund(String transactionRef) { return PaymentResult.fail("Simulated gateway timeout"); }
        };
    }
}
