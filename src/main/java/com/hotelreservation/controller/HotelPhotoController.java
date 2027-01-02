package com.hotelreservation.controller;

import com.hotelreservation.dto.hotel.HotelPhotosResponse;
import com.hotelreservation.dto.hotel.PhotoOrderRequest;
import com.hotelreservation.image.ImageService;
import com.hotelreservation.service.HotelPhotoService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.MediaType;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.util.UUID;

@Tag(name = "Hotel photos", description = "For the hotel's manager and admins. Everyone sees them as part of the hotel.")
@RestController
@RequestMapping("/api/v1/hotels/{hotelId}/photos")
@PreAuthorize("hasAnyRole('HOTEL_MANAGER','ADMIN')")
@RequiredArgsConstructor
public class HotelPhotoController {

    private final HotelPhotoService photoService;
    private final ImageService imageService;

    @Operation(summary = "Add a photo at the end: JPEG, PNG or WebP, at most 10 MB",
            description = "One per request, so that a bad photo doesn't affect others. 409 if the hotel has 20 already.")
    @PostMapping(consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public HotelPhotosResponse add(@PathVariable Long hotelId, @RequestPart("file") MultipartFile file) throws IOException {
        photoService.requireCanAdd(hotelId);
        return photoService.add(hotelId, imageService.storeHotelPhoto(file));
    }

    @Operation(summary = "Remove a photo")
    @DeleteMapping("/{photoId}")
    public HotelPhotosResponse remove(@PathVariable Long hotelId, @PathVariable UUID photoId) {
        return photoService.remove(hotelId, photoId);
    }

    @Operation(summary = "Change the order; the first photo is the cover",
            description = "409 if the photos have changed since the given version.")
    @PutMapping("/order")
    public HotelPhotosResponse reorder(@PathVariable Long hotelId, @Valid @RequestBody PhotoOrderRequest req) {
        return photoService.reorder(hotelId, req);
    }
}
