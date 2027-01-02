package com.hotelreservation.dto.hotel;

import com.hotelreservation.image.ImageService;

import java.util.List;
import java.util.UUID;

/**
 * @param width  of the largest file
 * @param height of the largest file
 * @param widths every width this photo has at /api/v1/images/{id}/{width}.jpg, smallest first
 */
public record PhotoResponse(UUID id, int width, int height, List<Integer> widths) {

    public static PhotoResponse of(UUID id, int width, int height) {
        return new PhotoResponse(id, width, height, ImageService.hotelPhotoWidths(width));
    }
}
