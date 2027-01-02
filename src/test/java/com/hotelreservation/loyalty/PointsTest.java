package com.hotelreservation.loyalty;

import com.hotelreservation.domain.enums.LoyaltyTier;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.math.BigDecimal;

import static org.assertj.core.api.Assertions.assertThat;

class PointsTest {

    @ParameterizedTest
    @CsvSource({"300,5,1500", "100.50,5,502", "100.50,8,804", "0.19,5,0", "0.20,5,1", "9999999999.99,8,79999999999"})
    void earningRoundsDownToWholePoints(BigDecimal paid, int pointsPerDollar, long points) {
        assertThat(Points.earnedWith(paid, pointsPerDollar)).isEqualTo(points);
    }

    @ParameterizedTest
    @CsvSource({"300,15000", "300.01,15000", "300.03,15001", "0.01,0", "0,0"})
    void halfOfAPriceCanBePaidWithPointsAndSomethingIsAlwaysLeftToPay(BigDecimal price, long most) {
        assertThat(Points.maxFor(price)).isEqualTo(most);
        BigDecimal due = price.subtract(Points.toMoney(most));
        assertThat(due).isGreaterThanOrEqualTo(Points.toMoney(most));
        if (price.signum() > 0) assertThat(due).isPositive();
    }

    @ParameterizedTest
    @CsvSource({"0,MEMBER,SILVER", "999.99,MEMBER,SILVER", "1000,SILVER,GOLD", "2999.99,SILVER,GOLD", "3000,GOLD,", "50000,GOLD,"})
    void tiersBeginExactlyAtTheirLimit(BigDecimal paid, LoyaltyTier tier, LoyaltyTier next) {
        assertThat(LoyaltyTier.of(paid)).isEqualTo(tier);
        assertThat(tier.next()).isEqualTo(next);
    }
}
