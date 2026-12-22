-- 021: rules and indexes from the FDS documentation that the schema did not enforce yet.
--   chk_org_type              organization type is one of the five documented types (Data Analyst DB-08)
--   chk_report_participants   the report's participant count is never negative (Data Analyst DB-07)
--   trg_activity_accredited   only an accredited organization can propose an activity (Data Analyst AP-01, rule R11)
--   ix_*                      indexes for the monthly report, the pending list, the PRISMS ID check and record history (DBA Table 8)
-- migrate:up
ALTER TABLE organization ADD CONSTRAINT chk_org_type CHECK (org_type IN ('academic', 'cultural', 'sports', 'civic', 'religious'));
ALTER TABLE activity ADD CONSTRAINT chk_report_participants CHECK (report_participants IS NULL OR report_participants >= 0);

CREATE TRIGGER trg_activity_accredited BEFORE INSERT ON activity FOR EACH ROW
BEGIN
  -- Rule R11: organization.status is the org's standing for the current school year (set from its org_term decision)
  IF NOT EXISTS (SELECT 1 FROM organization o WHERE o.id = NEW.org_id AND o.status = 'accredited') THEN
    SIGNAL SQLSTATE '45000' SET MYSQL_ERRNO = 5403, MESSAGE_TEXT = 'Only accredited organizations can propose activities';
  END IF;
END;

CREATE INDEX ix_activity_org_start  ON activity (org_id, start_date);              -- monthly accomplishment report
CREATE INDEX ix_activity_status     ON activity (status, start_date);             -- pending approvals list
CREATE INDEX ix_member_student      ON organization_member (student_id);          -- PRISMS ID match, officers in several orgs
CREATE INDEX ix_change_log_target   ON change_log (target_type, target_id, created_at); -- history of one record

-- migrate:down
DROP INDEX ix_change_log_target ON change_log;
DROP INDEX ix_member_student ON organization_member;
DROP INDEX ix_activity_status ON activity;
-- activity's org_id foreign key may be using ix_activity_org_start as its index: give it its own first
ALTER TABLE activity ADD INDEX IF NOT EXISTS ix_activity_org (org_id), DROP INDEX ix_activity_org_start;
DROP TRIGGER IF EXISTS trg_activity_accredited;
ALTER TABLE activity DROP CONSTRAINT chk_report_participants;
ALTER TABLE organization DROP CONSTRAINT chk_org_type;
