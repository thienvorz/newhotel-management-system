package com.hotelreservation.dto.room;

import com.hotelreservation.domain.enums.RoomType;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.math.BigDecimal;

/**
 * The price limit keeps the total of the longest stay within what the database can store.
 *
 * @param version of the room these changes were made to; required to change one, ignored for a new one
 */
public record RoomRequest(
        @NotBlank @Size(max = 32) String roomNumber,
        @NotNull RoomType roomType,
        @Min(1) int capacity,
        @NotNull @DecimalMin("0.0") @Digits(integer = 8, fraction = 2) BigDecimal price,
        @Size(max = 2000) String features,
        Long version
) {}
