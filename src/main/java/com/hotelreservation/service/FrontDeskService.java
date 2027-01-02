package com.hotelreservation.service;

import com.hotelreservation.domain.Hotel;
import com.hotelreservation.domain.Reservation;
import com.hotelreservation.domain.enums.ReservationStatus;
import com.hotelreservation.dto.PageResponse;
import com.hotelreservation.dto.hotel.HotelCalendarResponse;
import com.hotelreservation.dto.reservation.HotelReservationResponse;
import com.hotelreservation.dto.reservation.ReservationResponse;
import com.hotelreservation.exception.BusinessException;
import com.hotelreservation.exception.ResourceNotFoundException;
import com.hotelreservation.loyalty.LoyaltyService;
import com.hotelreservation.mapper.ReservationMapper;
import com.hotelreservation.mapper.RoomMapper;
import com.hotelreservation.repository.HotelRepository;
import com.hotelreservation.repository.ReservationRepository;
import com.hotelreservation.repository.RoomInventoryRepository;
import com.hotelreservation.repository.RoomRepository;
import com.hotelreservation.security.SecurityUtils;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.EnumSet;
import java.util.Set;

/**
 * What hotel staff do with reservations. Works for deleted hotels too: guests who already booked
 * still arrive and leave.
 */
@Service
@RequiredArgsConstructor
public class FrontDeskService {

    private static final int MAX_DAYS = 366;

    private final ReservationRepository reservationRepository;
    private final HotelRepository hotelRepository;
    private final RoomRepository roomRepository;
    private final RoomInventoryRepository inventoryRepository;
    private final ReservationService reservationService;
    private final LoyaltyService loyaltyService;
    private final ReservationMapper reservationMapper;
    private final RoomMapper roomMapper;
    private final SecurityUtils securityUtils;

    /** {@code status} may be null for any status. */
    @Transactional(readOnly = true)
    public PageResponse<HotelReservationResponse> list(Long hotelId, LocalDate from, LocalDate to,
                                                       ReservationStatus status, int page, int size) {
        requireCanManage(hotelId);
        validatePeriod(from, to);
        Set<ReservationStatus> statuses = status == null ? EnumSet.allOf(ReservationStatus.class) : EnumSet.of(status);
        return PageResponse.from(reservationRepository.findForHotel(hotelId, from, to, statuses, PageRequest.of(page, size)));
    }

    /** Which nights of which rooms are taken, and by whom. */
    @Transactional(readOnly = true)
    public HotelCalendarResponse calendar(Long hotelId, LocalDate from, LocalDate to) {
        requireCanManage(hotelId);
        validatePeriod(from, to);
        return new HotelCalendarResponse(from, to,
                roomRepository.findByHotelId(hotelId).stream().map(roomMapper::toResponse).toList(),
                inventoryRepository.findBlocks(hotelId, from, to));
    }

    /** The database refuses this while the previous guest is still checked in to the room. */
    @Transactional
    public ReservationResponse checkIn(Long hotelId, Long reservationId) {
        Reservation reservation = lock(hotelId, reservationId);
        requireStatus(reservation, ReservationStatus.CONFIRMED, "checked in");
        LocalDate today = LocalDate.now();
        if (today.isBefore(reservation.getCheckIn()) || !today.isBefore(reservation.getCheckOut())) {
            throw new BusinessException("This stay is from " + reservation.getCheckIn() + " to " + reservation.getCheckOut(), HttpStatus.CONFLICT);
        }
        reservation.setStatus(ReservationStatus.CHECKED_IN);
        return reservationMapper.toResponse(reservation);
    }

    /** A guest leaving early frees the nights left, starting tonight. There is no refund for them, so they earn points too. */
    @Transactional
    public ReservationResponse checkOut(Long hotelId, Long reservationId) {
        Reservation reservation = lock(hotelId, reservationId);
        requireStatus(reservation, ReservationStatus.CHECKED_IN, "checked out");
        reservationService.releaseNightsFrom(reservation, LocalDate.now());
        reservation.setStatus(ReservationStatus.CHECKED_OUT);
        loyaltyService.earn(reservation);
        return reservationMapper.toResponse(reservation);
    }

    private Reservation lock(Long hotelId, Long reservationId) {
        requireCanManage(hotelId);
        return reservationRepository.findByIdForUpdate(reservationId)
                .filter(r -> r.getHotelId().equals(hotelId)) // or a manager could reach other hotels' guests through their own
                .orElseThrow(() -> new ResourceNotFoundException("Reservation not found: " + reservationId));
    }

    private void requireCanManage(Long hotelId) {
        Hotel hotel = hotelRepository.findById(hotelId)
                .orElseThrow(() -> new ResourceNotFoundException("Hotel not found: " + hotelId));
        securityUtils.requireCanManage(hotel);
    }

    private static void validatePeriod(LocalDate from, LocalDate to) {
        long days = ChronoUnit.DAYS.between(from, to);
        if (days < 0 || days > MAX_DAYS) {
            throw new BusinessException("Give a period of at most " + MAX_DAYS + " days", HttpStatus.BAD_REQUEST);
        }
    }

    private static void requireStatus(Reservation reservation, ReservationStatus required, String action) {
        if (reservation.getStatus() != required) {
            throw new BusinessException("A " + reservation.getStatus() + " reservation can't be " + action, HttpStatus.CONFLICT);
        }
    }
}
