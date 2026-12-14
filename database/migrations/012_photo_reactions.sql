-- migrate:up
-- Reactions on a single photo of a post (the photo window), separate from reactions on the post itself.
CREATE TABLE post_photo_reaction (
  photo_id    INT          NOT NULL,
  actor       VARCHAR(20)  NOT NULL,
  actor_name  VARCHAR(200) NOT NULL,
  kind        ENUM('like','love','congrats','clap','wow') NOT NULL,
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (photo_id, actor),
  FOREIGN KEY (photo_id) REFERENCES post_photo(id) ON DELETE CASCADE
);

-- migrate:down
DROP TABLE post_photo_reaction;
