package com.hotelreservation.image;

import lombok.RequiredArgsConstructor;
import org.springframework.core.io.InputStreamSource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.util.List;
import java.util.Map;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class ImageService {

    private static final int[] PROFILE_PHOTO_WIDTHS = {96, 256};

    private final ImageProcessor processor;
    private final ImageStore store;
    private final JdbcTemplate jdbc;

    /**
     * Returns the id to keep. Until something refers to it, the photo counts as unused. Slow, so
     * don't call this in a transaction: it would hold a database connection for nothing.
     */
    public UUID storeProfilePhoto(InputStreamSource upload) throws IOException {
        Map<Integer, byte[]> files = processor.squares(upload, PROFILE_PHOTO_WIDTHS);
        UUID id = UUID.randomUUID();
        jdbc.update("INSERT INTO images (id) VALUES (?)", id); // first, so that no file can be stored unnoticed
        files.forEach((width, jpeg) -> store.put(id, width, jpeg));
        return id;
    }

    /**
     * Deletes photos that were replaced, removed, or never used because something failed halfway.
     * New ones are left alone: whoever uploaded them may be about to refer to them.
     */
    public int deleteUnused() {
        List<UUID> unused = jdbc.queryForList("""
                SELECT id FROM images i
                WHERE created_at < now() - interval '1 hour'
                  AND NOT EXISTS (SELECT 1 FROM users u WHERE u.photo_id = i.id)
                LIMIT 1000""", UUID.class);
        for (UUID id : unused) {
            store.delete(id); // if this fails, the row stays and the next run tries again
            jdbc.update("DELETE FROM images WHERE id = ?", id);
        }
        return unused.size();
    }
}
