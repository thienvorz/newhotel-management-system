package com.hotelreservation.dto.hotel;

import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.util.Set;

public record HotelRequest(
        @NotBlank @Size(max = 255) String name,
        @Size(max = 5000) String description,
        @NotBlank @Size(max = 128) String city,
        @Size(max = 512) String address,
        @Min(0) @Max(5) int starRating,
        @Size(max = 50) Set<@NotNull Long> amenityIds
) {}
