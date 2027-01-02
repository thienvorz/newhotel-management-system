package com.hotelreservation.dto.review;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** @param reason shown to the author and to the hotel */
public record HideRequest(@NotBlank @Size(max = 500) String reason) {
    public HideRequest {
        reason = UserText.clean(reason);
    }
}
