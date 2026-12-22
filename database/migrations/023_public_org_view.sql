-- 023: the public pages now read organizations through v_accredited_organization (rule R14),
-- so the view carries every column a public page shows. Same filter and CHECK OPTION as 022.
-- migrate:up

CREATE OR REPLACE SQL SECURITY INVOKER VIEW v_accredited_organization AS
SELECT id, name, acronym, org_type, description, mission, how_to_join, adviser, contact, socials, logo_file, banner_file, status
  FROM organization
 WHERE status = 'accredited'
  WITH CASCADED CHECK OPTION;

-- migrate:down
CREATE OR REPLACE SQL SECURITY INVOKER VIEW v_accredited_organization AS
SELECT id, name, acronym, org_type, description, adviser, contact, status
  FROM organization
 WHERE status = 'accredited'
  WITH CASCADED CHECK OPTION;
