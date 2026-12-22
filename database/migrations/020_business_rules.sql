-- 020: business rules enforced in the database, so no client can skip them.
--   fn_can_route          who may act on an activity's current approval step
--   fn_missing_documents  required documents that are not approved yet (CTE)
--   sp_decide_activity    approve / return for revision / reject, one transaction
--   sp_revert_activity    send an activity back to an earlier step, one transaction
--   trg_*                 integrity rules on activity, approval and organization_member
--   v_submission_detail   one row per submitted file, with its organization, activity and member
-- Errors use SIGNAL with a custom code the server turns into an HTTP status:
--   5400 bad request, 5401 required documents missing, 5403 not allowed, 5404 not found.
-- All routines run SQL SECURITY INVOKER: they use the caller's (least-privilege) rights, not the creator's.
-- migrate:up

CREATE FUNCTION fn_can_route(p_activity_id INT, p_role_id INT, p_is_system TINYINT)
RETURNS TINYINT
READS SQL DATA SQL SECURITY INVOKER
COMMENT 'Rule R1: 1 if the person may act on the activity''s current approval step. The activity must be pending, and the step must belong to the person''s role (or to nobody), unless the person has the system role.'
BEGIN
  DECLARE v_ok TINYINT DEFAULT 0;
  -- ROW_NUMBER numbers the routing steps 0,1,2... in step_no order; activity.step_index is that position
  SELECT COUNT(*) > 0 INTO v_ok
    FROM activity a
    JOIN (SELECT admin_role_id, ROW_NUMBER() OVER (ORDER BY step_no) - 1 AS pos FROM routing_step) s ON s.pos = a.step_index
   WHERE a.id = p_activity_id AND a.status = 'pending'
     AND (p_is_system OR s.admin_role_id IS NULL OR s.admin_role_id = p_role_id);
  RETURN v_ok;
END;

CREATE FUNCTION fn_missing_documents(p_activity_id INT)
RETURNS VARCHAR(600)
READS SQL DATA SQL SECURITY INVOKER
COMMENT 'Rule R2: comma-separated names of the required documents that have no approved submission yet; empty when all are approved. In-campus activities need the in-campus list. Outside-campus ones need the organization list, plus the participant list for every participant who submitted anything.'
BEGIN
  DECLARE v_loc VARCHAR(3);
  DECLARE v_missing VARCHAR(600);
  SELECT location INTO v_loc FROM activity WHERE id = p_activity_id;
  WITH participants AS (
    SELECT DISTINCT member_id FROM submission WHERE activity_id = p_activity_id AND member_id IS NOT NULL
  ), needed AS (
    SELECT r.name, NULL AS member_id FROM requirement r
     WHERE r.category = IF(v_loc = 'in', 'activity_in', 'activity_out_org')
    UNION ALL
    SELECT r.name, p.member_id FROM requirement r CROSS JOIN participants p
     WHERE v_loc = 'out' AND r.category = 'activity_out_individual'
  )
  SELECT GROUP_CONCAT(DISTINCT n.name ORDER BY n.name SEPARATOR ', ') INTO v_missing
    FROM needed n
   WHERE NOT EXISTS (SELECT 1 FROM submission s
                      WHERE s.activity_id = p_activity_id AND s.requirement_name = n.name
                        AND s.member_id <=> n.member_id AND s.status = 'approved');
  RETURN IFNULL(v_missing, '');
END;

CREATE PROCEDURE sp_decide_activity(IN p_activity_id INT, IN p_action VARCHAR(10), IN p_reason VARCHAR(500),
                                    IN p_actor VARCHAR(100), IN p_role_id INT, IN p_is_system TINYINT)
