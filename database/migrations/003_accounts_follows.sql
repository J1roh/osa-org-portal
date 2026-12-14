-- 003: one-time password links (setup and reset) and following organizations.
-- migrate:up
-- An admin or org head never sees or sets someone else's password: they get a one-time link the person opens to set it.
-- Only a SHA-256 of the token is stored. Single use, expires.
CREATE TABLE password_token (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  admin_id    INT          NULL,
  member_id   INT          NULL,
  token_hash  CHAR(64)     NOT NULL UNIQUE,
  purpose     ENUM('setup','reset') NOT NULL,
  created_by  VARCHAR(120) NOT NULL,
  expires_at  DATETIME     NOT NULL,
  used_at     DATETIME     NULL,
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK ((admin_id IS NULL) <> (member_id IS NULL)),
  FOREIGN KEY (admin_id)  REFERENCES admin(id)  ON DELETE CASCADE,
  FOREIGN KEY (member_id) REFERENCES member(id) ON DELETE CASCADE
);

-- Any signed-in account (org member or OSA admin) can follow an organization.
-- user_key ('m12' / 'a3') is the one-per-account key, since accounts live in two tables.
CREATE TABLE org_follows (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  member_id   INT          NULL,
  admin_id    INT          NULL,
  user_key    VARCHAR(12)  AS (IF(member_id IS NOT NULL, CONCAT('m', member_id), CONCAT('a', admin_id))) STORED,
  org_id      INT          NOT NULL,
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK ((admin_id IS NULL) <> (member_id IS NULL)),
  UNIQUE KEY uq_follow (user_key, org_id),
  FOREIGN KEY (member_id) REFERENCES member(id) ON DELETE CASCADE,
  FOREIGN KEY (admin_id)  REFERENCES admin(id)  ON DELETE CASCADE,
  FOREIGN KEY (org_id)    REFERENCES organization(id) ON DELETE CASCADE
);
CREATE INDEX ix_follow_org ON org_follows (org_id, created_at);

-- migrate:down
DROP TABLE IF EXISTS org_follows;
DROP TABLE IF EXISTS password_token;
