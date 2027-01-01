package com.hotelreservation.dto.hotel;

import com.hotelreservation.dto.me.UpdateProfileRequest;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import java.util.Set;

/**
 * Replaces everything: what is left out gets removed.
 *
 * @param version of the hotel these changes were made to; required to change one, ignored for a new one
 */
public record HotelRequest(
        @NotBlank @Size(max = 255) String name,
        @Size(max = 5000) String description,
        @NotBlank @Size(max = 128) String city,
        @Size(max = 512) String address,
        @Min(0) @Max(5) int starRating,
        @Pattern(regexp = UpdateProfileRequest.PHONE, message = "must be a phone number") String phone,
        @Pattern(regexp = TIME, message = "must be a time such as 14:00") String checkInTime,
        @Pattern(regexp = TIME, message = "must be a time such as 14:00") String checkOutTime,
        @Size(max = 5000) String houseRules,
        @Size(max = 50) Set<@NotNull Long> amenityIds,
        Long version
) {
    private static final String TIME = "([01][0-9]|2[0-3]):[0-5][0-9]";

    public HotelRequest {
        phone = blankToNull(phone);
        checkInTime = blankToNull(checkInTime);
        checkOutTime = blankToNull(checkOutTime);
        houseRules = blankToNull(houseRules);
    }

    private static String blankToNull(String text) {
        return text == null || text.isBlank() ? null : text.strip();
    }
}
