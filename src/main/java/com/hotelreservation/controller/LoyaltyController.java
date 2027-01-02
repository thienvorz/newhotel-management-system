package com.hotelreservation.controller;

import com.hotelreservation.dto.CursorPage;
import com.hotelreservation.dto.loyalty.CustomerPointsResponse;
import com.hotelreservation.dto.loyalty.PointsAdjustmentRequest;
import com.hotelreservation.dto.loyalty.PointsEntryForAdmin;
import com.hotelreservation.dto.loyalty.PointsEntryResponse;
import com.hotelreservation.dto.loyalty.PointsResponse;
import com.hotelreservation.loyalty.LoyaltyService;
import com.hotelreservation.security.SecurityUtils;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@Tag(name = "Loyalty points", description = "1 point is worth 1 cent")
@RestController
@RequestMapping("/api/v1")
@RequiredArgsConstructor
public class LoyaltyController {

    private final LoyaltyService loyaltyService;
    private final SecurityUtils securityUtils;

    @Operation(summary = "Your points, your tier and what the next one takes")
    @GetMapping("/me/points")
    @PreAuthorize("hasRole('CUSTOMER')")
    public PointsResponse mine() {
        return loyaltyService.summary(securityUtils.currentUserId());
    }

    @Operation(summary = "How your points came and went, newest first", description = "For more, send \"next\" as \"before\".")
    @GetMapping("/me/points/history")
    @PreAuthorize("hasRole('CUSTOMER')")
    public CursorPage<PointsEntryResponse> myHistory(@RequestParam(required = false) Long before,
                                                     @RequestParam(defaultValue = "20") @Min(1) @Max(50) int size) {
        return loyaltyService.history(securityUtils.currentUserId(), before, size);
    }

    @Operation(summary = "Find a customer's points by email address")
    @GetMapping("/admin/points")
    @PreAuthorize("hasRole('ADMIN')")
    public CustomerPointsResponse find(@RequestParam String email) {
        return loyaltyService.findCustomer(email);
    }

    @Operation(summary = "A customer's points history, with who made each adjustment")
    @GetMapping("/admin/points/{customerId}/history")
    @PreAuthorize("hasRole('ADMIN')")
    public CursorPage<PointsEntryForAdmin> history(@PathVariable Long customerId, @RequestParam(required = false) Long before,
                                                   @RequestParam(defaultValue = "20") @Min(1) @Max(50) int size) {
        return loyaltyService.historyForAdmin(customerId, before, size);
    }

    @Operation(summary = "Give a customer points, or take some away",
            description = "Send the same Idempotency-Key when retrying. 409 if the customer has fewer points than are to be taken away.")
    @PostMapping("/admin/points/{customerId}/adjustments")
    @PreAuthorize("hasRole('ADMIN')")
    public PointsResponse adjust(@PathVariable Long customerId, @Valid @RequestBody PointsAdjustmentRequest req,
                                 @RequestHeader("Idempotency-Key") @NotBlank @Size(max = 64) String idempotencyKey) {
        return loyaltyService.adjust(customerId, securityUtils.currentUserId(), idempotencyKey, req);
    }
}
