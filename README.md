# OSAOrgHub v2: OSA Student Org Portal

Rebuild of the OSA portal from `osa-portal-redesign.md`. The v1 prototype is archived in `../_archive/`.

- **Database:** MySQL / MariaDB (XAMPP), same as the v1 documentation. Database name `osa_portal` (v1's `osa_orgs` is not touched).
- **Server:** Node + Express (`server/index.js`). Serves the API and the web app on one port.
- **Web app:** React, Tailwind CSS, Motion, GSAP, Leaflet + OpenStreetMap (`src/`).

## Run it

1. Start MySQL in the XAMPP Control Panel.
2. Copy `.env.example` to `.env` and fill in the passwords. `.env` is git-ignored: credentials live there and nowhere else.
3. In this folder:

```
npm install
npm run db:user   # creates the app's DB login (DB_USER) with data-only rights
npm run db        # applies migrations, then seeds
npm run dev       # http://localhost:5173
```

For production: `npm run build`, then `npm start`.

## Database

The schema lives only in `database/migrations/`, one ordered file per change (`NNN_name.sql`), each with a `-- migrate:up` and a `-- migrate:down` section. Applied versions are recorded in the `schema_migrations` table. On an empty server `npm run migrate` creates the database and builds the full schema with no manual steps. Seeds (`server/seed.js`) are separate from migrations.

| Command | What it does |
| --- | --- |
| `npm run migrate` | Apply every pending migration |
| `npm run migrate:down` | Roll back the last applied migration |
| `node server/migrate.js down all` | Roll back every migration (empties the database) |
| `npm run migrate:status` | List applied and pending migrations |
| `npm run seed` | Insert default roles, accounts and sample data. Safe to re-run: rows are matched by natural key (unique constraints) and only inserted when missing, so row counts never change on a second run, and nothing an admin edited is overwritten |
| `npm run db` | `migrate` then `seed` |
| `npm run db:user` | Create or update the least-privilege app login from `DB_USER` / `DB_PASSWORD` |

New schema change: add the next numbered file (for example `003_add_x.sql`) with both sections, then run `npm run migrate`. Never edit a migration that has already been applied.

**Security**

- Two DB logins. The app connects as `DB_USER` (`SELECT, INSERT, UPDATE, DELETE` on `osa_portal` only, never `root`; the server refuses to start as root). Migrations use `DB_ADMIN_USER`.
- Passwords are hashed with scrypt (Node's built-in `crypto.scryptSync`, random 16-byte salt per password, constant-time compare). Plain-text passwords are never stored.
- Every query names its columns; no `SELECT *`. No API response includes a password hash.
- Personal Data Sheets, student IDs and member emails: in OSA only roles with "Personal Data Sheets" (`view.pds`) see them; in an org only roles with the member-list view, plus each member for their own PDS. Enforced on the server.
- All values go through `?` placeholders (mysql2 parameterized queries).

## Checks

Run these against a scratch database (they add test rows): set `DB_NAME=osa_scratch`, `npm run db`, start the server with `PORT=5181`, then:

- `set BASE=http://localhost:5181/api&& npm test`: 23 end-to-end rule checks.
- `set BASE=http://localhost:5181/api&& node server/check-posts.js`: posts API.
- `set BASE=http://localhost:5181&& node server/check-security.js`: no password hashes in any response; PDS access per role.
- `set BASE=http://localhost:5181&& node server/check-features.js`: follows, moderation (rules, reports, threshold, actions, appeals, restrictions), announcements (sanitizing, drafts, schedule, audience, edits), reset links, split logs.
- `node server/check-hash.js`: bcrypt hashing and old scrypt hashes still verifying (no database needed).

Use a freshly built scratch database for each run: `check-posts.js` counts the seeded posts.

## Accounts

Seeded accounts: `superadmin` (Super Admin, password `SEED_ADMIN_PASSWORD`), and `osa.director`, `swdu.head`, `vcsas`, `osa.staff`, `2023300101` (CS3 President), `2023300111` (KDT President), `2023300121` (Campus Faith Fellowship, pending) with `SEED_DEMO_PASSWORD`. Both passwords come from `.env`. Change the Super Admin password after first sign-in.

Nobody sees or sets another person's password. Creating an account, or resetting one, gives a one-time link (24 hours for resets, 72 for new accounts) that the person opens to choose their own password. Passwords are hashed with bcrypt; older scrypt hashes are upgraded at the next sign-in. Changing your own password signs out your other sessions.

## How the spec maps to the build

- **Accounts:** no self sign-up. OSA creates the org account (Organizations → Create organization account) and gets a one-time password plus a ready email draft to send to the student leader. The portal never sends email on its own.
- **Roles (both sides):** Discord-style. Custom names, a rank, view toggles per section and action toggles. Actions need their section's view. A role only manages roles ranked below it, and cannot grant permissions it does not have. The org leader role and the Super Admin role always keep full power.
- **Statuses:** files are To Review, To Revise or Approved. Dates show as MM/DD/YYYY.
- **Activities:** in campus uses a strict fuzzy venue search (saved value must match the list, or be marked Unlisted for OSA to verify and add with one click). Outside campus uses a map picker (Leaflet + OpenStreetMap, free; no Google key needed) that saves place name, address, coordinates and OSM place id.
- **Routing:** editable in Settings. The step marked "final OSA approval" publishes the event to the landing page. Rejecting needs a reason. The org is notified at every step and files the accomplishment report after the event.
- **Change logs:** every change is written to `change_log` (database triggers block edits and deletes).

## Known limits

- Sessions live in server memory (no login rate limit yet), so everyone signs in again after a server restart.
- Uploaded files are stored in `uploads/` on the server disk.
- OSA-held venues from the Venue Tracker are not seeded; add them in Settings → Venues.
