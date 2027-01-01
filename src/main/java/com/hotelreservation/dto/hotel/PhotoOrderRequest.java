package com.hotelreservation.dto.hotel;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;

import java.util.List;
import java.util.UUID;

/**
 * @param version  of the photos this order was made from
 * @param photoIds every photo of the hotel; the first becomes the cover
 */
public record PhotoOrderRequest(@NotNull Long version, @NotNull @Size(max = 100) List<@NotNull UUID> photoIds) {}
