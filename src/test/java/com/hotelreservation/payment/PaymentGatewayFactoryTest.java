package com.hotelreservation.payment;

import com.hotelreservation.domain.enums.PaymentGateway;
import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.util.Arrays;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class PaymentGatewayFactoryTest {

    @Test
    void resolvesEachGateway() {
        PaymentGatewayFactory factory = new PaymentGatewayFactory(
                Arrays.stream(PaymentGateway.values()).map(PaymentGatewayFactoryTest::gateway).toList());

        assertThat(PaymentGateway.values()).allSatisfy(g -> assertThat(factory.resolve(g).gateway()).isEqualTo(g));
    }

    @Test
    void rejectsUnconfiguredGateway() {
        PaymentGatewayFactory factory = new PaymentGatewayFactory(List.of(gateway(PaymentGateway.STRIPE)));

        assertThatThrownBy(() -> factory.resolve(PaymentGateway.PAYPAL)).isInstanceOf(IllegalArgumentException.class);
    }

    private static PaymentGatewayStrategy gateway(PaymentGateway gateway) {
        return new SimulatedGateway(gateway, 100, Duration.ZERO, null, null);
    }
}
