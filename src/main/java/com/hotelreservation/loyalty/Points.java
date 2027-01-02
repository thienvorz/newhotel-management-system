package com.hotelreservation.loyalty;

import java.math.BigDecimal;
import java.math.RoundingMode;

/**
 * The only place where money becomes points or the other way round. A point is worth exactly one cent,
 * so using points never needs rounding; earning them and the limit round down to whole points.
 */
public final class Points {

    /** The most of a stay's price that can be covered with points, so there is always something left to pay. */
    public static final int MAX_PERCENT = 50;

    private Points() {}

    public static BigDecimal toMoney(long points) {
        return BigDecimal.valueOf(points, 2);
    }

    public static long maxFor(BigDecimal price) {
        return wholePoints(price.multiply(BigDecimal.valueOf(MAX_PERCENT))); // percent of dollars = cents
    }

    public static long earnedWith(BigDecimal paid, int pointsPerDollar) {
        return wholePoints(paid.multiply(BigDecimal.valueOf(pointsPerDollar)));
    }

    private static long wholePoints(BigDecimal points) {
        return points.setScale(0, RoundingMode.DOWN).longValueExact();
    }
}
