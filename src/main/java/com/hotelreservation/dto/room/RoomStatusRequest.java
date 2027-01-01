package com.hotelreservation.dto.room;

import com.hotelreservation.domain.enums.RoomStatus;
import jakarta.validation.constraints.NotNull;

public record RoomStatusRequest(@NotNull RoomStatus status) {}
