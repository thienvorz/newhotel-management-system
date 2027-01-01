package com.hotelreservation.service;

import com.hotelreservation.domain.Hotel;
import com.hotelreservation.dto.hotel.HotelPhotosResponse;
import com.hotelreservation.dto.hotel.PhotoOrderRequest;
import com.hotelreservation.dto.hotel.PhotoResponse;
import com.hotelreservation.exception.BusinessException;
import com.hotelreservation.exception.ResourceNotFoundException;
import com.hotelreservation.image.ImageService.StoredPhoto;
import com.hotelreservation.repository.HotelRepository;
import com.hotelreservation.security.SecurityUtils;
import lombok.RequiredArgsConstructor;
import org.springframework.cache.annotation.CacheEvict;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.HashSet;
import java.util.List;
import java.util.UUID;

/**
 * The photos of a hotel, in order. Every change first raises {@code photos_version}, which also
 * locks the hotel's row until the transaction ends. So changes to one hotel's photos happen one
 * after the other, and what a change counts or compares can't become outdated halfway.
 */
@Service
@RequiredArgsConstructor
public class HotelPhotoService {

    static final int MAX_PHOTOS = 20;

    private final HotelRepository hotelRepository;
    private final SecurityUtils securityUtils;
    private final JdbcTemplate jdbc;

    /**
     * To be asked before a photo is processed: that is a lot of work to do for someone who may not
     * add one. {@link #add} still decides about the limit, as others may be uploading as well.
     */
    @Transactional(readOnly = true)
    public void requireCanAdd(Long hotelId) {
        requireCanManage(hotelId);
        requireRoomForOneMore(hotelId);
    }

    /** Goes to the end. If it is refused, the cleanup job deletes the files, see ImageService. */
    @CacheEvict(value = "hotels", key = "#hotelId")
    @Transactional
    public HotelPhotosResponse add(Long hotelId, StoredPhoto photo) {
        requireCanManage(hotelId);
        long version = lockAndRaiseVersion(hotelId);
        requireRoomForOneMore(hotelId);
        jdbc.update("""
                INSERT INTO hotel_photos (image_id, hotel_id, position, width, height)
                SELECT ?, ?, coalesce(max(position), 0) + 1, ?, ? FROM hotel_photos WHERE hotel_id = ?""",
                photo.id(), hotelId, photo.width(), photo.height(), hotelId);
        return new HotelPhotosResponse(version, list(hotelId));
    }

    /** Without the cover, the next photo becomes the cover. The files are left for the cleanup job. */
    @CacheEvict(value = "hotels", key = "#hotelId")
    @Transactional
    public HotelPhotosResponse remove(Long hotelId, UUID photoId) {
        requireCanManage(hotelId);
        long version = lockAndRaiseVersion(hotelId);
        if (jdbc.update("DELETE FROM hotel_photos WHERE hotel_id = ? AND image_id = ?", hotelId, photoId) == 0) {
            throw new ResourceNotFoundException("This hotel has no such photo");
        }
        return new HotelPhotosResponse(version, list(hotelId));
    }

    @CacheEvict(value = "hotels", key = "#hotelId")
    @Transactional
    public HotelPhotosResponse reorder(Long hotelId, PhotoOrderRequest req) {
        requireCanManage(hotelId);
        long version = lockAndRaiseVersion(hotelId);
        if (version != req.version() + 1) {
            throw new BusinessException("Someone else changed these photos, please load them again", HttpStatus.CONFLICT);
        }
        List<UUID> current = list(hotelId).stream().map(PhotoResponse::id).toList();
        if (req.photoIds().size() != current.size() || !new HashSet<>(req.photoIds()).equals(new HashSet<>(current))) {
            throw new BusinessException("Name every photo of the hotel once", HttpStatus.BAD_REQUEST);
        }
        jdbc.update("""
                UPDATE hotel_photos p SET position = wanted.position
                FROM unnest(?::uuid[]) WITH ORDINALITY AS wanted (image_id, position)
                WHERE p.image_id = wanted.image_id AND p.hotel_id = ?""",
                req.photoIds().toArray(UUID[]::new), hotelId);
        return new HotelPhotosResponse(version, list(hotelId));
    }

    private long lockAndRaiseVersion(Long hotelId) {
        // Checks "active" again: the hotel may have been closed while we waited for the lock.
        return jdbc.queryForList("UPDATE hotels SET photos_version = photos_version + 1 WHERE id = ? AND active RETURNING photos_version",
                Long.class, hotelId).stream().findFirst().orElseThrow(() -> notFound(hotelId));
    }

    private void requireRoomForOneMore(Long hotelId) {
        Integer count = jdbc.queryForObject("SELECT count(*) FROM hotel_photos WHERE hotel_id = ?", Integer.class, hotelId);
        if (count != null && count >= MAX_PHOTOS) {
            throw new BusinessException("A hotel can have at most " + MAX_PHOTOS + " photos", HttpStatus.CONFLICT);
        }
    }

    private List<PhotoResponse> list(Long hotelId) {
        return jdbc.query("SELECT image_id, width, height FROM hotel_photos WHERE hotel_id = ? ORDER BY position",
                (rs, n) -> PhotoResponse.of(rs.getObject(1, UUID.class), rs.getInt(2), rs.getInt(3)), hotelId);
    }

    private void requireCanManage(Long hotelId) {
        Hotel hotel = hotelRepository.findByIdAndActiveTrue(hotelId).orElseThrow(() -> notFound(hotelId));
        securityUtils.requireCanManage(hotel);
    }

    private static ResourceNotFoundException notFound(Long hotelId) {
        return new ResourceNotFoundException("Hotel not found: " + hotelId);
    }
}
