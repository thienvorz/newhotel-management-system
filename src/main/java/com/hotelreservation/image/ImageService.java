package com.hotelreservation.image;

import lombok.RequiredArgsConstructor;
import org.springframework.core.io.InputStreamSource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.IntStream;

@Service
@RequiredArgsConstructor
public class ImageService {

    private static final int[] PROFILE_PHOTO_WIDTHS = {96, 256};
    /** Neither wider nor higher than this. */
    private static final int HOTEL_PHOTO_SIDE = 1600;
    private static final int[] SMALLER_HOTEL_PHOTO_WIDTHS = {480, 960};

    /** The size is that of the largest file. */
    public record StoredPhoto(UUID id, int width, int height) {}

    private final ImageProcessor processor;
    private final ImageStore store;
    private final JdbcTemplate jdbc;

    /**
     * Returns the id to keep. Until something refers to it, the photo counts as unused. Slow, so
     * don't call this in a transaction: it would hold a database connection for nothing.
     */
    public UUID storeProfilePhoto(InputStreamSource upload) throws IOException {
        return store(processor.squares(upload, PROFILE_PHOTO_WIDTHS));
    }

    /** The whole photo in several widths. Slow as well, see above. */
    public StoredPhoto storeHotelPhoto(InputStreamSource upload) throws IOException {
        ImageProcessor.Photo photo = processor.whole(upload, HOTEL_PHOTO_SIDE, ImageService::hotelPhotoWidths);
        return new StoredPhoto(store(photo.files()), photo.width(), photo.height());
    }

    /** The widths a hotel photo is kept in, given the largest. Photos are never enlarged, so small ones have fewer. */
    public static List<Integer> hotelPhotoWidths(int largest) {
        return IntStream.concat(IntStream.of(SMALLER_HOTEL_PHOTO_WIDTHS).filter(width -> width < largest), IntStream.of(largest))
                .boxed().toList();
    }

    private UUID store(Map<Integer, byte[]> files) {
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO images (id) VALUES (?)", id); // first, so that no file can be stored unnoticed
        files.forEach((width, jpeg) -> store.put(id, width, jpeg));
        return id;
    }

    /**
     * Deletes photos that were replaced, removed, or never used because something failed halfway.
     * New ones are left alone: whoever uploaded them may be about to refer to them.
     *
     * Every table that refers to images must be listed here, or its photos are deleted.
     */
    public int deleteUnused() {
        List<UUID> unused = jdbc.queryForList("""
                SELECT id FROM images i
                WHERE created_at < now() - interval '1 hour'
                  AND NOT EXISTS (SELECT 1 FROM users u WHERE u.photo_id = i.id)
                  AND NOT EXISTS (SELECT 1 FROM hotel_photos p WHERE p.image_id = i.id)
                LIMIT 1000""", UUID.class);
        for (UUID id : unused) {
            store.delete(id); // if this fails, the row stays and the next run tries again
            jdbc.update("DELETE FROM images WHERE id = ?", id);
        }
        return unused.size();
    }
}
