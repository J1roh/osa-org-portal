-- Lesson showcase: every SQL topic from CS214 Topics 7 to 10, run against the real osa_portal database.
-- Read-only: anything that changes data runs inside a transaction that is rolled back.
-- Run:  mysql -t --force -u osa_app -p osa_portal < database/showcase/lesson_showcase.sql

-- ===== Topic 7: Introduction to SQL =====
-- S1. DCL: what the application login may do (least privilege)
SHOW GRANTS FOR CURRENT_USER();

-- S2. SELECT with WHERE, GROUP BY, HAVING, ORDER BY and aggregates: organization types with 2 or more accredited orgs
SELECT org_type, COUNT(*) AS orgs
  FROM organization
 WHERE status = 'accredited'
 GROUP BY org_type
HAVING COUNT(*) >= 2
 ORDER BY orgs DESC, org_type;

-- S3. Boolean precedence: AND binds before OR, so parentheses are needed
SELECT id, title, status, location FROM activity
 WHERE (status = 'pending' OR status = 'to_revise') AND location = 'in';

-- ===== Topic 8: Advanced SQL =====
-- S4. Equi-join (INNER JOIN): approval history with the activity and organization
SELECT o.acronym, a.title, ap.step_name, ap.action, DATE_FORMAT(ap.created_at, '%m/%d/%Y') AS decided_on
  FROM approval ap
  JOIN activity a ON a.id = ap.activity_id
  JOIN organization o ON o.id = a.org_id
 ORDER BY ap.created_at;

-- S5. Join through a weak entity: each organization's term per school year
SELECT t.school_year, o.acronym, t.status FROM org_term t JOIN organization o ON o.id = t.org_id ORDER BY t.school_year, o.acronym;

-- S6. Left outer join: every accredited organization, even with no activity yet
SELECT o.acronym, COUNT(a.id) AS activities
  FROM organization o LEFT JOIN activity a ON a.org_id = o.id
 WHERE o.status = 'accredited'
 GROUP BY o.id, o.acronym;

-- S7. Self join (unary relationship "reports to"), through the view v_officer_chart
SELECT acronym, full_name, position, IFNULL(reports_to_name, '(top leader)') AS reports_to
  FROM v_officer_chart WHERE rank_no <= 2 ORDER BY acronym, rank_no;

-- S8. Noncorrelated subquery (IN): organizations that have at least one approved activity
SELECT acronym FROM organization
 WHERE id IN (SELECT org_id FROM activity WHERE status = 'approved');

-- S9. Correlated subquery: each activity with how many approval decisions it has
SELECT a.title, (SELECT COUNT(*) FROM approval ap WHERE ap.activity_id = a.id) AS decisions FROM activity a;

-- S10. NOT EXISTS: accredited organizations that have never proposed an activity
SELECT o.acronym FROM organization o
 WHERE o.status = 'accredited' AND NOT EXISTS (SELECT 1 FROM activity a WHERE a.org_id = o.id);

-- S11. ALL: the organization(s) with the most members
SELECT o.acronym, COUNT(*) AS members FROM organization o JOIN organization_member m ON m.org_id = o.id AND m.is_active
 GROUP BY o.id, o.acronym
HAVING COUNT(*) >= ALL (SELECT COUNT(*) FROM organization_member WHERE is_active GROUP BY org_id);

-- S12. Derived table: average active members per organization type
SELECT org_type, ROUND(AVG(members), 1) AS avg_members
  FROM (SELECT o.org_type, COUNT(m.id) AS members
          FROM organization o LEFT JOIN organization_member m ON m.org_id = o.id AND m.is_active
         GROUP BY o.id, o.org_type) per_org
 GROUP BY org_type;

-- S13. UNION: one feed of "things waiting for OSA" from two tables
SELECT 'activity' AS kind, title AS item, DATE_FORMAT(created_at, '%m/%d/%Y') AS since FROM activity WHERE status = 'pending'
UNION ALL
SELECT 'document', requirement_name, DATE_FORMAT(created_at, '%m/%d/%Y') FROM submission WHERE status = 'to_review';

-- S14. CASE: show the paper status the way the office says it
SELECT requirement_name,
       CASE status WHEN 'to_review' THEN 'To Review' WHEN 'to_revise' THEN 'To Revise' ELSE 'Approved' END AS paper_status,
       CASE WHEN status = 'approved' THEN 'done' ELSE 'needs action' END AS for_osa
  FROM submission ORDER BY FIELD(status, 'to_review', 'to_revise', 'approved'), id LIMIT 8;

-- S15. CTE (WITH): members per organization, then only the above-average ones
WITH per_org AS (SELECT org_id, COUNT(*) AS n FROM organization_member WHERE is_active GROUP BY org_id)
SELECT o.acronym, p.n FROM per_org p JOIN organization o ON o.id = p.org_id
 WHERE p.n > (SELECT AVG(n) FROM per_org);

