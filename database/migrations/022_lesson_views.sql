-- 022: views that the course lessons ask for, built on the real tables.
--   v_accredited_organization  updatable view of accredited organizations only, WITH CHECK OPTION (rule R14)
--   v_officer_chart            self join + outer join: each active member and the officer they report to
--   v_org_activity_rank        derived table + analytic functions RANK / DENSE_RANK over approved activities
-- All views are SQL SECURITY INVOKER, so they use the caller's rights (external level of the three-schema architecture).
-- migrate:up

CREATE SQL SECURITY INVOKER VIEW v_accredited_organization AS
SELECT id, name, acronym, org_type, description, adviser, contact, status
  FROM organization
 WHERE status = 'accredited'
  WITH CASCADED CHECK OPTION;

CREATE SQL SECURITY INVOKER VIEW v_officer_chart AS
SELECT m.org_id, o.acronym, m.id AS member_id, m.full_name, m.position, r.name AS role_name, r.rank_no,
       p.id AS reports_to_id, p.full_name AS reports_to_name, p.position AS reports_to_position
  FROM organization_member m
  JOIN organization o ON o.id = m.org_id
  JOIN org_role r ON r.id = m.role_id
  LEFT JOIN organization_member p ON p.id = m.parent_id AND p.is_active
 WHERE m.is_active;

CREATE SQL SECURITY INVOKER VIEW v_org_activity_rank AS
SELECT t.org_id, t.acronym, t.org_type, t.approved_activities, t.participants,
       RANK()       OVER (ORDER BY t.approved_activities DESC) AS overall_rank,
       DENSE_RANK() OVER (PARTITION BY t.org_type ORDER BY t.approved_activities DESC) AS rank_in_type
  FROM (SELECT o.id AS org_id, o.acronym, o.org_type,
               COUNT(a.id) AS approved_activities,
               COALESCE(SUM(a.report_participants), 0) AS participants
          FROM organization o
          LEFT JOIN activity a ON a.org_id = o.id AND a.status = 'approved'
         WHERE o.status = 'accredited'
         GROUP BY o.id, o.acronym, o.org_type) t;

-- migrate:down
DROP VIEW IF EXISTS v_org_activity_rank;
DROP VIEW IF EXISTS v_officer_chart;
DROP VIEW IF EXISTS v_accredited_organization;
