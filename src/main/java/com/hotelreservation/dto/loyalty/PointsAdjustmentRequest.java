package com.hotelreservation.dto.loyalty;

import com.hotelreservation.dto.review.UserText;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

/**
 * @param points negative to take points away; limited, as a zero too many is easily typed
 * @param reason shown to the customer
 */
public record PointsAdjustmentRequest(
        @NotNull @Min(-100_000) @Max(100_000) Long points,
        @NotBlank @Size(max = 500) String reason
) {
    public PointsAdjustmentRequest {
        reason = UserText.clean(reason);
    }
}
