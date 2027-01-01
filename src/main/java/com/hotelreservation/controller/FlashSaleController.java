package com.hotelreservation.controller;

import com.hotelreservation.dto.PageResponse;
import com.hotelreservation.dto.flashsale.FlashSalePurchase;
import com.hotelreservation.dto.flashsale.FlashSaleResponse;
import com.hotelreservation.dto.flashsale.QueueStatus;
import com.hotelreservation.dto.reservation.ReservationResponse;
import com.hotelreservation.flashsale.FlashSaleQueue;
import com.hotelreservation.flashsale.FlashSaleService;
import com.hotelreservation.security.SecurityUtils;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@Tag(name = "Flash sales", description = "Join the queue, ask for your place until ADMITTED, then buy")
@RestController
@RequestMapping("/api/v1/flash-sales")
@RequiredArgsConstructor
public class FlashSaleController {

    private final FlashSaleService flashSaleService;
    private final FlashSaleQueue queue;
    private final SecurityUtils securityUtils;

    @Operation(summary = "Open and upcoming sales")
    @GetMapping
    public ResponseEntity<PageResponse<FlashSaleResponse>> current(@RequestParam(defaultValue = "0") @Min(0) int page,
                                                                   @RequestParam(defaultValue = "20") @Min(1) @Max(50) int size) {
        return ResponseEntity.ok(flashSaleService.current(page, size));
    }

    @GetMapping("/{id}")
    public ResponseEntity<FlashSaleResponse> get(@PathVariable Long id) {
        return ResponseEntity.ok(flashSaleService.get(id));
    }

    @Operation(summary = "Join the queue", description = "Possible shortly before the sale opens. Joining again keeps your place.")
    @PostMapping("/{id}/queue")
    @PreAuthorize("hasRole('CUSTOMER')")
    public ResponseEntity<QueueStatus> join(@PathVariable Long id) {
        return ResponseEntity.ok(flashSaleService.join(id, securityUtils.currentUserId()));
    }

    @Operation(summary = "Your place in the queue", description = "Needs only the ticket. Ask again after pollAfterSeconds.")
    @GetMapping("/{id}/queue/{ticket}")
    public ResponseEntity<QueueStatus> status(@PathVariable Long id, @PathVariable String ticket) {
        return ResponseEntity.ok(queue.status(id, ticket));
    }

    @Operation(summary = "Buy when it is your turn", description = "Returns PAYMENT_PENDING, as an ordinary booking does. One room per customer.")
    @PostMapping("/{id}/reservations")
    @PreAuthorize("hasRole('CUSTOMER')")
    public ResponseEntity<ReservationResponse> buy(@PathVariable Long id, @Valid @RequestBody FlashSalePurchase req) {
        return ResponseEntity.ok(flashSaleService.buy(id, securityUtils.currentUserId(), req));
    }
}