-- S16. Analytic functions RANK and DENSE_RANK, through the view v_org_activity_rank
SELECT acronym, org_type, approved_activities, overall_rank, rank_in_type FROM v_org_activity_rank ORDER BY overall_rank, acronym;

-- S17. ROW_NUMBER: the approval route in order (the same technique fn_can_route uses)
SELECT ROW_NUMBER() OVER (ORDER BY s.step_no) - 1 AS step_index, s.name, r.name AS owner_role
  FROM routing_step s LEFT JOIN admin_role r ON r.id = s.admin_role_id;

-- S18. GROUP BY ... WITH ROLLUP: active members per organization type and organization, with subtotals and a grand total
SELECT IFNULL(o.org_type, 'ALL TYPES') AS org_type, IFNULL(o.acronym, '(subtotal)') AS org, COUNT(m.id) AS members
  FROM organization o JOIN organization_member m ON m.org_id = o.id AND m.is_active
 GROUP BY o.org_type, o.acronym WITH ROLLUP;

-- S19. Dynamic view WITH CHECK OPTION: a change that would push a row out of the view is refused
START TRANSACTION;
UPDATE v_accredited_organization SET status = 'pending' WHERE id = 1;   -- expected: ERROR 1369 CHECK OPTION failed
ROLLBACK;

-- S20. User-defined functions (SQL/PSM)
SELECT a.id, a.title, fn_can_route(a.id, 1, 0) AS staff_may_act, fn_missing_documents(a.id) AS missing_documents FROM activity a;

-- S21. Stored procedure guarding a rule: rejecting without a reason is refused and nothing changes
CALL sp_decide_activity((SELECT MIN(id) FROM activity WHERE status = 'pending'), 'reject', '', 'showcase', 1, 1);  -- expected: ERROR 5400

-- S22. Trigger guarding the audit trail: approval history cannot be changed
START TRANSACTION;
INSERT INTO approval (activity_id, step_name, action, actor) VALUES ((SELECT MIN(id) FROM activity), 'Showcase step', 'approved', 'showcase');
UPDATE approval SET reason = 'edited' WHERE id = LAST_INSERT_ID();   -- expected: ERROR 5403
ROLLBACK;

-- S23. Trigger R11: an organization that is not accredited cannot propose an activity
START TRANSACTION;
INSERT INTO activity (org_id, title, activity_type, location, venue_name, start_date, end_date, created_by)
SELECT id, 'Showcase test', 'organization', 'in', 'Gym', CURDATE(), CURDATE(), NULL FROM organization WHERE status <> 'accredited' LIMIT 1;  -- expected: ERROR 5403
ROLLBACK;

-- ===== Topic 9: Databases in applications (transactions and concurrency) =====
-- S24. Pessimistic locking: the row is locked FOR UPDATE until COMMIT or ROLLBACK (what sp_decide_activity does)
START TRANSACTION;
SELECT id, status, step_index FROM activity WHERE id = (SELECT MIN(id) FROM (SELECT id FROM activity) x) FOR UPDATE;
ROLLBACK;

-- S25. Isolation level used by InnoDB
SELECT @@tx_isolation AS isolation_level;   -- REPEATABLE-READ on MariaDB 10.11

-- ===== Topic 10: Physical design and infrastructure =====
-- S26. Data dictionary / system catalog: tables, routines, triggers and views of this database
SELECT table_type, COUNT(*) AS objects FROM information_schema.tables WHERE table_schema = DATABASE() GROUP BY table_type;
SELECT routine_type, routine_name, security_type FROM information_schema.routines WHERE routine_schema = DATABASE() ORDER BY routine_type, routine_name;
-- (run as the admin login to see triggers: osa_app has no TRIGGER privilege, so this list is empty for it, which is least privilege at work)
SELECT trigger_name, action_timing, event_manipulation, event_object_table FROM information_schema.triggers WHERE trigger_schema = DATABASE() ORDER BY event_object_table, trigger_name;

-- S27. Indexes and query optimization: the optimizer uses ix_activity_status for this report filter
EXPLAIN SELECT id, title FROM activity WHERE status = 'pending' ORDER BY start_date;

-- S28. Relational division with a double NOT EXISTS: organizations that have an approved copy of EVERY re-accreditation requirement
SELECT o.acronym FROM organization o
 WHERE NOT EXISTS (SELECT 1 FROM requirement r
                    WHERE r.category = 'accreditation_renew'
                      AND NOT EXISTS (SELECT 1 FROM submission s
                                       WHERE s.org_id = o.id AND s.requirement_name = r.name AND s.status = 'approved'));
