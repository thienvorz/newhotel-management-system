package com.hotelreservation.dto.me;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/** Leaving the phone number out removes it. */
public record UpdateProfileRequest(
        @NotBlank @Size(max = 255) String fullName,
        @Pattern(regexp = PHONE, message = "must be a phone number") String phone
) {
    public static final String PHONE = "\\+?[0-9][0-9 ().-]{5,30}";

    public UpdateProfileRequest {
        fullName = fullName == null ? null : fullName.strip();
        phone = phone == null || phone.isBlank() ? null : phone.strip();
    }
}
