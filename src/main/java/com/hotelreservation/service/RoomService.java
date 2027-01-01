package com.hotelreservation.service;

import com.hotelreservation.domain.Hotel;
import com.hotelreservation.domain.Room;
import com.hotelreservation.dto.room.RoomRequest;
import com.hotelreservation.dto.room.RoomResponse;
import com.hotelreservation.exception.ResourceNotFoundException;
import com.hotelreservation.mapper.RoomMapper;
import com.hotelreservation.repository.HotelRepository;
import com.hotelreservation.repository.RoomRepository;
import com.hotelreservation.security.SecurityUtils;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.util.List;

@Service
@RequiredArgsConstructor
public class RoomService {

    private final RoomRepository roomRepository;
    private final HotelRepository hotelRepository;
    private final RoomMapper roomMapper;
    private final SecurityUtils securityUtils;

    @Transactional
    public RoomResponse addRoom(Long hotelId, RoomRequest req) {
        Hotel hotel = hotelRepository.findByIdAndActiveTrue(hotelId)
                .orElseThrow(() -> new ResourceNotFoundException("Hotel not found: " + hotelId));
        securityUtils.requireCanManage(hotel);
        Room room = Room.builder()
                .hotel(hotel)
                .roomNumber(req.roomNumber())
                .roomType(req.roomType())
                .capacity(req.capacity())
                .price(req.price())
                .features(req.features())
                .build();
        return roomMapper.toResponse(roomRepository.save(room));
    }

    @Transactional(readOnly = true)
    public List<RoomResponse> listByHotel(Long hotelId, LocalDate checkIn, LocalDate checkOut) {
        SearchService.validateStay(checkIn, checkOut);
        if (!hotelRepository.existsByIdAndActiveTrue(hotelId)) {
            throw new ResourceNotFoundException("Hotel not found: " + hotelId);
        }
        List<Room> rooms = checkIn == null ? roomRepository.findByHotelId(hotelId)
                : roomRepository.findAvailable(hotelId, checkIn, checkOut);
        return rooms.stream().map(roomMapper::toResponse).toList();
    }
}
