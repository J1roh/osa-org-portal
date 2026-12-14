-- 015: an article can name its own related articles (ids, comma separated); empty keeps the automatic pick.
-- migrate:up
ALTER TABLE help_article ADD COLUMN related VARCHAR(200) NULL AFTER widget;

-- migrate:down
ALTER TABLE help_article DROP COLUMN related;
