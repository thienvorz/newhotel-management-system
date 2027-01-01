package com.hotelreservation.dto.hotel;

import java.util.List;

/** The photos of a hotel, cover first. The version is needed to change their order. */
public record HotelPhotosResponse(long version, List<PhotoResponse> photos) {}
