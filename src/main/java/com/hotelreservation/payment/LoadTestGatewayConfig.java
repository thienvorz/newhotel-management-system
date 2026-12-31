package com.hotelreservation.payment;

import com.hotelreservation.domain.enums.PaymentGateway;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;

import java.math.BigDecimal;
import java.time.Duration;

/**
 * Deterministic gateways for load-test/ (profile "loadtest" only). STRIPE always
 * succeeds with no added latency; RAZORPAY always succeeds after a fixed delay, like a
 * real remote call; PAYPAL always throws, simulating a gateway timeout that leaves the
 * reservation PAYMENT_PENDING for the scheduler to expire.
 */
@Configuration
@Profile("loadtest")
public class LoadTestGatewayConfig {

    @Bean PaymentGatewayStrategy loadTestStripe()   { return new FixedGateway(PaymentGateway.STRIPE, Duration.ZERO, false); }
    @Bean PaymentGatewayStrategy loadTestRazorpay(@Value("${app.loadtest.slow-gateway-ms:1000}") long delayMs) {
        return new FixedGateway(PaymentGateway.RAZORPAY, Duration.ofMillis(delayMs), false);
    }
    @Bean PaymentGatewayStrategy loadTestPaypal()   { return new FixedGateway(PaymentGateway.PAYPAL, Duration.ZERO, true); }

    private record FixedGateway(PaymentGateway gateway, Duration delay, boolean timesOut) implements PaymentGatewayStrategy {
        @Override public PaymentResult charge(BigDecimal amount, String reference) {
            if (timesOut) throw new IllegalStateException("Simulated gateway timeout");
            try {
                Thread.sleep(delay);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw new IllegalStateException("Interrupted while charging", e);
            }
            return PaymentResult.ok("mock_" + reference);
        }

        @Override public PaymentResult refund(String transactionRef) {
            return PaymentResult.ok("mock_refund_" + transactionRef);
        }
    }
}