SQL SECURITY INVOKER
COMMENT 'Rules R1-R4: the current approval step approves, returns for revision, or rejects an activity. Checks the person may act (R1), a rejection has a reason (R3), approval needs every required document approved (R2), moves to the next step, publishes at the publishing step (or at the end when no step publishes), and records the decision (R4). All or nothing: one transaction with the activity row locked. Returns org_id, title, step_name.'
BEGIN
  DECLARE v_org_id INT; DECLARE v_title VARCHAR(150);
  DECLARE v_status VARCHAR(10); DECLARE v_index INT;
  DECLARE v_step VARCHAR(80); DECLARE v_publishes TINYINT; DECLARE v_total INT; DECLARE v_next INT; DECLARE v_msg VARCHAR(700);
  DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;

  START TRANSACTION;
  SELECT org_id, title, status, step_index INTO v_org_id, v_title, v_status, v_index
    FROM activity WHERE id = p_activity_id FOR UPDATE;          -- lock: two reviewers cannot decide at once
  IF v_status IS NULL THEN SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 5404, MESSAGE_TEXT = 'Not found'; END IF;
  IF p_action NOT IN ('approve', 'revise', 'reject') THEN SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 5400, MESSAGE_TEXT = 'Unknown action'; END IF;
  IF fn_can_route(p_activity_id, p_role_id, p_is_system) = 0 THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 5403, MESSAGE_TEXT = 'This step is not yours to act on';
  END IF;
  IF p_action = 'reject' AND (p_reason IS NULL OR TRIM(p_reason) = '') THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 5400, MESSAGE_TEXT = 'A reason is required to reject';
  END IF;

  SELECT name, publishes INTO v_step, v_publishes
    FROM (SELECT name, publishes, ROW_NUMBER() OVER (ORDER BY step_no) - 1 AS pos FROM routing_step) s WHERE pos = v_index;
  SELECT COUNT(*) INTO v_total FROM routing_step;

  IF p_action = 'approve' THEN
    SET v_msg = fn_missing_documents(p_activity_id);
    IF v_msg <> '' THEN
      SET v_msg = CONCAT('Approve the required documents first: ', v_msg);
      SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 5401, MESSAGE_TEXT = v_msg;
    END IF;
    SET v_next = v_index + 1;
    UPDATE activity
       SET step_index = v_next,
           status = IF(v_next >= v_total, 'approved', 'pending'),
           published_at = IF(v_publishes OR (v_next = v_total AND NOT EXISTS (SELECT 1 FROM routing_step WHERE publishes)), NOW(), published_at)
     WHERE id = p_activity_id;
  ELSE
    UPDATE activity SET status = IF(p_action = 'reject', 'rejected', 'to_revise'), reject_reason = NULLIF(p_reason, ''), published_at = NULL
     WHERE id = p_activity_id;
  END IF;

  INSERT INTO approval (activity_id, step_name, action, actor, reason)
  VALUES (p_activity_id, v_step, CASE p_action WHEN 'approve' THEN 'approved' WHEN 'revise' THEN 'to_revise' ELSE 'rejected' END, p_actor, NULLIF(p_reason, ''));
  COMMIT;
  SELECT v_org_id AS org_id, v_title AS title, v_step AS step_name;
END;

CREATE PROCEDURE sp_revert_activity(IN p_activity_id INT, IN p_to_step INT, IN p_reason VARCHAR(500),
                                    IN p_actor VARCHAR(100), IN p_role_id INT, IN p_is_system TINYINT)
