-- Facebook-style photo posts: the poster picks a collage layout, and each photo can carry its own caption
-- migrate:up
ALTER TABLE post ADD COLUMN layout ENUM('auto', 'top', 'left', 'grid') NOT NULL DEFAULT 'auto';
ALTER TABLE post_photo ADD COLUMN caption VARCHAR(500) NULL;

-- migrate:down
ALTER TABLE post DROP COLUMN layout;
ALTER TABLE post_photo DROP COLUMN caption;
