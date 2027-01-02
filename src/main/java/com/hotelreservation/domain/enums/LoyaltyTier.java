package com.hotelreservation.domain.enums;

import lombok.Getter;
import lombok.RequiredArgsConstructor;

import java.math.BigDecimal;

/** Decided by the money paid for stays that ended in the last 12 months. In ascending order. */
@Getter
@RequiredArgsConstructor
public enum LoyaltyTier {
    MEMBER(BigDecimal.ZERO, 5),
    SILVER(BigDecimal.valueOf(1000), 6),
    GOLD(BigDecimal.valueOf(3000), 8);

    private final BigDecimal paidFrom;
    private final int pointsPerDollar;

    public static LoyaltyTier of(BigDecimal paid) {
        LoyaltyTier reached = MEMBER;
        for (LoyaltyTier tier : values()) {
            if (paid.compareTo(tier.paidFrom) >= 0) reached = tier;
        }
        return reached;
    }

    /** Null for the highest. */
    public LoyaltyTier next() {
        return ordinal() + 1 < values().length ? values()[ordinal() + 1] : null;
    }
}
