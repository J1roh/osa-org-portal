-- 017: a post can repost another (Facebook-style share to your page). No foreign key on purpose:
-- if the original is deleted the repost stays and shows "no longer available".
-- migrate:up
ALTER TABLE post ADD COLUMN shared_post_id INT NULL AFTER activity_id, ADD INDEX ix_post_shared (shared_post_id);

-- migrate:down
ALTER TABLE post DROP INDEX ix_post_shared, DROP COLUMN shared_post_id;
