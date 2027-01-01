-- The photos themselves are in object storage under this id. A row is written before its photo, so
-- every stored photo is known here, and the cleanup job finds the ones nothing refers to.
CREATE TABLE images (
    id              UUID        PRIMARY KEY,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_images_created_at ON images(created_at);

ALTER TABLE users ADD COLUMN phone VARCHAR(32);
ALTER TABLE users ADD COLUMN photo_id UUID REFERENCES images(id);
CREATE INDEX idx_users_photo ON users(photo_id) WHERE photo_id IS NOT NULL;

-- Written into access tokens. Raising it ends every session at once, without a list of revoked tokens.
ALTER TABLE users ADD COLUMN session_epoch INT NOT NULL DEFAULT 0;
