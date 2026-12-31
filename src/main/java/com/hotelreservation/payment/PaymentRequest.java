package com.hotelreservation.payment;

import java.math.BigDecimal;

public record PaymentRequest(Long reservationId, BigDecimal amount) {}
