package com.hotelreservation.service;

import com.hotelreservation.domain.Hotel;
import com.hotelreservation.domain.User;
import com.hotelreservation.dto.PageResponse;
import com.hotelreservation.dto.hotel.HotelRequest;
import com.hotelreservation.dto.hotel.HotelResponse;
import com.hotelreservation.exception.BusinessException;
import com.hotelreservation.exception.ResourceNotFoundException;
import com.hotelreservation.mapper.HotelMapper;
import com.hotelreservation.repository.HotelRepository;
import com.hotelreservation.repository.UserRepository;
import com.hotelreservation.security.SecurityUtils;
import lombok.RequiredArgsConstructor;
import org.springframework.cache.annotation.CacheEvict;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.HashSet;

@Service
@RequiredArgsConstructor
public class HotelService {

    private final HotelRepository hotelRepository;
    private final UserRepository userRepository;
    private final HotelMapper hotelMapper;
    private final SecurityUtils securityUtils;

    @Transactional
    public HotelResponse create(HotelRequest req, String managerEmail) {
        User manager = userRepository.findByEmail(managerEmail)
                .orElseThrow(() -> new ResourceNotFoundException("Manager not found"));
        Hotel hotel = Hotel.builder()
                .name(req.name())
                .description(req.description())
                .city(req.city())
                .address(req.address())
                .starRating(req.starRating())
                .phone(req.phone())
                .checkInTime(req.checkInTime())
                .checkOutTime(req.checkOutTime())
                .houseRules(req.houseRules())
                .manager(manager)
                .active(true)
                .amenityIds(req.amenityIds() == null ? new HashSet<>() : new HashSet<>(req.amenityIds()))
                .build();
        return hotelMapper.toResponse(hotelRepository.save(hotel));
    }

    @Cacheable(value = "hotels", key = "#id")
    @Transactional(readOnly = true)
    public HotelResponse get(Long id) {
        return hotelMapper.toResponse(find(id));
    }

    /** The open or the closed hotels of the signed-in manager; everyone's for an admin. */
    @Transactional(readOnly = true)
    public PageResponse<HotelResponse> managed(boolean closed, int page, int size) {
        PageRequest byName = PageRequest.of(page, size, Sort.by("name", "id"));
        Page<Hotel> hotels = securityUtils.isAdmin() ? hotelRepository.findByActive(!closed, byName)
                : hotelRepository.findByManagerEmailAndActive(securityUtils.currentEmail(), !closed, byName);
        return PageResponse.from(hotels.map(hotelMapper::toResponse));
    }

    /** Open or closed. Not cached: a manager who starts from an old version couldn't save anything. */
    @Transactional(readOnly = true)
    public HotelResponse getManaged(Long id) {
        return hotelMapper.toResponse(findManagedEvenIfClosed(id));
    }

    /**
     * Refused if the hotel has changed since the version the request was made from. Two requests that
     * both pass the check here are told apart by Hibernate: it updates "where version = ?".
     */
    @CacheEvict(value = "hotels", key = "#id")
    @Transactional
    public HotelResponse update(Long id, HotelRequest req) {
        Hotel hotel = findManaged(id);
        requireVersion(req.version(), hotel.getVersion());
        hotel.setName(req.name());
        hotel.setDescription(req.description());
        hotel.setCity(req.city());
        hotel.setAddress(req.address());
        hotel.setStarRating(req.starRating());
        hotel.setPhone(req.phone());
        hotel.setCheckInTime(req.checkInTime());
        hotel.setCheckOutTime(req.checkOutTime());
        hotel.setHouseRules(req.houseRules());
        // A new set counts as a change even if it holds the same.
        if (req.amenityIds() != null && !req.amenityIds().equals(hotel.getAmenityIds())) {
            hotel.setAmenityIds(new HashSet<>(req.amenityIds()));
        }
        return hotelMapper.toResponse(hotelRepository.saveAndFlush(hotel)); // the version is raised by the flush
    }

    static void requireVersion(Long given, Long current) {
        if (given == null) {
            throw new BusinessException("Send the version your changes were made to", HttpStatus.BAD_REQUEST);
        }
        if (!given.equals(current)) {
            throw new BusinessException("Someone else has changed this since you opened it", HttpStatus.CONFLICT);
        }
    }

    @CacheEvict(value = "hotels", key = "#id")
    @Transactional
    public void delete(Long id) {
        Hotel hotel = findManaged(id);
        hotel.setActive(false); // soft delete keeps historical reservations intact
    }

    /** Flash sales that are not over go on selling. Reopening an open hotel changes nothing. */
    @CacheEvict(value = "hotels", key = "#id")
    @Transactional
    public HotelResponse reopen(Long id) {
        Hotel hotel = findManagedEvenIfClosed(id);
        hotel.setActive(true);
        return hotelMapper.toResponse(hotelRepository.saveAndFlush(hotel));
    }

    private Hotel findManagedEvenIfClosed(Long id) {
        Hotel hotel = hotelRepository.findById(id).orElseThrow(() -> notFound(id));
        securityUtils.requireCanManage(hotel);
        return hotel;
    }

    private Hotel findManaged(Long id) {
        Hotel hotel = find(id);
        securityUtils.requireCanManage(hotel);
        return hotel;
    }

    private Hotel find(Long id) {
        return hotelRepository.findByIdAndActiveTrue(id).orElseThrow(() -> notFound(id));
    }

    private static ResourceNotFoundException notFound(Long id) {
        return new ResourceNotFoundException("Hotel not found: " + id);
    }
}
