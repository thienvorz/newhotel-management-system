package com.hotelreservation.payment;

import com.hotelreservation.domain.enums.PaymentGateway;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;

import java.time.Duration;

@Configuration
@Profile("!loadtest")
public class SimulatedGatewayConfig {

    @Value("${app.payment.simulated-delay}")
    private Duration delay;

    @Bean PaymentGatewayStrategy stripe(SimulatedLedger ledger, SimulatedWebhookSender sender)   { return new SimulatedGateway(PaymentGateway.STRIPE, 92, delay, ledger, sender); }
    @Bean PaymentGatewayStrategy razorpay(SimulatedLedger ledger, SimulatedWebhookSender sender) { return new SimulatedGateway(PaymentGateway.RAZORPAY, 90, delay, ledger, sender); }
    @Bean PaymentGatewayStrategy paypal(SimulatedLedger ledger, SimulatedWebhookSender sender)   { return new SimulatedGateway(PaymentGateway.PAYPAL, 88, delay, ledger, sender); }
}
