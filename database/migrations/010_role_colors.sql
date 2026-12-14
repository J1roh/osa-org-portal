-- Role colors (Discord-style): shown on the role list and next to people's names in member lists
-- migrate:up
ALTER TABLE admin_role ADD COLUMN color CHAR(7) NULL;
ALTER TABLE org_role ADD COLUMN color CHAR(7) NULL;

-- migrate:down
ALTER TABLE admin_role DROP COLUMN color;
ALTER TABLE org_role DROP COLUMN color;
