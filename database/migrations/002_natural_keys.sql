-- 002: unique natural keys, so seeding (or a double-submitted form) can never create duplicate rows.
-- Tables that already had one: admin_role.name, admin.username, organization.name, org_role(org_id, name),
-- member.username, venue.name, post_photo.stored_name, post_reaction(post_id, actor).
-- migrate:up
ALTER TABLE requirement  ADD CONSTRAINT uq_requirement   UNIQUE (category, name);
ALTER TABLE template     ADD CONSTRAINT uq_template      UNIQUE (title);
ALTER TABLE routing_step ADD CONSTRAINT uq_routing_step  UNIQUE (step_no);
ALTER TABLE member       ADD CONSTRAINT uq_member_student UNIQUE (org_id, student_id);
ALTER TABLE file         ADD CONSTRAINT uq_file_stored   UNIQUE (stored_name);

-- migrate:down
-- member's org_id foreign key may be using uq_member_student as its index: give it its own first
ALTER TABLE member       ADD INDEX IF NOT EXISTS ix_member_org (org_id), DROP INDEX uq_member_student;
ALTER TABLE file         DROP INDEX uq_file_stored;
ALTER TABLE routing_step DROP INDEX uq_routing_step;
ALTER TABLE template     DROP INDEX uq_template;
ALTER TABLE requirement  DROP INDEX uq_requirement;
