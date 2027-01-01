package com.hotelreservation.dto.flashsale;

import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.Future;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.Set;

/** {@code price} is per night. */
public record FlashSaleRequest(
        @NotBlank @Size(max = 128) String name,
        @NotEmpty @Size(max = 500) Set<@NotNull Long> roomIds,
        @NotNull LocalDate checkIn,
        @NotNull LocalDate checkOut,
        @NotNull @DecimalMin("0.0") @Digits(integer = 8, fraction = 2) BigDecimal price,
        @NotNull @Future Instant startsAt,
        @NotNull @Future Instant endsAt
) {}
