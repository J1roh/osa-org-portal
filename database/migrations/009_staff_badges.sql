-- 009: staff badges per office. A comment by OSA staff shows their role's badge (VCSAS, SWDU...); no badge set = "OSA".
-- migrate:up
ALTER TABLE admin_role ADD COLUMN badge VARCHAR(12) NULL AFTER name;
UPDATE admin_role SET badge = 'SWDU' WHERE name = 'SWDU Unit Head';
UPDATE admin_role SET badge = 'VCSAS' WHERE name = 'VCSAS';
UPDATE help_article SET body = REPLACE(body, '<p>Every OSA admin, staff member and moderator shows the OSA shield badge next to their name on posts and comments. Organization accounts show their organization name instead and never carry the badge.</p>', '<p>Every OSA admin, staff member and moderator shows a shield badge next to their name on comments. The badge names their office: OSA, or a USTP office that works with OSA, like VCSAS or SWDU. Organization accounts show their organization name instead and never carry the badge.</p>') WHERE section = 'osa-staff' AND slug = 'who-is-osa';

-- migrate:down
ALTER TABLE admin_role DROP COLUMN badge;
