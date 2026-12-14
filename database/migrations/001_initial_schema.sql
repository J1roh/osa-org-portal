-- 001: initial schema (OSA Portal v2). Matches the database that npm run db built before migrations existed.
-- migrate:up
-- Roles. Lower `rank_no` = higher rank. A role can only manage roles ranked below it.
-- `perms` is a JSON array such as ["view.files","act.files_submit"].
CREATE TABLE admin_role (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  name       VARCHAR(60)  NOT NULL UNIQUE,
  rank_no    INT          NOT NULL,
  perms      TEXT         NOT NULL,
  is_system  BOOLEAN      NOT NULL DEFAULT FALSE   -- Super Admin: full power, cannot be removed or demoted
);

CREATE TABLE admin (
  id             INT AUTO_INCREMENT PRIMARY KEY,
  username       VARCHAR(50)  NOT NULL UNIQUE,
  email          VARCHAR(120) NULL,
  display_name   VARCHAR(100) NOT NULL,
  password_hash  VARCHAR(200) NOT NULL,
  role_id        INT          NOT NULL,
  is_active      BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (role_id) REFERENCES admin_role(id)
);

CREATE TABLE organization (
  id           INT AUTO_INCREMENT PRIMARY KEY,
  name         VARCHAR(120) NOT NULL UNIQUE,
  acronym      VARCHAR(20)  NULL,
  org_type     VARCHAR(30)  NOT NULL DEFAULT 'academic',
  description  TEXT         NULL,
  adviser      VARCHAR(100) NULL,
  mission      TEXT         NULL,             -- public profile: what we do
  how_to_join  TEXT         NULL,             -- public profile
  contact      VARCHAR(200) NULL,             -- public profile: email or page link
  socials      TEXT         NULL,             -- public profile: JSON {facebook: url, ...}
  logo_file    VARCHAR(80)  NULL,             -- public profile: stored name in uploads/
  banner_file  VARCHAR(80)  NULL,             -- public profile: header image, stored name in uploads/
  status       ENUM('pending','accredited','inactive') NOT NULL DEFAULT 'pending',
  created_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE org_role (
  id         INT AUTO_INCREMENT PRIMARY KEY,
  org_id     INT          NOT NULL,
  name       VARCHAR(60)  NOT NULL,
  rank_no    INT          NOT NULL,
  perms      TEXT         NOT NULL,
  is_system  BOOLEAN      NOT NULL DEFAULT FALSE,   -- org leader role: full power, cannot be removed or demoted
  is_default BOOLEAN      NOT NULL DEFAULT FALSE,   -- "Member": given to new members
  UNIQUE (org_id, name),
  FOREIGN KEY (org_id) REFERENCES organization(id)
);

CREATE TABLE file (
  id             INT AUTO_INCREMENT PRIMARY KEY,
  org_id         INT          NULL,
  original_name  VARCHAR(200) NOT NULL,
  stored_name    VARCHAR(80)  NOT NULL,
  mime           VARCHAR(100) NOT NULL,
  size           INT          NOT NULL,
  uploaded_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (org_id) REFERENCES organization(id)
);

-- Members. A member with a username can sign in to the org portal.
-- The leader is the member OSA issued the account to (role is_system).
CREATE TABLE member (
  id             INT AUTO_INCREMENT PRIMARY KEY,
  org_id         INT          NOT NULL,
  full_name      VARCHAR(100) NOT NULL,
  student_id     VARCHAR(20)  NULL,
  email          VARCHAR(120) NULL,
  position       VARCHAR(60)  NULL,             -- title shown on the Organization Chart
  role_id        INT          NOT NULL,
  parent_id      INT          NULL,             -- reports to (Organization Chart)
  pds_file_id    INT          NULL,             -- Personal Data Sheet (PDF), required
  username       VARCHAR(50)  NULL UNIQUE,
  password_hash  VARCHAR(200) NULL,
  is_active      BOOLEAN      NOT NULL DEFAULT TRUE,
  created_at     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (org_id) REFERENCES organization(id),
  FOREIGN KEY (role_id) REFERENCES org_role(id),
  FOREIGN KEY (parent_id) REFERENCES member(id),
  FOREIGN KEY (pds_file_id) REFERENCES file(id)
);

-- Requirement checklists (accreditation and activity documents).
CREATE TABLE requirement (
  id        INT AUTO_INCREMENT PRIMARY KEY,
  name      VARCHAR(160) NOT NULL,
  category  ENUM('accreditation_new','accreditation_renew','activity_in','activity_out_org','activity_out_individual') NOT NULL,
  sort_no   INT NOT NULL DEFAULT 0
);

CREATE TABLE venue (
  id           INT AUTO_INCREMENT PRIMARY KEY,
  name         VARCHAR(120) NOT NULL UNIQUE,
  held_by_osa  BOOLEAN      NOT NULL DEFAULT FALSE,
  is_active    BOOLEAN      NOT NULL DEFAULT TRUE
);

CREATE TABLE template (
  id           INT AUTO_INCREMENT PRIMARY KEY,
  title        VARCHAR(120) NOT NULL,
  url          VARCHAR(400) NOT NULL,
  description  VARCHAR(255) NULL,
  sort_no      INT NOT NULL DEFAULT 0
);

-- Approval routing. `publishes` marks the final OSA approval step:
-- once an activity passes it, it shows on the public landing page.
CREATE TABLE routing_step (
  id             INT AUTO_INCREMENT PRIMARY KEY,
  step_no        INT          NOT NULL,
  name           VARCHAR(80)  NOT NULL,
  admin_role_id  INT          NULL,
  publishes      BOOLEAN      NOT NULL DEFAULT FALSE,
  FOREIGN KEY (admin_role_id) REFERENCES admin_role(id)
);

CREATE TABLE activity (
  id              INT AUTO_INCREMENT PRIMARY KEY,
  org_id          INT          NOT NULL,
  title           VARCHAR(150) NOT NULL,
  activity_type   ENUM('departmental','organization') NOT NULL,
  location        ENUM('in','out') NOT NULL,
  venue_name      VARCHAR(160) NOT NULL,
  venue_unlisted  BOOLEAN      NOT NULL DEFAULT FALSE,
  address         VARCHAR(300) NULL,
  lat             DECIMAL(10,7) NULL,
  lng             DECIMAL(10,7) NULL,
  place_id        VARCHAR(80)  NULL,
  start_date      DATE         NOT NULL,
  end_date        DATE         NOT NULL,
  description     TEXT         NULL,
  poster_file     VARCHAR(80)  NULL,   -- public event poster, stored name in uploads/
  status          ENUM('pending','to_revise','approved','rejected') NOT NULL DEFAULT 'pending',
  step_index      INT          NOT NULL DEFAULT 0,   -- routing steps passed so far
  published_at    DATETIME     NULL,
  reject_reason   VARCHAR(500) NULL,
  report_summary  TEXT         NULL,
  report_participants INT      NULL,
  report_file_id  INT          NULL,
  reported_at     DATETIME     NULL,
  created_by      INT          NULL,
  created_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (end_date >= start_date),
  CHECK (status <> 'rejected' OR CHAR_LENGTH(TRIM(reject_reason)) > 0),
  FOREIGN KEY (org_id) REFERENCES organization(id),
  FOREIGN KEY (report_file_id) REFERENCES file(id)
);

CREATE TABLE approval (
  id           INT AUTO_INCREMENT PRIMARY KEY,
  activity_id  INT          NOT NULL,
  step_name    VARCHAR(80)  NOT NULL,
  action       ENUM('approved','to_revise','rejected','resubmitted') NOT NULL,
  actor        VARCHAR(100) NOT NULL,
  reason       VARCHAR(500) NULL,
  created_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (activity_id) REFERENCES activity(id)
);

-- Every submitted paper: accreditation files, activity documents, participant documents.
CREATE TABLE submission (
  id                INT AUTO_INCREMENT PRIMARY KEY,
  org_id            INT          NOT NULL,
  requirement_name  VARCHAR(160) NOT NULL,
  activity_id       INT          NULL,
  member_id         INT          NULL,          -- participant, for individual outside-campus papers
  file_id           INT          NOT NULL,
  status            ENUM('to_review','to_revise','approved') NOT NULL DEFAULT 'to_review',
  remarks           VARCHAR(500) NULL,
  submitted_by      VARCHAR(100) NOT NULL,
  reviewed_by       VARCHAR(100) NULL,
  created_at        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (org_id) REFERENCES organization(id),
  FOREIGN KEY (activity_id) REFERENCES activity(id),
  FOREIGN KEY (member_id) REFERENCES member(id),
  FOREIGN KEY (file_id) REFERENCES file(id)
);

-- org_id NULL + scope 'org' = OSA announcement to every organization.
CREATE TABLE announcement (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  scope       ENUM('public','org') NOT NULL,
  org_id      INT          NULL,
  title       VARCHAR(150) NOT NULL,
  body        TEXT         NOT NULL,
  posted_by   VARCHAR(100) NOT NULL,
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (org_id) REFERENCES organization(id)
);

CREATE TABLE notification (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  org_id      INT          NOT NULL,
  message     VARCHAR(300) NOT NULL,
  link        VARCHAR(120) NULL,
  read_at     DATETIME     NULL,
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (org_id) REFERENCES organization(id)
);

-- Change log: who, what, when. Rows are never edited or deleted.
CREATE TABLE change_log (
  id          BIGINT AUTO_INCREMENT PRIMARY KEY,
  org_id      INT          NULL,               -- NULL = OSA-side change
  actor       VARCHAR(120) NOT NULL,
  action      VARCHAR(60)  NOT NULL,
  details     VARCHAR(500) NULL,
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TRIGGER change_log_no_update BEFORE UPDATE ON change_log FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'change_log rows cannot be edited';
CREATE TRIGGER change_log_no_delete BEFORE DELETE ON change_log FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'change_log rows cannot be deleted';

CREATE INDEX ix_submission_status ON submission (status, created_at);
CREATE INDEX ix_activity_public   ON activity (published_at, end_date);
CREATE INDEX ix_change_log_org    ON change_log (org_id, created_at);

-- Organization posts (Facebook-style page posts). Live as soon as they are posted; OSA can hide one that breaks the rules.
-- Authors are snapshotted (name + org) so a post or comment still reads right after a member leaves.
CREATE TABLE post (
  id            INT AUTO_INCREMENT PRIMARY KEY,
  org_id        INT          NOT NULL,
  author_name   VARCHAR(120) NOT NULL,
  body          TEXT         NOT NULL,
  activity_id   INT          NULL,               -- optional "at <event>" tag
  pinned        BOOLEAN      NOT NULL DEFAULT FALSE,
  hidden_reason VARCHAR(300) NULL,               -- set by OSA; hidden posts leave the public page
  hidden_by     VARCHAR(120) NULL,
  edited_at     DATETIME     NULL,
  created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (org_id) REFERENCES organization(id),
  FOREIGN KEY (activity_id) REFERENCES activity(id) ON DELETE SET NULL
);

CREATE TABLE post_photo (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  post_id     INT          NOT NULL,
  stored_name VARCHAR(64)  NOT NULL UNIQUE,
  sort_no     TINYINT      NOT NULL,
  FOREIGN KEY (post_id) REFERENCES post(id) ON DELETE CASCADE
);

-- One reaction per account per post. actor = 'm<member id>' or 'a<admin id>'.
CREATE TABLE post_reaction (
  post_id     INT          NOT NULL,
  actor       VARCHAR(20)  NOT NULL,
  actor_name  VARCHAR(200) NOT NULL,             -- "CS3 · Juan Dela Cruz" or "Office of Student Affairs · ..."
  kind        ENUM('like','love','congrats','clap','wow') NOT NULL,
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (post_id, actor),
  FOREIGN KEY (post_id) REFERENCES post(id) ON DELETE CASCADE
);

-- Comments, one level of replies (parent_id). org_id NULL = commented as OSA.
CREATE TABLE post_comment (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  post_id     INT          NOT NULL,
  parent_id   INT          NULL,
  actor       VARCHAR(20)  NOT NULL,
  org_id      INT          NULL,
  author_name VARCHAR(120) NOT NULL,
  body        VARCHAR(2000) NOT NULL,
  edited_at   DATETIME     NULL,
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (post_id) REFERENCES post(id) ON DELETE CASCADE,
  FOREIGN KEY (parent_id) REFERENCES post_comment(id) ON DELETE CASCADE,
  FOREIGN KEY (org_id) REFERENCES organization(id)
);

CREATE INDEX ix_post_org ON post (org_id, created_at);
CREATE INDEX ix_comment_post ON post_comment (post_id, created_at);

-- migrate:down
DROP TRIGGER IF EXISTS change_log_no_update;
DROP TRIGGER IF EXISTS change_log_no_delete;
DROP TABLE IF EXISTS post_comment, post_reaction, post_photo, post, change_log, notification, announcement, submission, approval, activity, routing_step, template, venue, requirement, member, file, org_role, organization, admin, admin_role;
