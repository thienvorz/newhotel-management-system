package com.hotelreservation.domain.enums;

/** Whether the room can be sold at all. Who is in it on a given day is in the reservations. */
public enum RoomStatus {
    AVAILABLE,
    MAINTENANCE,
    OUT_OF_SERVICE
}
