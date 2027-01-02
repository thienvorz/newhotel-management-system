package com.hotelreservation.dto.review;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** @param version of the review that is answered, so that nobody answers a text they have not seen */
public record ReplyRequest(
        @NotBlank @Size(max = UserText.MAX) String text,
        Long version
) {
    public ReplyRequest {
        text = UserText.clean(text);
    }
}