SQL SECURITY INVOKER
COMMENT 'Rule R5: send an activity back to a step it already passed. Only the role that owns that step (or the system role) may do it. The activity becomes pending again, is unpublished, and the history records "reverted". One transaction. Returns org_id, title, step_name.'
BEGIN
  DECLARE v_org_id INT; DECLARE v_title VARCHAR(150); DECLARE v_index INT;
  DECLARE v_step VARCHAR(80); DECLARE v_role INT; DECLARE v_found TINYINT DEFAULT 0;
  DECLARE EXIT HANDLER FOR SQLEXCEPTION BEGIN ROLLBACK; RESIGNAL; END;

  START TRANSACTION;
  SELECT org_id, title, step_index INTO v_org_id, v_title, v_index FROM activity WHERE id = p_activity_id FOR UPDATE;
  IF v_title IS NULL THEN SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 5404, MESSAGE_TEXT = 'Not found'; END IF;
  SELECT COUNT(*), MAX(name), MAX(admin_role_id) INTO v_found, v_step, v_role
    FROM (SELECT name, admin_role_id, ROW_NUMBER() OVER (ORDER BY step_no) - 1 AS pos FROM routing_step) s WHERE pos = p_to_step;
  IF v_found = 0 OR p_to_step >= v_index THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 5400, MESSAGE_TEXT = 'Pick a step that is already done';
  END IF;
  IF NOT (p_is_system OR v_role IS NULL OR v_role = p_role_id) THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 5403, MESSAGE_TEXT = 'Only the role for this step can revert it';
  END IF;
  UPDATE activity SET step_index = p_to_step, status = 'pending', reject_reason = NULL, published_at = NULL WHERE id = p_activity_id;
  INSERT INTO approval (activity_id, step_name, action, actor, reason) VALUES (p_activity_id, v_step, 'reverted', p_actor, NULLIF(p_reason, ''));
  COMMIT;
  SELECT v_org_id AS org_id, v_title AS title, v_step AS step_name;
END;

CREATE TRIGGER trg_activity_step_range BEFORE UPDATE ON activity FOR EACH ROW
BEGIN
  -- Rule R6: an activity can never sit on a step that is not in the approval route (0 = first step, count = finished)
  IF NEW.step_index <> OLD.step_index AND (NEW.step_index < 0 OR NEW.step_index > (SELECT COUNT(*) FROM routing_step)) THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 5400, MESSAGE_TEXT = 'That step is not in the approval route';
  END IF;
END;

CREATE TRIGGER trg_approval_no_update BEFORE UPDATE ON approval FOR EACH ROW
BEGIN
  -- Rule R4: the approval history is an audit trail. Rows are added, never changed.
  SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 5403, MESSAGE_TEXT = 'Approval history cannot be changed';
END;

CREATE TRIGGER trg_approval_no_delete BEFORE DELETE ON approval FOR EACH ROW
BEGIN
  -- Rule R4 (continued): and never removed.
  SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 5403, MESSAGE_TEXT = 'Approval history cannot be deleted';
END;

CREATE TRIGGER trg_member_keep_leader BEFORE UPDATE ON organization_member FOR EACH ROW
BEGIN
  -- Rule R7: the top leader (the member holding the organization's system role) cannot be deactivated
  IF OLD.is_active AND NOT NEW.is_active AND EXISTS (SELECT 1 FROM org_role r WHERE r.id = OLD.role_id AND r.is_system) THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 5403, MESSAGE_TEXT = 'The top leader cannot be removed';
  END IF;
END;

CREATE SQL SECURITY INVOKER VIEW v_submission_detail AS
SELECT s.id, s.org_id, s.term_id,
       COALESCE(t.school_year, (SELECT y.id FROM school_year y WHERE a.start_date BETWEEN y.starts_on AND y.ends_on)) AS school_year,
       s.requirement_name, s.activity_id, s.member_id, s.file_id, s.status, s.remarks, s.submitted_by, s.reviewed_by,
       s.created_at, s.updated_at, f.original_name AS file_name, o.name AS org_name, a.title AS activity_title, m.full_name AS member_name
  FROM submission s
  JOIN file f ON f.id = s.file_id
  JOIN organization o ON o.id = s.org_id
  LEFT JOIN activity a ON a.id = s.activity_id
  LEFT JOIN organization_member m ON m.id = s.member_id
  LEFT JOIN org_term t ON t.id = s.term_id;

-- migrate:down
DROP VIEW IF EXISTS v_submission_detail;
DROP TRIGGER IF EXISTS trg_member_keep_leader;
DROP TRIGGER IF EXISTS trg_approval_no_delete;
DROP TRIGGER IF EXISTS trg_approval_no_update;
DROP TRIGGER IF EXISTS trg_activity_step_range;
DROP PROCEDURE IF EXISTS sp_revert_activity;
DROP PROCEDURE IF EXISTS sp_decide_activity;
DROP FUNCTION IF EXISTS fn_missing_documents;
DROP FUNCTION IF EXISTS fn_can_route;
