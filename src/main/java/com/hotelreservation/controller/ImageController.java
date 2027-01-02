package com.hotelreservation.controller;

import com.hotelreservation.exception.ResourceNotFoundException;
import com.hotelreservation.image.ImageStore;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import lombok.RequiredArgsConstructor;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.time.Duration;
import java.util.UUID;

@Tag(name = "Images")
@RestController
@RequestMapping("/api/v1/images")
@RequiredArgsConstructor
public class ImageController {

    private final ImageStore store;

    @Operation(summary = "A photo in one of its widths; profile photos have 96 and 256, hotel photos say theirs")
    @GetMapping(value = "/{id}/{width}.jpg", produces = MediaType.IMAGE_JPEG_VALUE)
    public ResponseEntity<byte[]> get(@PathVariable UUID id, @PathVariable int width) {
        byte[] jpeg = store.get(id, width).orElseThrow(() -> new ResourceNotFoundException("No such photo"));
        // A new photo gets a new id, so browsers never need to ask for this one again.
        return ResponseEntity.ok()
                .cacheControl(CacheControl.maxAge(Duration.ofDays(365)).cachePublic().immutable())
                .body(jpeg);
    }
}
