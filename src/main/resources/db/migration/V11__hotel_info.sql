-- Photos used to be links to other sites. They are uploaded now, and links can't be turned into
-- uploads here, so somebody has to decide about them: better to stop than to delete them unasked.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM hotel_images) THEN
        RAISE EXCEPTION 'hotel_images still has % links. Save those you need, empty the table, then start again.',
            (SELECT count(*) FROM hotel_images);
    END IF;
END $$;
DROP TABLE hotel_images;

-- The one with the lowest position is the cover. Width and height are those of the largest file.
CREATE TABLE hotel_photos (
    image_id        UUID    PRIMARY KEY REFERENCES images(id),
    hotel_id        BIGINT  NOT NULL REFERENCES hotels(id) ON DELETE CASCADE,
    position        INT     NOT NULL,
    width           INT     NOT NULL,
    height          INT     NOT NULL,
    -- Deferrable constraints are checked after the whole statement instead of after each row, so
    -- that one UPDATE can swap two photos.
    UNIQUE (hotel_id, position) DEFERRABLE INITIALLY IMMEDIATE
);

ALTER TABLE hotels ADD COLUMN phone VARCHAR(32);
ALTER TABLE hotels ADD COLUMN check_in_time VARCHAR(5);   -- 'HH:mm' on the hotel's own clock
ALTER TABLE hotels ADD COLUMN check_out_time VARCHAR(5);
ALTER TABLE hotels ADD COLUMN house_rules TEXT;

-- Two numbers, so that adding a photo doesn't get in the way of someone editing the house rules.
ALTER TABLE hotels ADD COLUMN version BIGINT NOT NULL DEFAULT 0;
ALTER TABLE hotels ADD COLUMN photos_version BIGINT NOT NULL DEFAULT 0;
