package com.hotelreservation.dto.review;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/** @param version of the review these changes were made to; required to change one, ignored for a new one */
public record ReviewRequest(
        @NotNull @Min(1) @Max(5) Integer rating,
        @NotBlank @Size(max = UserText.MAX) String comment,
        Long version
) {
    public ReviewRequest {
        comment = UserText.clean(comment);
    }
}
