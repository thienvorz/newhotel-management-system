package com.hotelreservation.payment;

import java.math.BigDecimal;

/** The gateway's own record of a payment. The last two fields are set only once it is settled. */
public record PaymentLookup(State state, String transactionRef, BigDecimal amount) {
    public enum State { NOT_FOUND, PENDING, SUCCEEDED, FAILED }

    public static PaymentLookup notFound() { return new PaymentLookup(State.NOT_FOUND, null, null); }
    public static PaymentLookup pending()  { return new PaymentLookup(State.PENDING, null, null); }
}
