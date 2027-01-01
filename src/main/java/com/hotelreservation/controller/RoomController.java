package com.hotelreservation.controller;

import com.hotelreservation.dto.room.RoomRequest;
import com.hotelreservation.dto.room.RoomResponse;
import com.hotelreservation.dto.room.RoomStatusRequest;
import com.hotelreservation.service.RoomService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDate;
import java.util.List;

@Tag(name = "Rooms")
@RestController
@RequestMapping("/api/v1/hotels/{hotelId}/rooms")
@RequiredArgsConstructor
public class RoomController {

    private final RoomService roomService;

    @PostMapping
    @PreAuthorize("hasAnyRole('HOTEL_MANAGER','ADMIN')")
    public ResponseEntity<RoomResponse> addRoom(@PathVariable Long hotelId, @Valid @RequestBody RoomRequest req) {
        return ResponseEntity.ok(roomService.addRoom(hotelId, req));
    }

    @Operation(summary = "Change a room; reservations already made keep their price")
    @PutMapping("/{roomId}")
    @PreAuthorize("hasAnyRole('HOTEL_MANAGER','ADMIN')")
    public ResponseEntity<RoomResponse> update(@PathVariable Long hotelId, @PathVariable Long roomId, @Valid @RequestBody RoomRequest req) {
        return ResponseEntity.ok(roomService.update(hotelId, roomId, req));
    }

    @Operation(summary = "Take a room out of use or put it back on sale")
    @PutMapping("/{roomId}/status")
    @PreAuthorize("hasAnyRole('HOTEL_MANAGER','ADMIN')")
    public ResponseEntity<RoomResponse> setStatus(@PathVariable Long hotelId, @PathVariable Long roomId, @Valid @RequestBody RoomStatusRequest req) {
        return ResponseEntity.ok(roomService.setStatus(hotelId, roomId, req.status()));
    }

    @Operation(summary = "List rooms; with dates, only those free for the whole stay")
    @GetMapping
    public ResponseEntity<List<RoomResponse>> list(@PathVariable Long hotelId,
                                                   @RequestParam(required = false) LocalDate checkIn,
                                                   @RequestParam(required = false) LocalDate checkOut) {
        return ResponseEntity.ok(roomService.listByHotel(hotelId, checkIn, checkOut));
    }
}
