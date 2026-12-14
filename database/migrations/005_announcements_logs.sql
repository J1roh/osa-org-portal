-- 005: announcement composer (rich text, image, drafts, schedule, chosen orgs) and the admin / org log split.
-- migrate:up
ALTER TABLE announcement
  ADD COLUMN format     ENUM('text','html') NOT NULL DEFAULT 'text' AFTER body,  -- html = sanitized on the server
  ADD COLUMN image_file VARCHAR(80)  NULL,
  ADD COLUMN status     ENUM('draft','scheduled','published') NOT NULL DEFAULT 'published',
  ADD COLUMN publish_at DATETIME     NULL,                                       -- when it goes (or went) live
  ADD COLUMN edited_at  DATETIME     NULL,
  ADD COLUMN edited_by  VARCHAR(120) NULL;
UPDATE announcement SET publish_at = created_at;
CREATE INDEX ix_announcement_live ON announcement (status, publish_at);

-- OSA announcements to chosen organizations only (no rows = every organization)
CREATE TABLE announcement_audience (
  announcement_id INT NOT NULL,
  org_id          INT NOT NULL,
  PRIMARY KEY (announcement_id, org_id),
  FOREIGN KEY (announcement_id) REFERENCES announcement(id) ON DELETE CASCADE,
  FOREIGN KEY (org_id)          REFERENCES organization(id) ON DELETE CASCADE
);

-- Change log entries: who (and in what role), what, on which record, from where. Still append-only (triggers from 001).
-- scope admin = system-level (admin dashboard), org = that organization's own log.
ALTER TABLE change_log
  ADD COLUMN scope       ENUM('admin','org') NOT NULL DEFAULT 'org' AFTER org_id,
  ADD COLUMN actor_role  VARCHAR(60)  NULL AFTER actor,
  ADD COLUMN target_type VARCHAR(30)  NULL AFTER action,
  ADD COLUMN target_id   INT          NULL AFTER target_type,
  ADD COLUMN ip          VARCHAR(45)  NULL AFTER details;
CREATE INDEX ix_change_log_scope ON change_log (scope, created_at);
-- Classify existing rows once. The no-update trigger is lifted only for this statement, inside the migration.
DROP TRIGGER change_log_no_update;
UPDATE change_log SET scope = 'admin' WHERE org_id IS NULL OR action IN ('org.create', 'org.status', 'org.password', 'post.hide', 'post.restore');
CREATE TRIGGER change_log_no_update BEFORE UPDATE ON change_log FOR EACH ROW
  SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'change_log rows cannot be edited';

-- migrate:down
DROP INDEX ix_change_log_scope ON change_log;
ALTER TABLE change_log DROP COLUMN ip, DROP COLUMN target_id, DROP COLUMN target_type, DROP COLUMN actor_role, DROP COLUMN scope;
DROP TABLE IF EXISTS announcement_audience;
DROP INDEX ix_announcement_live ON announcement;
ALTER TABLE announcement DROP COLUMN edited_by, DROP COLUMN edited_at, DROP COLUMN publish_at, DROP COLUMN status, DROP COLUMN image_file, DROP COLUMN format;
