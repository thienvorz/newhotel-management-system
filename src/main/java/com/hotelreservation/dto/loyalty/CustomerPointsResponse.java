package com.hotelreservation.dto.loyalty;

public record CustomerPointsResponse(Long customerId, String fullName, String email, PointsResponse points) {}
