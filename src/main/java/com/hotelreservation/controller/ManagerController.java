package com.hotelreservation.controller;

import com.hotelreservation.domain.enums.ReservationStatus;
import com.hotelreservation.dto.PageResponse;
import com.hotelreservation.dto.flashsale.FlashSaleRequest;
import com.hotelreservation.dto.flashsale.FlashSaleResponse;
import com.hotelreservation.dto.hotel.HotelCalendarResponse;
import com.hotelreservation.dto.hotel.HotelResponse;
import com.hotelreservation.dto.reservation.HotelReservationResponse;
import com.hotelreservation.dto.reservation.ReservationResponse;
import com.hotelreservation.flashsale.FlashSaleService;
import com.hotelreservation.service.FrontDeskService;
import com.hotelreservation.service.HotelService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDate;

@Tag(name = "Hotel management", description = "Managers see only their own hotels, admins all of them")
@RestController
@RequestMapping("/api/v1/manager/hotels")
@PreAuthorize("hasAnyRole('HOTEL_MANAGER','ADMIN')")
@RequiredArgsConstructor
public class ManagerController {

    private final HotelService hotelService;
    private final FrontDeskService frontDeskService;
    private final FlashSaleService flashSaleService;

    @Operation(summary = "Hotels you manage, either the open or the closed ones")
    @GetMapping
    public ResponseEntity<PageResponse<HotelResponse>> hotels(@RequestParam(defaultValue = "false") boolean closed,
                                                              @RequestParam(defaultValue = "0") @Min(0) int page,
                                                              @RequestParam(defaultValue = "20") @Min(1) @Max(50) int size) {
        return ResponseEntity.ok(hotelService.managed(closed, page, size));
    }

    @Operation(summary = "A hotel you manage, open or closed, as it is right now")
    @GetMapping("/{hotelId}")
    public ResponseEntity<HotelResponse> hotel(@PathVariable Long hotelId) {
        return ResponseEntity.ok(hotelService.getManaged(hotelId));
    }

    @Operation(summary = "Open a closed hotel again", description = "Flash sales that are not over go on selling.")
    @PostMapping("/{hotelId}/reopen")
    public ResponseEntity<HotelResponse> reopen(@PathVariable Long hotelId) {
        return ResponseEntity.ok(hotelService.reopen(hotelId));
    }

    @Operation(summary = "Reservations of a hotel, by arrival date",
            description = "Stays that touch any day of the period. Without dates: today only.")
    @GetMapping("/{hotelId}/reservations")
    public ResponseEntity<PageResponse<HotelReservationResponse>> reservations(
            @PathVariable Long hotelId,
            @RequestParam(required = false) LocalDate from,
            @RequestParam(required = false) LocalDate to,
            @RequestParam(required = false) ReservationStatus status,
            @RequestParam(defaultValue = "0") @Min(0) int page,
            @RequestParam(defaultValue = "20") @Min(1) @Max(100) int size) {
        LocalDate start = from != null ? from : to != null ? to : LocalDate.now();
        return ResponseEntity.ok(frontDeskService.list(hotelId, start, to != null ? to : start, status, page, size));
    }

    @Operation(summary = "Which rooms are taken on which nights",
            description = "Lists every room and its taken nights, both ends included; other nights are free. "
                    + "A block without a reservationId is held for a flash sale and not sold.")
    @GetMapping("/{hotelId}/calendar")
    public ResponseEntity<HotelCalendarResponse> calendar(@PathVariable Long hotelId,
                                                          @RequestParam LocalDate from, @RequestParam LocalDate to) {
        return ResponseEntity.ok(frontDeskService.calendar(hotelId, from, to));
    }

    @Operation(summary = "Check a guest in, on any day of their stay")
    @PostMapping("/{hotelId}/reservations/{id}/check-in")
    public ResponseEntity<ReservationResponse> checkIn(@PathVariable Long hotelId, @PathVariable Long id) {
        return ResponseEntity.ok(frontDeskService.checkIn(hotelId, id));
    }

    @Operation(summary = "Check a guest out; nights left are put back on sale, without a refund")
    @PostMapping("/{hotelId}/reservations/{id}/check-out")
    public ResponseEntity<ReservationResponse> checkOut(@PathVariable Long hotelId, @PathVariable Long id) {
        return ResponseEntity.ok(frontDeskService.checkOut(hotelId, id));
    }

    @Operation(summary = "Put rooms on flash sale", description = "They can't be booked any other way until the sale ends.")
    @PostMapping("/{hotelId}/flash-sales")
    public ResponseEntity<FlashSaleResponse> createFlashSale(@PathVariable Long hotelId, @Valid @RequestBody FlashSaleRequest req) {
        return ResponseEntity.ok(flashSaleService.create(hotelId, req));
    }

    @Operation(summary = "Flash sales of a hotel, newest first")
    @GetMapping("/{hotelId}/flash-sales")
    public ResponseEntity<PageResponse<FlashSaleResponse>> flashSales(@PathVariable Long hotelId,
                                                                      @RequestParam(defaultValue = "0") @Min(0) int page,
                                                                      @RequestParam(defaultValue = "20") @Min(1) @Max(50) int size) {
        return ResponseEntity.ok(flashSaleService.listForHotel(hotelId, page, size));
    }

    @Operation(summary = "End a flash sale now; rooms already bought stay bought")
    @DeleteMapping("/{hotelId}/flash-sales/{id}")
    public ResponseEntity<Void> endFlashSale(@PathVariable Long hotelId, @PathVariable Long id) {
        flashSaleService.end(hotelId, id);
        return ResponseEntity.noContent().build();
    }
}
