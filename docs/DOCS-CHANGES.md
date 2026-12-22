# Docs ↔ database alignment, 12/21/2026

Source of truth: the PC copy of the portal (`FDS - OSA\Portal`), which is ahead of GitHub (uncommitted migrations 019 and 020, BUSINESS-RULES.md). Nothing was pushed or committed.

## Direction chosen

The portal is a working, tested system with 34 tables; the PDFs described an earlier 9-table design that was never built. So the **documents were rewritten to match the database**. Where the documents promised a rule the database didn't enforce and the rule was cheap and safe to add, **the code was changed to match the documents** (migration 021). Rules that need an OSA decision first stay in the docs, marked (planned) or (to confirm).

## Code changes (PC folder only, not on GitHub)

| File | Change | Doc rule |
|---|---|---|
| `database/migrations/021_documented_rules.sql` (new) | `CHECK chk_org_type` (academic, cultural, sports, civic, religious) | Analyst DB-08 |
| | `CHECK chk_report_participants` (≥ 0) | Analyst DB-07 |
| | Trigger `trg_activity_accredited`: only accredited orgs can propose activities (R11) | Analyst AP-01 |
| | Indexes `ix_activity_org_start`, `ix_activity_status`, `ix_member_student`, `ix_change_log_target` | DBA Table 8 |
| `server/index.js` | Friendly 400/403 messages for the three rules above | same |
| `server/check.js` | 3 new checks for the rules | |
| `BUSINESS-RULES.md` | R11 to R13 and the new indexes | |

Tested on a fresh MariaDB: all 21 migrations apply, 021 rolls down and up again, `npm test` passes (including the 3 new checks), check-security, check-features, check-help, check-terms and check-hash pass. `check-posts.js` fails with "5 !== 2" both with and without these changes: it expects 2 seeded posts but the seed now makes 5 (pre-existing, not touched).

To apply on the PC: `npm run migrate` (adds 021).

## Document changes

### All three
- MySQL 8 → MariaDB (XAMPP); 9 tables → 14 core tables (+20 supporting, 34 total); real table and column names everywhere; revision note dated 12/21/2026.

### Data Analyst
- Org chart: added SWDU Unit Head (endorses) and VCSAS (final approval); adviser signs paper but isn't a system user.
- To-be process rewritten to the real flow (OSA creates leader account; To Review / To Revise / Approved; 3-step routing).
- 3.3 data requirements rewritten from the real tables. `budget`, `college`, `date_recognized` dropped (not in the DB).
- Business rules now say where each is enforced. DB-02/03/04 reworded to what the DB does. AP-02 endorsement is by SWDU (not the adviser). AP-05: officers edit only while To Revise. AP-04 (overdue block) and AP-07 (month lock) marked **planned**. Added AP-08 (reason/documents) and AP-09 (append-only history).
- SQL Q1 to Q5 rewritten for the real schema and run on the seeded DB.
- Report B is now per organization type (the DB has no college field); "Returned" → accreditation statuses.

### Data Designer
- New EER diagram and relational schema figure (14 core tables) and architecture figure (React + Node/Express + MariaDB).
- Mapping decisions explained: report merged into `activity`; document = `file` + `submission`; accounts split into `admin` and `organization_member` sign-in; `school_year` table; `approval` history; configurable `routing_step`.
- Normalization keeps 3NF and lists 4 deliberate exceptions honestly (JSON perms, `organization.status` copy, name snapshots, student details per org).
- Data dictionary regenerated from `information_schema`; listings are the real migration SQL.
- Validation items: adviser count, report deadline, optional shared `student` table.

### Data Administrator
- BR-D rule IDs → R1 to R13; audit_log → change_log + approval.
- RBAC matrix rebuilt from the real default roles (Org member, President, Staff, SWDU, VCSAS, Director).
- Enforcement section: replaced the officer view / @app_student_id design (never built) with what exists: route permissions, session org filter, `osa_app` least-privilege login, `sp_decide_activity` + `fn_can_route`, append-only triggers.
- 2FA and login lockout marked **planned** (the portal doesn't have them); auto-deactivation at term end → manual at school-year end.
- Index table lists real indexes; backup includes `uploads/`; perf-log dates in MM/DD/YYYY.

## Housekeeping
A `git status` I ran left `.git/index.lock`; I renamed it to `.git/stale-index-lock-claude-12-21` so git keeps working. You can delete that file.

## Round 2 (12/21/2026): aligned with the CS214 lessons 1 to 10

### Code (tested on MariaDB 10.11; `npm test` passes)
- `database/migrations/022_lesson_views.sql` (new): `v_accredited_organization` (updatable view WITH CASCADED CHECK OPTION, rule R14), `v_officer_chart` (self join + outer join), `v_org_activity_rank` (derived table + RANK / DENSE_RANK). Rolls down and up cleanly.
- `database/showcase/lesson_showcase.sql` (new): 28 queries, one per lesson topic (joins, subqueries, EXISTS, ALL, derived table, UNION, CASE, CTE, RANK, ROLLUP, CHECK OPTION, functions, procedure, triggers, FOR UPDATE, data dictionary, EXPLAIN, division). Changes no data; 4 statements fail on purpose to show rules firing. Output saved as `lesson_showcase_output.txt`.
- `BUSINESS-RULES.md`: added R14, a Views table, and how to run the showcase.

### Documents
- **Group-6_Lesson_Alignment.docx (new, for the presentation):** lesson-by-lesson table; three-schema figure; EER specialization of accounts (total, disjoint, discriminator a/m) and entity clusters; R1 to R14 mapped to Analyst rules and to the technique; relational algebra, TRC and DRC for Q1, Q3, Q4, Q5, S10, S28 and integrity constraints; routines/triggers/views inventory with listings; showcase list and sample outputs; ACID, locking, deadlock, why no versioning; physical design, security features, backup/journal/checkpoint/recovery, SOX-style controls, cloud; a demo order.
- Data Designer: migrations 001 to 022; new paragraph on the three-schema architecture and the views.
- Data Administrator: R1 to R14; enforcement now covers row locking (no lost updates) and the CHECK OPTION view; nightly dump is `mariadb-dump --single-transaction` (hot backup).
- Correction: the database has **7** triggers (not 8 as I said in chat): 4 from 020, 2 from 001, 1 from 021.
