# OSA Org Portal: business rules and where they are enforced

Database: MariaDB `osa_portal`. Routines, triggers and the view are created by `database/migrations/020_business_rules.sql`; rules R11 to R13 and the report indexes by `021_documented_rules.sql`; rule R14 and the lesson views by `022_lesson_views.sql` and `023_public_org_view.sql`. The table `member` is now `organization_member` (migration `019_organization_member.sql`).
Each routine carries a `COMMENT` that states its purpose. See it with `SHOW FUNCTION STATUS` / `SHOW PROCEDURE STATUS`, or `SHOW CREATE PROCEDURE sp_decide_activity`.

## Rules in the database (stored routines, triggers, view)

| # | Rule | Enforced by | Kind | Called from |
|---|------|-------------|------|-------------|
| R1 | Only the role that owns the activity's current approval step (or the system role) can act on it, and only while it is pending. | `fn_can_route(activity, role, is_system)` | function (window function `ROW_NUMBER`) | `sp_decide_activity` |
| R2 | An activity cannot be approved until every required document is approved. Outside campus this includes the participant documents of each participant. | `fn_missing_documents(activity)` | function (CTE, `UNION ALL`, `NOT EXISTS`) | `sp_decide_activity` |
| R3 | A rejection needs a reason. | `sp_decide_activity` (plus `CHECK` on `activity`, migration 001) | procedure | `server/index.js` route `POST /admin/activities/:id/decide` |
| R4 | Every decision moves the activity on, publishes it at the publishing step, and writes the approval history. All or nothing (one transaction, row lock). The history can never be edited or deleted. | `sp_decide_activity`, triggers `trg_approval_no_update`, `trg_approval_no_delete` | procedure + triggers | same route |
| R5 | An approval can be undone only back to a step already passed, only by the role that owns that step. The activity is unpublished and the history records "reverted". | `sp_revert_activity` | procedure | `POST /admin/activities/:id/revert` |
| R6 | An activity can never sit on a step outside the approval route. | `trg_activity_step_range` | trigger | any `UPDATE activity` |
| R7 | The top leader of an organization cannot be deactivated. | `trg_member_keep_leader` (also checked in the API for a friendly message) | trigger | any `UPDATE organization_member` |
| R8 | End date is not before start date. A rejected activity has a reason. | `CHECK` constraints on `activity` (migration 001) | constraint | any write |
| R9 | A submitted paper lists its file, organization, activity, participant and school year in one place. | view `v_submission_detail` (joins + subquery) | view | `submissionsWhere()` in `server/index.js` |
| R10 | The change log cannot be edited or deleted. | triggers `change_log_no_update`, `change_log_no_delete` | trigger | any write |
| R11 | Only an accredited organization can propose an activity (Data Analyst AP-01). | `trg_activity_accredited` (also checked in the API for a friendly message) | trigger | any `INSERT INTO activity` |
| R12 | The organization type is academic, cultural, sports, civic or religious (Data Analyst DB-08). | `CHECK chk_org_type` on `organization` | constraint | any write |
| R13 | An accomplishment report's participant count is never negative (Data Analyst DB-07). | `CHECK chk_report_participants` on `activity` (also checked in the API) | constraint | any write |
| R14 | Only accredited organizations are shown to the public, and a change made through that list cannot make an organization unaccredited. | view `v_accredited_organization` ... `WITH CASCADED CHECK OPTION` (022, columns widened in 023) | view | public directory, public organization page, link previews (`server/index.js`, `server/seo.js`), follow check (`server/follows.js`) |

Error codes used by the routines and triggers (`SIGNAL ... MYSQL_ERRNO`): 5400 bad request, 5401 documents missing, 5403 not allowed, 5404 not found. `callRule()` in `server/index.js` turns them into HTTP 400 / 400 / 403 / 404 with the same messages as before.

## Indexes for reports (migration 021, Data Administrator Table 8)

| Index | Columns | Used by |
|-------|---------|---------|
| `ix_activity_org_start` | `activity (org_id, start_date)` | monthly accomplishment report, activities per organization |
| `ix_activity_status` | `activity (status, start_date)` | pending approvals list |
| `ix_member_student` | `organization_member (student_id)` | monthly PRISMS ID match, officers in more than one organization |
| `ix_change_log_target` | `change_log (target_type, target_id, created_at)` | history of one record |

## Views (migrations 020 and 022)

| View | Lesson technique | Shows |
|------|------------------|-------|
| `v_submission_detail` | inner and left outer joins, scalar subquery | one row per submitted file with its organization, activity and member |
| `v_accredited_organization` | updatable view `WITH CASCADED CHECK OPTION` | accredited organizations only (R14); every public page reads organizations through it |
| `v_officer_chart` | self join (unary "reports to") and left outer join | each active member and the officer they report to |
| `v_org_activity_rank` | derived table, `RANK()` and `DENSE_RANK()` | approved activities and participants per accredited organization, ranked overall and within its type |

## Rules in the server code (kept in JavaScript on purpose)

| Rule | Where |
|------|-------|
| Who may use each feature (permission check) | `can()` and `need()` in `server/index.js`; permission lists in `shared/perms.js` |
| Password strength and bcrypt (cost 12) | `shared/password.js`, `server/db.js` |
| Uploads: allowed types, size, real file bytes | `shared/files.js`, `checkBytes()` in `server/index.js` |
| Only accredited organizations are public; follow rules | `server/index.js`, `server/follows.js` |
| School years and re-accreditation (only orgs accredited earlier may renew) | `server/terms.js` |
| Post moderation rules, reports, appeals | `server/moderation.js` |
| Which steps a person can act on in the list screens (display only) | `canRoute()` in `server/index.js`. The decision itself is always re-checked by `fn_can_route`. |

## Security

- The app connects as `osa_app` with `SELECT, INSERT, UPDATE, DELETE, EXECUTE` only. It cannot create or drop anything.
- Routines are `SQL SECURITY INVOKER`: they run with the app user's rights, not the creator's.
- All queries are parameterized. Credentials are in `.env` only.

## Test

- `npm test` (`server/check.js`) covers R1 to R5 and R11 to R13: step skipping is refused, approval is blocked without documents, reject needs a reason, notifications, public listing.
- `npm run check:all` runs every check script (check, check-posts, check-terms, check-security, check-features, check-help, check-hash), each on a freshly rebuilt scratch database. All 7 pass (12/22/2026).

## Show the actual database

```sql
SHOW TABLES;                                         -- 34 tables, including organization_member
SHOW FUNCTION STATUS WHERE Db = 'osa_portal';        -- fn_can_route, fn_missing_documents
SHOW PROCEDURE STATUS WHERE Db = 'osa_portal';       -- sp_decide_activity, sp_revert_activity
SHOW TRIGGERS;                                       -- trg_*, change_log_no_*
SHOW CREATE PROCEDURE sp_decide_activity;
SELECT fn_missing_documents(4);                      -- documents still missing for activity 4
SHOW FULL TABLES WHERE Table_type = 'VIEW';          -- the 4 views
```

`database/showcase/lesson_showcase.sql` runs one query for every SQL topic in CS214 Topics 7 to 10 (joins, subqueries, EXISTS, ALL, derived tables, UNION, CASE, CTE, RANK, ROLLUP, CHECK OPTION, functions, procedures, triggers, locking, the data dictionary and EXPLAIN). It changes nothing: writes run inside transactions that are rolled back, and the four expected errors (CHECK OPTION, 5400, 5403, 5403) show the rules firing.

```
mysql -t --force -u osa_app -p osa_portal < database/showcase/lesson_showcase.sql
```
