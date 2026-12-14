-- migrate:up
-- School years (A.Y., August to July). OSA marks one as current and decides when orgs may start re-accreditation for a year.
CREATE TABLE school_year (
  id            CHAR(9)  PRIMARY KEY,                 -- '2026-2027'
  starts_on     DATE     NOT NULL,
  ends_on       DATE     NOT NULL,
  is_current    BOOLEAN  NOT NULL DEFAULT FALSE,
  renewal_open  BOOLEAN  NOT NULL DEFAULT FALSE,     -- orgs may start re-accreditation for this year
  CHECK (ends_on > starts_on)
);

-- One accreditation record per org per school year (FDS org_term). track picks the checklist:
-- 'new' = Accreditation (new organization), 'renew' = Re-accreditation (old organization).
CREATE TABLE org_term (
  id           INT AUTO_INCREMENT PRIMARY KEY,
  org_id       INT      NOT NULL,
  school_year  CHAR(9)  NOT NULL,
  track        ENUM('new','renew') NOT NULL,
  status       ENUM('pending','accredited','inactive') NOT NULL DEFAULT 'pending',
  created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (org_id, school_year),
  FOREIGN KEY (org_id) REFERENCES organization(id),
  FOREIGN KEY (school_year) REFERENCES school_year(id)
);

-- Accreditation files belong to a term; activity files keep using activity_id.
ALTER TABLE submission ADD COLUMN term_id INT NULL AFTER org_id, ADD CONSTRAINT submission_term_fk FOREIGN KEY (term_id) REFERENCES org_term(id);

-- Existing data: the school year we are in now, one term per org (accredited orgs renew, the rest are new),
-- and their accreditation files moved into that term.
INSERT INTO school_year (id, starts_on, ends_on, is_current)
SELECT CONCAT(y, '-', y + 1), CONCAT(y, '-08-01'), CONCAT(y + 1, '-07-31'), TRUE
FROM (SELECT IF(MONTH(CURDATE()) >= 8, YEAR(CURDATE()), YEAR(CURDATE()) - 1) y) t;

INSERT INTO org_term (org_id, school_year, track, status)
SELECT o.id, y.id, IF(o.status = 'accredited', 'renew', 'new'), o.status FROM organization o JOIN school_year y ON y.is_current;

UPDATE submission s
  JOIN org_term t ON t.org_id = s.org_id
  JOIN school_year y ON y.id = t.school_year AND y.is_current
SET s.term_id = t.id
WHERE s.activity_id IS NULL AND s.requirement_name IN (SELECT name FROM requirement WHERE category IN ('accreditation_new', 'accreditation_renew'));

-- migrate:down
ALTER TABLE submission DROP FOREIGN KEY submission_term_fk;
ALTER TABLE submission DROP COLUMN term_id;
DROP TABLE org_term;
DROP TABLE school_year;
