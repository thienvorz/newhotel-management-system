package com.hotelreservation.dto.reservation;

import com.hotelreservation.domain.enums.PaymentGateway;
import jakarta.validation.constraints.Future;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;

import java.math.BigDecimal;
import java.time.LocalDate;

/** With {@code expectedTotal}, the price the customer was shown, a booking fails if it has changed since. */
public record ReservationRequest(
        @NotNull Long roomId,
        @NotNull @Future LocalDate checkIn,
        @NotNull @Future LocalDate checkOut,
        @Min(1) int guests,
        @NotNull PaymentGateway gateway,
        BigDecimal expectedTotal
) {}
