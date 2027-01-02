package com.hotelreservation.dto.loyalty;

import com.hotelreservation.domain.enums.LoyaltyTier;
import com.hotelreservation.loyalty.Points;

import java.math.BigDecimal;
import java.util.Arrays;
import java.util.List;

/**
 * @param paidLately for stays that ended in the last 12 months; decides the tier
 * @param nextTier   null for those who have reached the highest
 * @param toNextTier how much more to pay until then, null as well
 * @param maxPercent the most of a stay's price that can be covered with points
 */
public record PointsResponse(
        long balance,
        LoyaltyTier tier,
        BigDecimal paidLately,
        LoyaltyTier nextTier,
        BigDecimal toNextTier,
        int maxPercent,
        List<TierRule> tiers
) {
    public record TierRule(LoyaltyTier tier, BigDecimal paidFrom, int pointsPerDollar) {}

    private static final List<TierRule> TIERS = Arrays.stream(LoyaltyTier.values())
            .map(t -> new TierRule(t, t.getPaidFrom(), t.getPointsPerDollar())).toList();

    public static PointsResponse of(long balance, BigDecimal paidLately) {
        LoyaltyTier tier = LoyaltyTier.of(paidLately);
        LoyaltyTier next = tier.next();
        return new PointsResponse(balance, tier, paidLately, next, next == null ? null : next.getPaidFrom().subtract(paidLately),
                Points.MAX_PERCENT, TIERS);
    }
}
