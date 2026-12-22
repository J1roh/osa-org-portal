// `npm run seed`: default roles, accounts and sample data. Safe to run any number of times:
// every row is looked up by its natural key first and only inserted when missing, so nothing is duplicated
// and nothing an admin changed (passwords, perms, routing) is overwritten. Run `npm run migrate` first.
// Runs as the app's own least-privilege DB user: seeding needs no schema rights.
import { copyFileSync, readFileSync, statSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { pool, q, one, hashPassword } from './db.js'
import { ADMIN_PERMS, ORG_PERMS, allPerms } from '../shared/perms.js'

// Seed passwords come from .env only, never from code.
const { SEED_ADMIN_PASSWORD, SEED_DEMO_PASSWORD } = process.env
if (!SEED_ADMIN_PASSWORD || !SEED_DEMO_PASSWORD) throw new Error('Set SEED_ADMIN_PASSWORD and SEED_DEMO_PASSWORD in .env first')

// Insert `key + extra` into `table` unless a row with `key` exists. Returns the row id either way.
// `extra` may be a function so costly values (hashes, copied files) are only made for new rows; `after(id)` runs only for new rows.
async function ensure(table, key, extra = {}, after) {
  const found = await one(`SELECT id FROM ${table} WHERE ${Object.keys(key).map((k) => `\`${k}\` <=> ?`).join(' AND ')}`, Object.values(key))
  if (found) return found.id
  const id = (await q(`INSERT INTO ${table} SET ?`, [{ ...key, ...(typeof extra === 'function' ? extra() : extra) }])).insertId
  if (after) await after(id)
  return id
}
const J = JSON.stringify, A = (...p) => J(p)
// Copy a demo image into uploads/ the same way an upload lands (random stored name)
const media = (name) => { const stored = randomBytes(16).toString('hex') + (name.match(/\.(mp4|webm)$/)?.[0] || '') // videos keep their extension, as uploads do
  copyFileSync(new URL(`./seed-media/${name}`, import.meta.url), new URL(`../uploads/${stored}`, import.meta.url)); return stored }

// `--bare` (reset-data.bat option 4): only the Super Admin role and the superadmin account, nothing else.
if (process.argv.includes('--bare')) {
  const role_id = await ensure('admin_role', { name: 'Super Admin' }, { rank_no: 0, perms: J(allPerms(ADMIN_PERMS)), is_system: true })
  await ensure('admin', { username: 'superadmin' }, () => ({ display_name: 'Super Admin', password_hash: hashPassword(SEED_ADMIN_PASSWORD), role_id }))
  await pool.end()
  console.log('Seed done (bare): only superadmin. Its password is SEED_ADMIN_PASSWORD in .env.')
  process.exit(0)
}

// Admin roles and accounts
const roles = {
  super: await ensure('admin_role', { name: 'Super Admin' }, { rank_no: 0, perms: J(allPerms(ADMIN_PERMS)), is_system: true }),
  director: await ensure('admin_role', { name: 'OSA Director' }, { rank_no: 1, perms: J(allPerms(ADMIN_PERMS)) }),
  swdu: await ensure('admin_role', { name: 'SWDU Unit Head' }, { badge: 'SWDU', rank_no: 2, perms: A('view.org_files', 'view.activities', 'view.orgs', 'view.logs', 'act.files_review', 'act.activities_route') }),
  vcsas: await ensure('admin_role', { name: 'VCSAS' }, { badge: 'VCSAS', rank_no: 2, perms: A('view.activities', 'view.orgs', 'view.logs', 'act.activities_route') }),
  staff: await ensure('admin_role', { name: 'Staff' }, { rank_no: 3, perms: A('view.org_files', 'view.activities', 'view.orgs', 'view.announcements', 'view.posts', 'act.files_review', 'act.announcements_post', 'act.posts_moderate') }),
  encoder: await ensure('admin_role', { name: 'Encoder' }, { rank_no: 4, perms: A('view.org_files', 'view.orgs') }),
}
await ensure('admin', { username: 'superadmin' }, () => ({ display_name: 'Super Admin', password_hash: hashPassword(SEED_ADMIN_PASSWORD), role_id: roles.super }))
for (const [username, display_name, role] of [
  ['osa.director', 'OSA Director', 'director'], ['swdu.head', 'SWDU Unit Head', 'swdu'],
  ['vcsas', 'VCSAS Office', 'vcsas'], ['osa.staff', 'OSA Staff', 'staff'],
]) await ensure('admin', { username }, () => ({ display_name, password_hash: hashPassword(SEED_DEMO_PASSWORD), role_id: roles[role] }))

// Approval routing (spec 7.3). Step 2 is the final OSA approval that publishes the event.
await ensure('routing_step', { step_no: 1 }, { name: 'SWDU Unit Head endorsement', admin_role_id: roles.swdu })
await ensure('routing_step', { step_no: 2 }, { name: 'OSA Director approval', admin_role_id: roles.director, publishes: true })
await ensure('routing_step', { step_no: 3 }, { name: 'VCSAS approval', admin_role_id: roles.vcsas })

// Requirement checklists
const reqs = {
  accreditation_renew: ['Application for Accreditation/Re-accreditation (FM-USTP-OSA-02)', 'Organizational Profile (FM-USTP-OSA-03)', 'Accomplishment Report (FM-USTP-OSA-04)', 'CBL', 'List of Officers, Members, and Adviser/s', 'Personal Data Sheets of Officers with 2x2 pictures', 'Photocopy of Passbook (COOP/Bank)', "Moderator's Report", "President's Report", 'Financial Statement Audited by the auditors', 'Work and Financial Plan (FM-USTP-OSA-14)', 'Report on trainings for the "Dark Green Project"', 'Evaluation of moderator, officers, and the organization', 'Letter of acceptance of the moderator'],
  accreditation_new: ['Application for Accreditation/Re-accreditation (FM-USTP-OSA-02)', 'Organizational Profile (FM-USTP-OSA-03)', 'Concept Paper', 'Application Letter', 'CBL', 'List of Officers, Members, and Adviser/s', 'Personal Data Sheets of Officers with 2x2 pictures', 'Photocopy of Passbook (COOP/Bank)', 'Work and Financial Plan (FM-USTP-OSA-14)', 'Letter of Acceptance of the moderator'],
  activity_in: ['SARF (Student Activity Request Form)', 'LIB (Line-Item Budget)', 'Program Design'],
  activity_out_org: ['SARF (Student Activity Request Form)', 'LIB (Line-Item Budget)', 'Program Design', 'Excuse Letter'],
  activity_out_individual: ['Insurance', 'Medical Certificate', "Parents' Consent", 'Notarized Waiver'],
}
for (const [category, names] of Object.entries(reqs))
  for (const [i, name] of names.entries()) await ensure('requirement', { category, name }, { sort_no: i })

// Venues (spec 7.4). OSA-held venues come from the Venue Tracker; admins add them in Settings.
for (const name of ['New Student Lounge (beside DRER)', 'Big Foot (Old Student Lounge)', 'College of Medicine (COM) AVR', 'Cafet Hall'])
  await ensure('venue', { name })

// Templates (spec 9)
for (const [i, [title, url]] of [
  ['OSA Templates (Drive folder)', 'https://drive.google.com/drive/u/0/folders/122Q_FdGMpAiuZXmZKgEdAFF519tycwzM'],
  ['Accreditation Files (Drive folder)', 'https://drive.google.com/drive/folders/1r4Jw4mWTn29QXulzkCT4-Y3iPxzwCKj4?usp=sharing'],
  ['SARF Template', 'https://docs.google.com/document/d/1e17gqnsceWC6q61Yhqm5sCdHmPMMiEG-/edit?usp=sharing'],
  ['LIB Template', 'https://docs.google.com/document/d/1o9V_CB25EamqNu1_zShun2GrGFZH6sOB44vbFR3Z1Ds/edit?usp=sharing'],
  ['Venue Tracker (calendar)', 'https://script.google.com/macros/s/AKfycbxTNJg8_kF1_QKQpTNtn2Ty9xcyB1uMbj2V87DWr4RgNRbKG7upTNS28gLaXXB9eN-TIw/exec?page=calendar'],
].entries()) await ensure('template', { title }, { url, sort_no: i })

// Moderation: starter AutoModerator rules (admins tune or switch them off) and the report threshold.
// Keyed by name, so an admin's edits are never overwritten.
const rule = (name, kind, config, severity, action) => ensure('moderation_rules', { name }, { kind, config: J(config), severity, action })
await rule('Banned words', 'words', { words: ['scam', 'nude', 'gago', 'putangina'], patterns: [] }, 'high', 'flag')
await rule('Too many links', 'links', { max: 3 }, 'medium', 'flag')
await rule('External links', 'external_links', { allow: ['ustp.edu.ph', 'facebook.com', 'fb.com', 'google.com', 'forms.gle', 'youtube.com'] }, 'low', 'flag')
await rule('Repeated post', 'repeat', { hours: 24 }, 'medium', 'flag')
await rule('New account', 'new_account', { days: 3 }, 'low', 'flag')
await rule('Posting too fast', 'rate', { minutes: 10, max: 5 }, 'medium', 'flag')
await q("INSERT IGNORE INTO app_setting (name, value) VALUES ('report_threshold', '3')")

// `node server/seed.js --empty` (reset-data.bat option 1): setup only, no sample organizations, posts or members.
if (process.argv.includes('--empty')) {
  await ensure('change_log', { actor: 'system', action: 'seed' }, { scope: 'admin', details: 'Default roles and accounts seeded' })
  await pool.end()
  console.log('Seed done (empty portal). Sign-in passwords are the SEED_* values in .env.')
  process.exit(0)
}

// Sample organizations, so the demo has something to show
async function org(name, acronym, org_type, status, [leaderName, leaderId]) {
  const id = await ensure('organization', { name }, { acronym, org_type, status, adviser: 'TBA', description: `${name} of USTP.`, mission: 'We run workshops, competitions and outreach programs for students in our field, and partner with other organizations on campus-wide events.', how_to_join: 'Watch for our membership drive at the start of each semester, or message us any time. Open to all USTP students.' })
  const leaderRole = await ensure('org_role', { org_id: id, name: 'President' }, { rank_no: 0, perms: J(allPerms(ORG_PERMS)), is_system: true })
  await ensure('org_role', { org_id: id, name: 'Secretary' }, { rank_no: 2, perms: A('view.files', 'view.activities', 'view.members', 'view.announcements', 'view.posts', 'act.files_submit', 'act.activities_manage', 'act.posts_write') })
  const memberRole = await ensure('org_role', { org_id: id, name: 'Organization member' }, { rank_no: 9, perms: A('view.activities', 'view.announcements', 'view.posts'), is_default: true })
  const lead = await ensure('organization_member', { username: leaderId }, () => ({ org_id: id, full_name: leaderName, student_id: leaderId, position: 'President', role_id: leaderRole, password_hash: hashPassword(SEED_DEMO_PASSWORD) }))
  await ensure('organization_member', { org_id: id, student_id: leaderId.slice(0, -1) + '9' }, { full_name: 'Sample Member', position: 'Organization member', role_id: memberRole, parent_id: lead })
  return { id, lead }
}
const css = await org('Computer Science Student Society', 'CS3', 'academic', 'accredited', ['Juan Dela Cruz', '2023300101'])
if (!(await one('SELECT logo_file FROM organization WHERE id = ?', [css.id])).logo_file)
  await q('UPDATE organization SET ? WHERE id = ?', [{ logo_file: media('cs3-logo.png'), banner_file: media('cs3-banner.png'), contact: 'cs3.cdo@ustp.edu.ph', socials: J({ facebook: 'https://www.facebook.com/cs3.ustpcdo', instagram: 'https://www.instagram.com/comsci.ustpcdo', youtube: 'https://www.youtube.com/@comsci.ustpcdo', website: 'https://www.ustp.edu.ph/cdeo/citc/bscs' }) }, css.id])
const kdt = await org('Kalambuan Dance Troupe', 'KDT', 'cultural', 'accredited', ['Maria Santos', '2023300111'])
const cff = await org('Campus Faith Fellowship', 'CFF', 'religious', 'pending', ['Pedro Reyes', '2023300121'])

// School years: migration 013 made the current one; add last year so the year picker has history.
// CS3 and KDT were accredited last year as new orgs and are re-accredited this year; CFF is new and pending.
const cur = (await one('SELECT id FROM school_year WHERE is_current')).id, y0 = +cur.slice(0, 4) - 1, last = `${y0}-${y0 + 1}`
await ensure('school_year', { id: last }, { starts_on: `${y0}-08-01`, ends_on: `${y0 + 1}-07-31` })
for (const o of [css, kdt]) {
  await ensure('org_term', { org_id: o.id, school_year: last }, { track: 'new', status: 'accredited' })
  await ensure('org_term', { org_id: o.id, school_year: cur }, { track: 'renew', status: 'accredited' })
}
await ensure('org_term', { org_id: cff.id, school_year: cur }, { track: 'new', status: 'pending' })

// Sample requirement files (seed-media/docs/<ACR>/, made from the OSA form layouts, each marked SAMPLE).
// `plan` gives each checklist item a status by position: a = approved, v = to revise, r = to review, - = not submitted yet.
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60)
const REMARKS = ['Missing signature of the adviser. Please re-upload the signed copy.', 'Use the latest FM-USTP-OSA form revision.', 'Page 2 is cut off in the scan.']
async function seedFiles(o, acr, plan) {
  const term = await one('SELECT id, track FROM org_term WHERE org_id = ? AND school_year = ?', [o.id, cur])
  const reqs = await q('SELECT name FROM requirement WHERE category = ? ORDER BY sort_no', [`accreditation_${term.track}`])
  for (const [i, { name }] of reqs.entries()) {
    const st = { a: 'approved', v: 'to_revise', r: 'to_review' }[plan[i % plan.length]]
    if (!st || await one('SELECT id FROM submission WHERE org_id = ? AND term_id = ? AND requirement_name = ?', [o.id, term.id, name])) continue
    const at = new Date(Date.now() - (30 - i) * 864e5)
    const f = `docs/${acr}/${slug(name)}.pdf`, size = statSync(new URL(`./seed-media/${f}`, import.meta.url)).size
    const file_id = (await q('INSERT INTO file SET ?', [{ org_id: o.id, original_name: `${acr} - ${name.replace(/[\\/:*?"<>|]/g, '-')}.pdf`, stored_name: media(f), mime: 'application/pdf', size, uploaded_at: at }])).insertId
    const by = (await one('SELECT full_name FROM organization_member WHERE id = ?', [o.lead])).full_name
    await q('INSERT INTO submission SET ?', [{ org_id: o.id, term_id: term.id, requirement_name: name, file_id, status: st, submitted_by: by, created_at: at,
      ...(st === 'to_review' ? {} : { reviewed_by: 'OSA Staff' }), ...(st === 'to_revise' ? { remarks: REMARKS[i % REMARKS.length] } : {}) }])
  }
}
await seedFiles(css, 'CS3', 'aaaaaaaaaaaarr')   // nearly done: two waiting for review
await seedFiles(kdt, 'KDT', 'aavarrav-a')       // mixed, one To Revise, one not yet submitted
await seedFiles(cff, 'CFF', 'rrvr------')       // new org, just started

await ensure('post', { org_id: null, body: 'Accreditation period is open\n\nOrganizations may submit accreditation requirements through the portal until 01/31/2027.' }, { author_name: 'OSA Director' })
await ensure('announcement', { scope: 'org', title: 'Accreditation period is open' }, { target: 'pending', link: '/org/files', body: 'Submit your accreditation requirements through the portal until 01/31/2027.', posted_by: 'OSA Director' })
await ensure('announcement', { scope: 'org', title: 'Reminder: Personal Data Sheets' }, { body: 'Every member needs a Personal Data Sheet (PDF) on file before the next activity request.', posted_by: 'OSA Director' })

const d = (days) => new Date(Date.now() + days * 864e5).toISOString().slice(0, 10)
await ensure('activity', { org_id: css.id, title: 'CS Week 2027: Hackathon' }, () => ({ poster_file: media('cs3-hackathon.png'), activity_type: 'organization', location: 'in', venue_name: 'Cafet Hall', start_date: d(20), end_date: d(21), description: 'Annual 24-hour hackathon.', status: 'pending', step_index: 2, published_at: new Date() }))
const bootcamp = await ensure('activity', { org_id: css.id, title: 'Freshmen Coding Bootcamp' }, { activity_type: 'organization', location: 'in', venue_name: 'Cafet Hall', start_date: d(-40), end_date: d(-40), status: 'approved', step_index: 3, published_at: new Date(), report_summary: 'Taught 120 first-year students the basics of Python in a one-day bootcamp run by 15 officer volunteers.', report_participants: 120, reported_at: new Date() })
await ensure('activity', { org_id: css.id, title: 'Intro to Git Workshop' }, { activity_type: 'organization', location: 'in', venue_name: 'College of Medicine (COM) AVR', start_date: d(30), end_date: d(30), status: 'pending', step_index: 0 })

// A sample post with photos, reactions from another org and OSA, and a comment thread
const hrsAgo = (h) => new Date(Date.now() - h * 36e5)
const [kdtLead, cssLead] = [await one('SELECT id, full_name FROM organization_member WHERE id = ?', [kdt.lead]), await one('SELECT id, full_name FROM organization_member WHERE id = ?', [css.lead])]
const superId = (await one("SELECT id FROM admin WHERE username = 'superadmin'")).id
const post = await ensure('post', { org_id: css.id, body: 'Freshmen Coding Bootcamp is a wrap! 🎉\n\n120 first-year students wrote their first Python programs with 15 of our officers as mentors. Thank you to everyone who joined, and see you at CS Week 2027.' },
  { author_name: cssLead.full_name, activity_id: bootcamp, created_at: hrsAgo(5), layout: 'grid' },
  async (id) => { for (const [i, name] of ['cs3-hackathon.png', 'cs3-banner.png'].entries()) await q('INSERT INTO post_photo SET ?', [{ post_id: id, stored_name: media(name), sort_no: i }]) })
// post_reaction's key is (post_id, actor): INSERT IGNORE skips one that already exists
await q('INSERT IGNORE INTO post_reaction SET ?', [{ post_id: post, actor: `m${kdtLead.id}`, actor_name: `Kalambuan Dance Troupe · ${kdtLead.full_name}`, kind: 'congrats' }])
await q('INSERT IGNORE INTO post_reaction SET ?', [{ post_id: post, actor: `a${superId}`, actor_name: 'Office of Student Affairs · Super Admin', kind: 'clap' }])
const cmt = await ensure('post_comment', { post_id: post, actor: `m${kdtLead.id}`, body: 'Congrats CS3! We would love to team up for a dance and tech showcase next semester.' }, { org_id: kdt.id, author_name: kdtLead.full_name, created_at: hrsAgo(3) })
await ensure('post_comment', { post_id: post, actor: `m${cssLead.id}`, body: "Let's do it! Message us anytime." }, { parent_id: cmt, org_id: css.id, author_name: cssLead.full_name, created_at: hrsAgo(2) })
await ensure('post', { org_id: kdt.id, body: 'Auditions for our second-semester line-up open next week! 💃🕺\n\nNo experience needed, just bring comfortable clothes and lots of energy. Watch this page for the schedule.' }, { author_name: kdtLead.full_name, created_at: hrsAgo(1) })
await ensure('post', { org_id: css.id, body: 'Registration for CS Week 2027: Hackathon is now open. Teams of 3 to 5, all year levels welcome. Details: https://www.ustp.edu.ph' }, { author_name: cssLead.full_name, created_at: hrsAgo(26) })
// CS180 Student Research Colloquium teasers (CS3's announcement videos, seed-media/cs180)
for (const [body, photos, h] of [
  ['Introducing CS180: Student Research Colloquium 🔺\n\nA showcase of research by Computer Science students: thesis projects, capstone systems and ongoing studies, presented to faculty, industry guests and fellow students.\n\nWatch this space for the full program.', ['cs180-logo.mp4'], 72],
  ['Something is coming. 👀\n\nCS180 Student Research Colloquium. Coming soon.\n\n#CS180 #ComSciUSTP', ['cs180-coming-soon.mp4'], 48],
  ['1 DAY TO GO! ⏳\n\nCS180 Student Research Colloquium is tomorrow. Presenters, please be at the venue 30 minutes early for setup. See you there, Computer Science students!\n\n#CS180 #ComSciUSTP', ['cs180-1-day-to-go.mp4'], 8],
]) await ensure('post', { org_id: css.id, body }, { author_name: cssLead.full_name, created_at: hrsAgo(h), layout: 'grid' },
  async (id) => { for (const [n, name] of photos.entries()) await q('INSERT INTO post_photo SET ?', [{ post_id: id, stored_name: media(`cs180/${name}`), sort_no: n }]) })

// Follows: the UNIQUE (user_key, org_id) key makes INSERT IGNORE a no-op on later runs
await q('INSERT IGNORE INTO org_follows SET ?', [{ member_id: kdtLead.id, org_id: css.id, created_at: hrsAgo(24 * 20) }])
await q('INSERT IGNORE INTO org_follows SET ?', [{ member_id: cssLead.id, org_id: kdt.id, created_at: hrsAgo(24 * 9) }])
await q('INSERT IGNORE INTO org_follows SET ?', [{ admin_id: superId, org_id: css.id, created_at: hrsAgo(24 * 3) }])

// `npm run seed:qa`: a larger feed for manual QA. Post texts come from the real CS3, SCITC, GDG on Campus
// and OSA Facebook pages (seed-qa.json); photos, logos and covers are theirs too (seed-media/qa).
if (process.argv.includes('--qa')) {
  const posts = JSON.parse(readFileSync(new URL('./seed-qa.json', import.meta.url), 'utf8'))
  const scitc = await org('Student Council of Information Technology and Computing', 'SCITC', 'academic', 'accredited', ['Ana Villanueva', '2023300131'])
  const gdg = await org('Google Developer Groups on Campus USTP', 'GDGoC', 'academic', 'accredited', ['Mark Gonzales', '2023300141'])
  for (const [o, k, fb] of [[scitc, 'scitc', 'scitcustp'], [gdg, 'gdg', 'dscustp']]) if (!(await one('SELECT logo_file FROM organization WHERE id = ?', [o.id])).logo_file)
    await q('UPDATE organization SET ? WHERE id = ?', [{ logo_file: media(`qa/qa-${k}-logo.jpg`), banner_file: media(`qa/qa-${k}-cover.png`), socials: J({ facebook: `https://www.facebook.com/${fb}` }) }, o.id])
  for (const o of [scitc, gdg]) await ensure('org_term', { org_id: o.id, school_year: cur }, { track: 'new', status: 'accredited' })
  await seedFiles(scitc, 'SCITC', 'a'); await seedFiles(gdg, 'GDGoC', 'a') // accredited: everything approved
  const orgs = { CS3: css, SCITC: scitc, GDG: gdg, KDT: kdt }
  // 12 extra members per org so member lists and pickers scroll
  const first = ['Aryesha', 'Yrika', 'Shekinah', 'Nathaniel', 'Tudor', 'Leann', 'Ira', 'Luis', 'Krystal', 'Allen', 'Via', 'Harvey']
  const lastN = ['Macasero', 'Caalim', 'Cañete', 'Beatisula', 'Pagalan', 'Ang', 'Narisma', 'Lomopog', 'Bacalso', 'Roldan', 'Preciado', 'Magarin']
  for (const [k, o] of Object.entries(orgs)) {
    const role = (await one('SELECT id FROM org_role WHERE org_id = ? AND is_default', [o.id])).id
    for (let i = 0; i < 12; i++) await ensure('organization_member', { org_id: o.id, student_id: `2024${String(o.id).padStart(3, '0')}${String(i).padStart(3, '0')}` },
      { full_name: `${first[i]} ${lastN[(i + k.length) % 12]}`, position: 'Organization member', role_id: role, parent_id: o.lead })
  }
  const leads = {}
  for (const [k, o] of Object.entries(orgs)) leads[k] = { ...(await one('SELECT id, full_name FROM organization_member WHERE id = ?', [o.lead])), org: o, name: (await one('SELECT name FROM organization WHERE id = ?', [o.id])).name }
  const reactors = [...Object.values(leads).map((l) => [`m${l.id}`, `${l.name} · ${l.full_name}`]), [`a${superId}`, 'Office of Student Affairs · Super Admin']]
  const kinds = ['like', 'love', 'congrats', 'clap', 'wow']
  const lines = ['Congrats! 🎉', 'See you there!', 'This is so helpful, thank you.', 'Shared with our members.', 'Proud of you all!']
  let leaderPost
  for (const [i, p] of posts.entries()) {
    const lead = leads[p.org]
    const id = await ensure('post', { org_id: lead ? lead.org.id : null, body: p.body }, { author_name: lead ? lead.full_name : 'OSA Director', created_at: hrsAgo(p.days * 24 + i), layout: 'grid' },
      async (id) => { for (const [n, name] of p.photos.entries()) await q('INSERT INTO post_photo SET ?', [{ post_id: id, stored_name: media(name), sort_no: n }]) })
    if (p.body.startsWith('BECOME A LEADER')) leaderPost = id
    for (const [j, [actor, actor_name]] of reactors.entries()) if ((i + j) % 3) await q('INSERT IGNORE INTO post_reaction SET ?', [{ post_id: id, actor, actor_name, kind: kinds[(i + j) % 5] }])
    for (const [j, l] of Object.values(leads).entries()) if (l.org !== lead?.org && (i + j) % 2)
      await ensure('post_comment', { post_id: id, actor: `m${l.id}`, body: lines[(i + j) % 5] }, { org_id: l.org.id, author_name: l.full_name, created_at: hrsAgo(p.days * 24 - j - 1) })
  }
  await ensure('post', { org_id: null, shared_post_id: leaderPost }, { author_name: 'OSA Director', body: 'IT and Computing students, this is your chance to serve. Apply before the deadline!', created_at: hrsAgo(70) })
  console.log(`QA data: ${posts.length + 1} posts, SCITC and GDGoC orgs (leaders 2023300131, 2023300141), 12 members per org.`)
}

await ensure('change_log', { actor: 'system', action: 'seed' }, { scope: 'admin', details: 'Default roles, accounts and sample data seeded' })
await pool.end()
console.log('Seed done. Sign-in passwords are the SEED_* values in .env.')
