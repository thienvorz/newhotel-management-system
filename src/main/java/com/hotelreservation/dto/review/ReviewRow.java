package com.hotelreservation.dto.review;

import com.hotelreservation.domain.Review;

import java.time.LocalDate;

/** Read from the database, never sent to anyone: the full name is only for the hotel. */
public record ReviewRow(Review review, String guestName, LocalDate checkIn, LocalDate checkOut) {}
