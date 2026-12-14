-- Facebook-style "interact as": a member comments either as their organization page (as_org = 1)
-- or as themselves (as_org = 0). Existing comments were all made as the page.
-- migrate:up
ALTER TABLE post_comment ADD COLUMN as_org TINYINT(1) NOT NULL DEFAULT 1 AFTER org_id;

-- migrate:down
ALTER TABLE post_comment DROP COLUMN as_org;
