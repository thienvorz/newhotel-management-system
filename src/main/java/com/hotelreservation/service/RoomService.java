package com.hotelreservation.service;

import com.hotelreservation.domain.Hotel;
import com.hotelreservation.domain.Room;
import com.hotelreservation.domain.enums.RoomStatus;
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
        Hotel hotel = findManagedHotel(hotelId);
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

    /** Existing reservations keep the price they were made at. Refused if the room has changed meanwhile, see HotelService.update. */
    @Transactional
    public RoomResponse update(Long hotelId, Long roomId, RoomRequest req) {
        Room room = findManagedRoom(hotelId, roomId);
        HotelService.requireVersion(req.version(), room.getVersion());
        room.setRoomNumber(req.roomNumber());
        room.setRoomType(req.roomType());
        room.setCapacity(req.capacity());
        room.setPrice(req.price());
        room.setFeatures(req.features());
        return roomMapper.toResponse(roomRepository.saveAndFlush(room)); // the version is raised by the flush
    }

    /** Taking a room out of use stops new bookings; existing ones stay and are the manager's to sort out. */
    @Transactional
    public RoomResponse setStatus(Long hotelId, Long roomId, RoomStatus status) {
        Room room = findManagedRoom(hotelId, roomId);
        room.setStatus(status);
        return roomMapper.toResponse(roomRepository.saveAndFlush(room));
    }

    private Room findManagedRoom(Long hotelId, Long roomId) {
        findManagedHotel(hotelId);
        return roomRepository.findByIdAndHotelId(roomId, hotelId)
                .orElseThrow(() -> new ResourceNotFoundException("Room not found: " + roomId));
    }

    private Hotel findManagedHotel(Long hotelId) {
        Hotel hotel = hotelRepository.findByIdAndActiveTrue(hotelId)
                .orElseThrow(() -> new ResourceNotFoundException("Hotel not found: " + hotelId));
        securityUtils.requireCanManage(hotel);
        return hotel;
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
