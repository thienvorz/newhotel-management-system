package com.hotelreservation.payment;

import com.hotelreservation.domain.enums.PaymentGateway;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;

import java.math.BigDecimal;

/**
 * Deterministic gateways for load-test/ (profile "loadtest" only). STRIPE and RAZORPAY
 * always succeed with no added latency; PAYPAL always throws, simulating a gateway
 * timeout that leaves the reservation PAYMENT_PENDING for the scheduler to expire.
 */
@Configuration
@Profile("loadtest")
public class LoadTestGatewayConfig {

    @Bean PaymentGatewayStrategy loadTestStripe()   { return new FixedGateway(PaymentGateway.STRIPE, false); }
    @Bean PaymentGatewayStrategy loadTestRazorpay() { return new FixedGateway(PaymentGateway.RAZORPAY, false); }
    @Bean PaymentGatewayStrategy loadTestPaypal()   { return new FixedGateway(PaymentGateway.PAYPAL, true); }

    private record FixedGateway(PaymentGateway gateway, boolean timesOut) implements PaymentGatewayStrategy {
        @Override public PaymentResult charge(BigDecimal amount, String reference) {
            if (timesOut) throw new IllegalStateException("Simulated gateway timeout");
            return PaymentResult.ok("mock_" + reference);
        }

        @Override public PaymentResult refund(String transactionRef) {
            return PaymentResult.ok("mock_refund_" + transactionRef);
        }
    }
}
