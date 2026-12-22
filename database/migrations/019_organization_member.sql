-- 019: the `member` table is renamed `organization_member` (a person who belongs to one organization).
-- InnoDB moves the foreign keys that point at it (submission.member_id, password_token.member_id, parent_id) along with the table.
-- migrate:up
RENAME TABLE member TO organization_member;
-- the default role and position labels follow the new name
UPDATE org_role SET name = 'Organization member' WHERE is_default AND name = 'Member';
UPDATE organization_member SET position = 'Organization member' WHERE position = 'Member';

-- migrate:down
UPDATE organization_member SET position = 'Member' WHERE position = 'Organization member';
UPDATE org_role SET name = 'Member' WHERE is_default AND name = 'Organization member';
RENAME TABLE organization_member TO member;
