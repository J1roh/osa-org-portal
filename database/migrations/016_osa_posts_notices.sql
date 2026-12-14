-- 016: public announcements move to the feed. OSA posts there as "Office of Student Affairs" (post.org_id NULL),
-- organizations post as before. The announcement table keeps only OSA notices to organization dashboards,
-- aimed by accreditation status or at chosen organizations, with an optional portal link, dismissable per account.
-- migrate:up
ALTER TABLE post MODIFY org_id INT NULL;
ALTER TABLE post ADD COLUMN from_announcement INT NULL;

-- Copy live public and organization announcements into posts (title on top, HTML flattened to text), with their image
INSERT INTO post (org_id, author_name, body, created_at, edited_at, from_announcement)
SELECT org_id, posted_by,
  LEFT(TRIM(BOTH '\n' FROM CONCAT(title, '\n\n', TRIM(BOTH '\n' FROM REGEXP_REPLACE(REGEXP_REPLACE(REGEXP_REPLACE(body, '<br ?/?>|</p>|</li>', '\n'), '<[^>]+>', ''), '\n{3,}', '\n\n')))), 5000),
  LEAST(COALESCE(publish_at, created_at), NOW()), edited_at, id
FROM announcement WHERE (scope = 'public' OR org_id IS NOT NULL) AND status <> 'draft';
INSERT INTO post_photo (post_id, stored_name, sort_no)
SELECT p.id, a.image_file, 0 FROM post p JOIN announcement a ON a.id = p.from_announcement WHERE a.image_file IS NOT NULL;
DELETE FROM announcement WHERE scope = 'public' OR org_id IS NOT NULL;
ALTER TABLE post DROP COLUMN from_announcement;

ALTER TABLE announcement
  ADD COLUMN target ENUM('all','pending','accredited','chosen') NOT NULL DEFAULT 'all' AFTER scope,
  ADD COLUMN link VARCHAR(60) NULL AFTER image_file;
UPDATE announcement a SET target = 'chosen' WHERE EXISTS (SELECT 1 FROM announcement_audience x WHERE x.announcement_id = a.id);

CREATE TABLE announcement_dismiss (
  announcement_id INT NOT NULL,
  user_key VARCHAR(40) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (announcement_id, user_key),
  FOREIGN KEY (announcement_id) REFERENCES announcement(id) ON DELETE CASCADE
);

-- migrate:down
-- Copied posts stay posts; OSA's own posts are removed so org_id can be required again.
DROP TABLE announcement_dismiss;
ALTER TABLE announcement DROP COLUMN target, DROP COLUMN link;
DELETE FROM post WHERE org_id IS NULL;
ALTER TABLE post MODIFY org_id INT NOT NULL;
