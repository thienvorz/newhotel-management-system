package com.hotelreservation.domain.enums;

public enum PointsEntryType {
    /** For the money paid, when the guest checks out. */
    EARNED,
    /** For a discount, when a room is booked. */
    SPENT,
    /** That booking came to nothing. */
    RETURNED,
    /** By an admin, in either direction. */
    ADJUSTED
}
