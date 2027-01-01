package com.hotelreservation.dto.hotel;

import com.hotelreservation.dto.room.RoomResponse;

import java.time.LocalDate;
import java.util.List;

/** All rooms of a hotel, whatever their status, and the nights that are taken. Any other night is free. */
public record HotelCalendarResponse(
        LocalDate from,
        LocalDate to,
        List<RoomResponse> rooms,
        List<CalendarBlock> blocks
) {}
