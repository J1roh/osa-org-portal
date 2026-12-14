// OSA Student Org Portal: API + web app on one port.
import express from 'express'
import multer from 'multer'
import { randomBytes, createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { unlink, readFile, rename, mkdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import sharp from 'sharp'
import { join } from 'node:path'
import { q, one, hashPassword, checkPassword, isLegacyHash, log, notify, requestContext } from './db.js'
import { passwordProblem } from '../shared/password.js'
import { FILE_TYPES, MAX_MB, DOC_KINDS, MEDIA_KINDS, fileProblem, kindOf, isVideo } from '../shared/files.js'
import mountFollows from './follows.js'
import mountModeration, { checkPost } from './moderation.js'
import { followKey, followerSeries } from './follows.js'
import mountAnnouncements, { orgNotices } from './announcements.js'
import mountHelp from './help.js'
import mountTerms, { currentYear, termById, yearOpen } from './terms.js'
import { withHead } from './seo.js'
import { MOVED } from '../src/help/articles.js'
const send = (res, [html, status]) => res.status(status).type('html').send(html)
import { ORG_PERMS, ADMIN_PERMS, allPerms, cleanPerms, STATUS_LABEL, SOCIALS } from '../shared/perms.js'

const PORT = +(process.env.PORT || 5173)
const UPLOADS = fileURLToPath(new URL('../uploads/', import.meta.url))
// Every upload: allowed extension, mime that matches it, size under that type's limit, and real file bytes (a renamed file fails).
const MAGIC = { pdf: [0x25, 0x50, 0x44, 0x46, 0x2d], png: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], jpg: [0xff, 0xd8, 0xff], docx: [0x50, 0x4b, 0x03, 0x04], mp4: [null, null, null, null, 0x66, 0x74, 0x79, 0x70], webm: [0x1a, 0x45, 0xdf, 0xa3] } // null: any byte (mp4 starts with a box size)
// `kinds`: the file types a route takes (documents by default; post media adds video)
const multi = (kinds) => multer({
  dest: UPLOADS,
  limits: { fileSize: MAX_MB * 1024 * 1024, files: 10 },
  fileFilter: (req, f, cb) => { const p = fileProblem({ name: f.originalname, type: f.mimetype }, kinds); cb(p ? fail(400, p) : null, !p) },
})
const checkBytes = (kinds) => async (req, res, next) => {
  const files = req.file ? [req.file] : req.files || []
  try {
    for (const f of files) {
      const p = fileProblem({ name: f.originalname, type: f.mimetype, size: f.size }, kinds)
      if (p) throw fail(400, p)
      const head = (await readFile(f.path)).subarray(0, 8)
      if (!MAGIC[kindOf(f.originalname)].every((b, i) => b === null || head[i] === b)) throw fail(400, `"${f.originalname}" is not a real ${FILE_TYPES[kindOf(f.originalname)].label} file.`)
    }
    next()
  } catch (e) { await Promise.all(files.map((f) => unlink(f.path).catch(() => {}))); next(e) }
}
const upload = { single: (field) => [multi(DOC_KINDS).single(field), checkBytes(DOC_KINDS)], media: (field, n) => [multi(MEDIA_KINDS).array(field, n), checkBytes(MEDIA_KINDS)] }

const app = express()
app.use(express.json())
// Who and from where, for the change log (role is filled in once the session is loaded)
app.use((req, res, next) => requestContext.run({ ip: req.ip }, next))
const api = express.Router()
app.use('/api', api)

function fail(status, message) { return Object.assign(new Error(message), { status }) }
const must = (cond, msg, status = 400) => { if (!cond) throw fail(status, msg) }
const text = (v) => (typeof v === 'string' ? v.trim() : '')

// ---------- sessions ----------
// ponytail: in-memory sessions, everyone signs in again after a server restart. Move to a DB table if that matters.
const sessions = new Map()
const cookie = (req) => Object.fromEntries((req.headers.cookie || '').split(/;\s*/).map((c) => c.split('=')))

async function loadUser(req) {
  const s = sessions.get(cookie(req).sid)
  if (!s) return null
  if (s.kind === 'admin') {
    const u = await one(`SELECT a.id, a.username, a.display_name name, a.email, r.id role_id, r.name role, r.rank_no, r.perms, r.is_system
      FROM admin a JOIN admin_role r ON r.id = a.role_id WHERE a.id = ? AND a.is_active`, [s.id])
    return u && { ...u, kind: 'admin', perms: u.is_system ? allPerms(ADMIN_PERMS) : JSON.parse(u.perms) }
  }
  const u = await one(`SELECT m.id, m.username, m.full_name name, m.email, m.org_id, o.name org_name, o.logo_file org_logo, o.status org_status,
      r.id role_id, r.name role, r.rank_no, r.perms, r.is_system
    FROM member m JOIN org_role r ON r.id = m.role_id JOIN organization o ON o.id = m.org_id
    WHERE m.id = ? AND m.is_active AND o.status <> 'inactive'`, [s.id])
  return u && { ...u, kind: 'member', perms: u.is_system ? allPerms(ORG_PERMS) : JSON.parse(u.perms) }
}

const auth = (kind) => async (req, res, next) => {
  req.user = await loadUser(req)
  if (!req.user || (kind && req.user.kind !== kind)) throw fail(401, 'Please sign in')
  setActor(req)
  next()
}
// Who did it, for the change log
function setActor(req) {
  req.actor = `${req.user.name} (${req.user.role})`
  const ctx = requestContext.getStore(); if (ctx) ctx.role = `${req.user.kind === 'admin' ? 'OSA' : req.user.org_name} · ${req.user.role}`
}

// Sign an account out everywhere except (optionally) the current session
const endSessions = (kind, id, keepSid) => { for (const [sid, s] of sessions) if (s.kind === kind && s.id === id && sid !== keepSid) sessions.delete(sid) }

// One-time links to set a password (new account) or reset it. Whoever issues one never sees or sets the password.
// Only the SHA-256 of the token is stored; an older unused link for the same account stops working.
const sha = (t) => createHash('sha256').update(t).digest('hex')
async function passwordLink(req, kind, id, purpose) {
  const token = randomBytes(32).toString('base64url')
  const col = kind === 'admin' ? 'admin_id' : 'member_id'
  await q(`UPDATE password_token SET used_at = NOW() WHERE ${col} = ? AND used_at IS NULL`, [id])
  const hours = purpose === 'setup' ? 72 : 24
  await q('INSERT INTO password_token SET ?', [{ [col]: id, token_hash: sha(token), purpose, created_by: req.actor, expires_at: new Date(Date.now() + hours * 36e5) }])
  return { link: `${req.protocol}://${req.get('host')}/set-password/${token}`, expires_in_hours: hours, purpose }
}
const can = (req, perm) => req.user.is_system || req.user.perms.includes(perm)
const need = (perm) => (req, res, next) => { must(can(req, perm), 'Your role does not allow this', 403); next() }
// Public profile belongs to the head of the org (the org's system role, e.g. President)
const headOnly = (req, res, next) => { must(req.user.is_system, 'Only the head of the organization can edit the public profile', 403); next() }

async function saveFile(f, org_id) {
  must(f, 'Attach a file')
  return (await q('INSERT INTO file SET ?', [{ org_id: org_id ?? null, original_name: f.originalname, stored_name: f.filename, mime: f.mimetype, size: f.size }])).insertId
}

// ---------- public ----------
api.get('/public', async (req, res) => {
  res.json({
    events: await q(`SELECT a.id, a.title, a.venue_name, a.location, a.start_date, a.end_date, a.poster_file, o.name org_name, o.acronym
      FROM activity a JOIN organization o ON o.id = a.org_id
      WHERE a.published_at IS NOT NULL AND a.status <> 'rejected' AND a.end_date >= CURDATE() ORDER BY a.start_date`),
    orgs: await q("SELECT id, name, acronym, org_type, description, logo_file FROM organization WHERE status = 'accredited' ORDER BY name"),
    newOrgRequirements: await q("SELECT name FROM requirement WHERE category = 'accreditation_new' ORDER BY sort_no"),
    templates: await q('SELECT title, url, description FROM template ORDER BY sort_no, id'),
  })
})

api.post('/login', async (req, res) => {
  const username = text(req.body.username), password = req.body.password || ''
  const admin = await one('SELECT id, password_hash FROM admin WHERE username = ? AND is_active', [username])
  const member = !admin && await one(`SELECT m.id, m.password_hash FROM member m JOIN organization o ON o.id = m.org_id
    WHERE m.username = ? AND m.is_active AND o.status <> 'inactive'`, [username])
  const found = admin || member
  must(found && checkPassword(password, found.password_hash), 'Wrong username or password', 401)
  // Upgrade a pre-bcrypt hash now that we know the password is right
  if (isLegacyHash(found.password_hash)) await q(`UPDATE ${admin ? 'admin' : 'member'} SET password_hash = ? WHERE id = ?`, [hashPassword(password), found.id])
  const sid = randomBytes(24).toString('hex')
  sessions.set(sid, { kind: admin ? 'admin' : 'member', id: found.id })
  res.setHeader('Set-Cookie', `sid=${sid}; HttpOnly; SameSite=Lax; Path=/`)
  res.json({ ok: true })
})

api.post('/logout', (req, res) => {
  sessions.delete(cookie(req).sid)
  res.setHeader('Set-Cookie', 'sid=; Max-Age=0; Path=/')
  res.json({ ok: true })
})

api.get('/me', async (req, res) => {
  const u = await loadUser(req)
  if (!u) return res.json({ user: null })
  const { perms, ...rest } = u
  res.json({ user: { ...rest, perms } })
})

// Self-service: current password, then a new one that meets the strength rule. Other sessions are signed out.
api.put('/me/password', auth(), async (req, res) => {
  const { current = '', password = '' } = req.body
  const row = await one(`SELECT password_hash FROM ${req.user.kind} WHERE id = ?`, [req.user.id])
  must(checkPassword(current, row.password_hash), 'Your current password is wrong', 403)
  const problem = passwordProblem(password, req.user.username)
  must(!problem, problem)
  must(password !== current, 'Pick a password you have not just used')
  await q(`UPDATE ${req.user.kind} SET password_hash = ? WHERE id = ?`, [hashPassword(password), req.user.id])
  endSessions(req.user.kind, req.user.id, cookie(req).sid)
  await log(req.user.org_id, req.actor, 'password.change', 'Changed own password; other sessions signed out', req.user.id)
  res.json({ ok: true })
})

// One-time link: check it, then set the password
const tokenRow = async (token) => {
  const t = await one(`SELECT t.id, t.purpose, t.admin_id, t.member_id, COALESCE(a.username, m.username) username, m.org_id
    FROM password_token t LEFT JOIN admin a ON a.id = t.admin_id LEFT JOIN member m ON m.id = t.member_id
    WHERE t.token_hash = ? AND t.used_at IS NULL AND t.expires_at > NOW()`, [sha(String(token))])
  must(t, 'This link is invalid or has expired. Ask for a new one.', 404)
  return t
}
api.get('/password-link/:token', async (req, res) => { const t = await tokenRow(req.params.token); res.json({ username: t.username, purpose: t.purpose }) })
api.post('/password-link/:token', async (req, res) => {
  const t = await tokenRow(req.params.token), password = req.body.password || ''
  const problem = passwordProblem(password, t.username)
  must(!problem, problem)
  const [kind, id] = t.admin_id ? ['admin', t.admin_id] : ['member', t.member_id]
  await q(`UPDATE ${kind} SET password_hash = ? WHERE id = ?`, [hashPassword(password), id])
  await q('UPDATE password_token SET used_at = NOW() WHERE id = ?', [t.id])
  endSessions(kind, id)
  await log(t.org_id ?? null, t.username, `password.${t.purpose}`, t.purpose === 'setup' ? 'Set password from a one-time link' : 'Reset password from a one-time link', id)
  res.json({ ok: true })
})

// Org logos and header images are public: serve only names an org actually uses, never other uploads
// Full public lists behind the landing page previews. shortcut: capped at 200 rows, add paging when a list outgrows it.
api.get('/public/events/past', async (req, res) => {
  res.json(await q(`SELECT a.id, a.title, a.venue_name, a.location, a.start_date, a.end_date, a.poster_file, o.name org_name, o.acronym
    FROM activity a JOIN organization o ON o.id = a.org_id
    WHERE a.published_at IS NOT NULL AND a.status <> 'rejected' AND a.end_date < CURDATE() ORDER BY a.start_date DESC LIMIT 200`))
})

api.get('/public/media/:name', async (req, res) => {
  const n = req.params.name
  const o = await one(`SELECT 1 FROM organization WHERE logo_file = ? OR banner_file = ?
    UNION SELECT 1 FROM activity WHERE poster_file = ? AND published_at IS NOT NULL AND status <> 'rejected'`, [n, n, n])
  must(o, 'Image not found', 404)
  res.type('image/png') // ponytail: JPGs also go out as image/png; <img> sniffs the real format. Store the mime if that ever matters.
  res.sendFile(req.params.name, { root: UPLOADS, maxAge: '7d' })
})

// Public event page (published, not rejected)
api.get('/public/events/:id', async (req, res) => {
  const event = await one(`SELECT a.id, a.title, a.activity_type, a.location, a.venue_name, a.address, a.lat, a.lng, a.start_date, a.end_date, a.description, a.poster_file,
      o.id org_id, o.name org_name, o.acronym, o.org_type, o.description org_description, o.logo_file, o.status = 'accredited' org_public
    FROM activity a JOIN organization o ON o.id = a.org_id
    WHERE a.id = ? AND a.published_at IS NOT NULL AND a.status <> 'rejected'`, [req.params.id])
  if (!event) return res.status(404).json({ error: 'Event not found.' })
  res.json({ event })
})

// Public organization profile (accredited orgs only)
api.get('/public/orgs/:id', async (req, res) => {
  const org = await one("SELECT id, name, acronym, org_type, description, mission, how_to_join, contact, adviser, socials, logo_file, banner_file FROM organization WHERE id = ? AND status = 'accredited'", [req.params.id])
  if (!org) return res.status(404).json({ error: 'Organization not found.' })
  res.json({
    org,
    officers: await q(`SELECT m.full_name, COALESCE(m.position, r.name) position FROM member m JOIN org_role r ON r.id = m.role_id
      WHERE m.org_id = ? AND m.is_active AND NOT r.is_default ORDER BY r.rank_no, m.full_name`, [org.id]),
    events: await q(`SELECT id, title, venue_name, start_date, end_date FROM activity
      WHERE org_id = ? AND published_at IS NOT NULL AND status <> 'rejected' AND end_date >= CURDATE() ORDER BY start_date`, [org.id]),
    reports: await q(`SELECT id, title, venue_name, start_date, report_summary, report_participants FROM activity
      WHERE org_id = ? AND reported_at IS NOT NULL ORDER BY start_date DESC`, [org.id]),
    followers: (await one('SELECT COUNT(*) n FROM org_follows WHERE org_id = ?', [org.id])).n,
  })
})

api.get('/lookups', auth(), async (req, res) => {
  res.json({
    venues: await q('SELECT id, name, held_by_osa FROM venue WHERE is_active ORDER BY name'),
    requirements: await q('SELECT id, name, category FROM requirement ORDER BY category, sort_no'),
    templates: await q('SELECT id, title, url, description, sort_no FROM template ORDER BY sort_no, id'),
    steps: await q('SELECT s.id, s.step_no, s.name, s.admin_role_id, s.publishes, r.name role_name FROM routing_step s LEFT JOIN admin_role r ON r.id = s.admin_role_id ORDER BY step_no'),
  })
})

// Poster preview inside the portals, before the event is public (owning org or OSA staff)
api.get('/activities/:id/poster', auth(), async (req, res) => {
  const a = await one('SELECT org_id, poster_file FROM activity WHERE id = ?', [req.params.id])
  must(a?.poster_file && (req.user.kind === 'admin' || a.org_id === req.user.org_id), 'Image not found', 404)
  res.type('image/png').sendFile(a.poster_file, { root: UPLOADS })
})

api.get('/files/:id', auth(), async (req, res) => {
  const f = await one('SELECT id, org_id, original_name, stored_name, mime FROM file WHERE id = ?', [req.params.id])
  must(f, 'File not found', 404)
  // Personal Data Sheets: OSA needs view.pds; in the org, only roles that see the member list (or the member themself)
  const pdsOf = await one('SELECT id FROM member WHERE pds_file_id = ?', [f.id])
  const ok = req.user.kind === 'admin'
    ? (pdsOf ? can(req, 'view.pds') : can(req, 'view.org_files') || can(req, 'view.activities') || can(req, 'view.orgs'))
    : f.org_id === req.user.org_id && (pdsOf ? can(req, 'view.members') || pdsOf.id === req.user.id : can(req, 'view.files') || can(req, 'view.activities'))
  must(ok, 'You cannot open this file', 403)
  res.type(f.mime).setHeader('Content-Disposition', `inline; filename="${f.original_name.replace(/"/g, '')}"`)
  res.sendFile(f.stored_name, { root: UPLOADS })
})

// ---------- shared: activity details ----------
const steps = () => q('SELECT id, step_no, name, admin_role_id, publishes FROM routing_step ORDER BY step_no')

async function activityDetail(id, orgId) {
  const a = await one(`SELECT a.id, a.org_id, a.title, a.activity_type, a.location, a.venue_name, a.venue_unlisted, a.address, a.lat, a.lng, a.place_id, a.start_date, a.end_date, a.description, a.poster_file, a.status, a.step_index, a.published_at, a.reject_reason, a.report_summary, a.report_participants, a.report_file_id, a.reported_at, a.created_by, a.created_at, o.name org_name FROM activity a JOIN organization o ON o.id = a.org_id WHERE a.id = ? AND (? IS NULL OR a.org_id = ?)`, [id, orgId ?? null, orgId ?? null])
  must(a, 'Activity not found', 404)
  return {
    ...a,
    approvals: await q('SELECT id, activity_id, step_name, action, actor, reason, created_at FROM approval WHERE activity_id = ? ORDER BY id', [id]),
    submissions: await submissionsWhere('s.activity_id = ?', [id]),
    steps: await steps(),
  }
}

// school_year: the term's year for accreditation files, the activity's year for activity files
const submissionsWhere = (where, args) => q(`SELECT * FROM (SELECT s.id, s.org_id, s.term_id, COALESCE(t.school_year, (SELECT y.id FROM school_year y WHERE a.start_date BETWEEN y.starts_on AND y.ends_on)) school_year, s.requirement_name, s.activity_id, s.member_id, s.file_id, s.status, s.remarks, s.submitted_by, s.reviewed_by, s.created_at, s.updated_at, f.original_name file_name, o.name org_name, a.title activity_title, m.full_name member_name
  FROM submission s JOIN file f ON f.id = s.file_id JOIN organization o ON o.id = s.org_id
  LEFT JOIN activity a ON a.id = s.activity_id LEFT JOIN member m ON m.id = s.member_id LEFT JOIN org_term t ON t.id = s.term_id) s
  WHERE ${where} ORDER BY s.updated_at DESC`, args)

// ---------- shared: Discord-style roles ----------
// A role can only manage roles ranked below it (higher rank_no). The system role can do anything and cannot be changed.
function mountRoles(r, { table, people, cat, scope, orgOf }) {
  const outranks = (req, rank) => req.user.is_system || req.user.rank_no < rank
  const checkPerms = (req, perms) => {
    const clean = cleanPerms(cat, perms)
    must(req.user.is_system || clean.every((p) => req.user.perms.includes(p)), 'You cannot grant permissions you do not have')
    return JSON.stringify(clean)
  }
  const cols = ['id', 'name', 'rank_no', 'perms', 'is_system', 'color', ...(table === 'org_role' ? ['org_id', 'is_default'] : ['badge'])]
  // Staff roles carry the badge shown on their comments (e.g. VCSAS); empty = "OSA"
  const badgeOf = (req, fallback) => {
    if (table !== 'admin_role') return {}
    if (req.body.badge === undefined) return { badge: fallback ?? null }
    const badge = text(req.body.badge).toUpperCase() || null
    must(!badge || /^[A-Z0-9 &-]{1,12}$/.test(badge), 'Badge: up to 12 letters or numbers')
    return { badge }
  }
  // Discord-style role color, from the editor's fixed swatches; null = default gray
  const colorOf = (req, fallback) => {
    if (req.body.color === undefined) return { color: fallback ?? null }
    must(!req.body.color || /^#[0-9a-f]{6}$/i.test(req.body.color), 'Pick a color from the list')
    return { color: req.body.color || null }
  }
  const getRole = async (req, id) => {
    const s = scope(req)
    const role = await one(`SELECT ${cols.join(', ')} FROM ${table} WHERE id = ? AND ${s.sql}`, [id, ...s.args])
    must(role, 'Role not found', 404)
    return role
  }

  r.get('/roles', need(`view.${cat === ORG_PERMS ? 'members' : 'staff'}`), async (req, res) => {
    const s = scope(req)
    const roles = await q(`SELECT ${cols.map((c) => 't.' + c).join(', ')}, (SELECT COUNT(*) FROM ${people} p WHERE p.role_id = t.id AND p.is_active) people
      FROM ${table} t WHERE ${s.sql} ORDER BY rank_no, name`, s.args)
    res.json(roles.map((x) => ({ ...x, perms: x.is_system ? allPerms(cat) : JSON.parse(x.perms), manageable: !x.is_system && outranks(req, x.rank_no) })))
  })

  // Everyone and their role, for the editor's Members tab
  r.get('/roles/people', need(`view.${cat === ORG_PERMS ? 'members' : 'staff'}`), async (req, res) => {
    const s = scope(req)
    res.json(await q(`SELECT p.id, p.${people === 'member' ? 'full_name' : 'display_name'} name, p.username, p.role_id FROM ${people} p
      WHERE p.is_active AND ${s.sql.replace(/org_id/g, 'p.org_id')} ORDER BY name`, s.args))
  })

  r.post('/roles', need('act.roles_assign'), async (req, res) => {
    const name = text(req.body.name), rank_no = Math.floor(+req.body.rank_no)
    must(name, 'Give the role a name')
    must(rank_no > 0 && outranks(req, rank_no), `Rank must be below your own (higher than ${req.user.rank_no})`)
    const row = { name, rank_no, perms: checkPerms(req, req.body.perms), ...badgeOf(req), ...colorOf(req), ...(orgOf(req) ? { org_id: orgOf(req) } : {}) }
    const id = (await q(`INSERT INTO ${table} SET ?`, [row])).insertId
    await log(orgOf(req), req.actor, 'role.create', `Created role "${name}" (rank ${rank_no}): ${JSON.parse(row.perms).join(', ') || 'no permissions'}`)
    res.json({ id })
  })

  r.put('/roles/:id', need('act.roles_assign'), async (req, res) => {
    const role = await getRole(req, req.params.id)
    must(!role.is_system && outranks(req, role.rank_no), 'You can only edit roles ranked below yours', 403)
    const name = text(req.body.name) || role.name, rank_no = Math.floor(+req.body.rank_no || role.rank_no)
    must(outranks(req, rank_no), 'Rank must stay below your own')
    const perms = checkPerms(req, req.body.perms ?? JSON.parse(role.perms))
    await q(`UPDATE ${table} SET ? WHERE id = ?`, [{ name, rank_no, perms, ...badgeOf(req, role.badge), ...colorOf(req, role.color) }, role.id])
    await log(orgOf(req), req.actor, 'role.update', `Role "${role.name}" -> "${name}", rank ${role.rank_no} -> ${rank_no}, permissions: ${JSON.parse(perms).join(', ') || 'none'}`)
    res.json({ ok: true })
  })

  r.delete('/roles/:id', need('act.roles_assign'), async (req, res) => {
    const role = await getRole(req, req.params.id)
    must(!role.is_system && !role.is_default && outranks(req, role.rank_no), 'This role cannot be deleted', 403)
    must(!(await one(`SELECT id FROM ${people} WHERE role_id = ? ${role.org_id ? 'AND is_active' : ''}`, [role.id])), 'Move everyone out of this role first')
    if (role.org_id) await q('UPDATE member SET role_id = (SELECT id FROM org_role WHERE org_id = ? AND is_default) WHERE role_id = ?', [role.org_id, role.id])
    await q(`DELETE FROM ${table} WHERE id = ?`, [role.id])
    await log(orgOf(req), req.actor, 'role.delete', `Deleted role "${role.name}"`)
    res.json({ ok: true })
  })

  r.put(`/${people === 'member' ? 'members' : 'staff'}/:id/role`, need('act.roles_assign'), async (req, res) => {
    const s = scope(req)
    const person = await one(`SELECT p.id, p.${people === 'member' ? 'full_name' : 'display_name'}, t.rank_no, t.is_system, t.name role_name FROM ${people} p JOIN ${table} t ON t.id = p.role_id WHERE p.id = ? AND ${s.sql.replace(/org_id/g, 'p.org_id')}`, [req.params.id, ...s.args])
    must(person, 'Not found', 404)
    const role = await getRole(req, req.body.role_id)
    must(!person.is_system, 'The top role cannot be demoted', 403)
    must(!role.is_system, 'There is only one top role', 403)
    must(outranks(req, person.rank_no) && outranks(req, role.rank_no), 'You can only assign roles ranked below yours', 403)
    await q(`UPDATE ${people} SET role_id = ? WHERE id = ?`, [role.id, person.id])
    await log(orgOf(req), req.actor, 'role.assign', `${person.full_name || person.display_name}: ${person.role_name} -> ${role.name}`)
    res.json({ ok: true })
  })
}


// ---------- posts (Facebook-style page posts) ----------
// Live as soon as posted. Anyone can read posts of accredited orgs; any signed-in account can react and comment,
// showing as its org (or OSA). The org manages its own posts; OSA moderators can hide posts and remove comments.
const REACTIONS = ['like', 'love', 'congrats', 'clap', 'wow']
const IMAGES = ['image/png', 'image/jpeg'], VIDEOS = ['video/mp4', 'video/webm'], SIZES = [480, 960, 1600]
const actorOf = (u) => (u.kind === 'admin' ? 'a' : 'm') + u.id
const optionalUser = async (req, res, next) => {
  req.user = await loadUser(req)
  if (req.user) setActor(req)
  next()
}
const moderator = (req) => req.user?.kind === 'admin' && can(req, 'act.posts_moderate')
const ownOrg = (req, p) => req.user?.kind === 'member' && req.user.org_id === p.org_id
const writer = (req, p) => p.org_id === null ? req.user?.kind === 'admin' && can(req, 'act.announcements_post') : ownOrg(req, p) && can(req, 'act.posts_write')
// OSA's own posts show as the Office of Student Affairs
const POST_ORG = "COALESCE(o.name, 'Office of Student Affairs') org_name, COALESCE(o.acronym, 'OSA') acronym"
const snippet = (s) => (s.length > 60 ? s.slice(0, 57) + '...' : s)

// Public sees accredited orgs' posts that OSA has not hidden; the org itself and OSA moderators see all of its posts.
async function visiblePost(req, id) {
  const p = await one(`SELECT p.id, p.org_id, p.author_name, p.body, p.layout, p.activity_id, p.shared_post_id, p.pinned, p.hidden_reason, p.hidden_by, p.held, p.edited_at, p.created_at, o.status org_status, ${POST_ORG} FROM post p LEFT JOIN organization o ON o.id = p.org_id WHERE p.id = ?`, [id])
  must(p && (ownOrg(req, p) || moderator(req) || ((p.org_id === null || p.org_status === 'accredited') && !p.hidden_reason && !p.held)), 'Post not found', 404)
  return p
}

async function withDetails(req, posts) {
  if (!posts.length) return []
  const ids = posts.map((p) => p.id)
  const [photos, reactions, comments, photoReactions] = await Promise.all([
    q('SELECT id, post_id, stored_name, caption FROM post_photo WHERE post_id IN (?) ORDER BY sort_no', [ids]),
    q('SELECT post_id, actor, actor_name, kind FROM post_reaction WHERE post_id IN (?) ORDER BY created_at', [ids]),
    q(`SELECT c.id, c.post_id, c.parent_id, c.actor, c.org_id, c.as_org, c.author_name, c.body, c.created_at, c.edited_at, o.name org_name, o.acronym, o.logo_file,
        IF(c.org_id IS NULL, COALESCE(ar.badge, 'OSA'), NULL) badge
      FROM post_comment c LEFT JOIN organization o ON o.id = c.org_id
        LEFT JOIN admin ad ON c.org_id IS NULL AND c.actor = CONCAT('a', ad.id) LEFT JOIN admin_role ar ON ar.id = ad.role_id
      WHERE c.post_id IN (?) ORDER BY c.id`, [ids]),
    q('SELECT r.photo_id, r.actor, r.actor_name, r.kind FROM post_photo_reaction r JOIN post_photo f ON f.id = r.photo_id WHERE f.post_id IN (?) ORDER BY r.created_at', [ids]),
  ])
  const sids = [...new Set(posts.map((p) => p.shared_post_id).filter(Boolean))]
  const originals = sids.length ? await q(`SELECT p.id, p.org_id, p.author_name, p.body, p.layout, p.created_at, ${POST_ORG}, o.logo_file,
      (SELECT GROUP_CONCAT(f.stored_name ORDER BY f.sort_no) FROM post_photo f WHERE f.post_id = p.id) photos
    FROM post p LEFT JOIN organization o ON o.id = p.org_id
    WHERE p.id IN (?) AND (p.org_id IS NULL OR o.status = 'accredited') AND p.hidden_reason IS NULL AND NOT p.held`, [sids]) : []
  const shown = (list) => list.map((x) => ({ name: x.actor_name, kind: x.kind, mine: x.actor === me }))
  const me = req.user && actorOf(req.user)
  return posts.map((p) => ({
    ...p,
    // the reposted original; { gone: true } when it was deleted or OSA hid it
    shared: p.shared_post_id ? (({ photos: ph, ...o }) => o.id ? { ...o, photos: ph ? ph.split(',') : [] } : { gone: true })(originals.find((o) => o.id === p.shared_post_id) || {}) : null,
    photos: photos.filter((x) => x.post_id === p.id).map((x) => x.stored_name),
    captions: photos.filter((x) => x.post_id === p.id).map((x) => x.caption || ''),
    reactions: shown(reactions.filter((x) => x.post_id === p.id)),
    photo_reactions: photos.filter((x) => x.post_id === p.id).map((f) => shown(photoReactions.filter((x) => x.photo_id === f.id))),
    comments: comments.filter((c) => c.post_id === p.id).map(({ actor, post_id, ...c }) => ({ ...c, mine: actor === me, can_delete: actor === me || writer(req, p) || moderator(req) })),
    can: { edit: writer(req, p), moderate: moderator(req), interact: !!req.user && !p.hidden_reason && !p.held, report: !!req.user && !ownOrg(req, p) && !p.hidden_reason && p.org_id !== null },
  }))
}

// ?org=<id> for one org's page (pinned first), ?hidden=1 for the moderators' hidden list, ?limit= for the landing strip.
// Feed filters: ?q= (text or org name), ?photos=1, ?before=<post id> for the next page (newest first).
// ponytail: an org page's pinned post can repeat on later pages there; org pages rarely pass one page of 20.
api.get('/posts', optionalUser, async (req, res) => {
  const org = req.query.org === 'osa' ? 'osa' : +req.query.org || null, where = ['1=1'], args = []
  if (org === 'osa') where.push('p.org_id IS NULL')
  else if (org) { where.push('p.org_id = ?'); args.push(org) }
  if (!moderator(req)) { where.push("(((p.org_id IS NULL OR o.status = 'accredited') AND p.hidden_reason IS NULL AND NOT p.held) OR (p.org_id = ? AND p.dismissed_at IS NULL))"); args.push(req.user?.kind === 'member' ? req.user.org_id : 0) }
  // OSA sees removed posts only in Moderation (?hidden=1), not in the feed
  if (moderator(req)) where.push(req.query.hidden ? 'p.hidden_reason IS NOT NULL' : 'p.hidden_reason IS NULL')
  if (req.query.public) where.push("(p.org_id IS NULL OR o.status = 'accredited') AND p.hidden_reason IS NULL AND NOT p.held")
  // Following tab: only orgs this account follows
  if (req.query.following && req.user) { where.push('p.org_id IN (SELECT org_id FROM org_follows WHERE user_key = ?)'); args.push(followKey(req.user)) }
  if (text(req.query.q)) { where.push("(p.body LIKE ? OR COALESCE(o.name, 'Office of Student Affairs') LIKE ? OR COALESCE(o.acronym, 'OSA') LIKE ?)"); args.push(...Array(3).fill(`%${text(req.query.q).replace(/[%_\\]/g, '\\$&')}%`)) }
  if (req.query.photos) where.push('EXISTS (SELECT 1 FROM post_photo x WHERE x.post_id = p.id)')
  if (+req.query.before) { where.push('p.id < ?'); args.push(+req.query.before) }
  const posts = await q(`SELECT p.id, p.org_id, p.author_name, p.body, p.layout, p.activity_id, p.shared_post_id, p.pinned, p.hidden_reason, p.hidden_by, p.held, p.edited_at, p.created_at, ${POST_ORG}, o.logo_file, a.title activity_title, a.published_at IS NOT NULL activity_public
    FROM post p LEFT JOIN organization o ON o.id = p.org_id LEFT JOIN activity a ON a.id = p.activity_id
    WHERE ${where.join(' AND ')} ORDER BY ${org ? 'p.pinned DESC, ' : ''}p.id DESC LIMIT ${Math.max(1, Math.min(Math.floor(+req.query.limit) || 20, 50))}`, args)
  res.json(await withDetails(req, posts))
})

// Post photos follow the post's visibility (a hidden post's photos stay visible to its org and OSA only)
api.get('/posts/photo/:name', optionalUser, async (req, res) => {
  const ph = await one('SELECT post_id FROM post_photo WHERE stored_name = ?', [req.params.name])
  must(ph, 'Image not found', 404)
  await visiblePost(req, ph.post_id)
  // stored names are random and never reused, so the browser can keep photos for a week (private: hidden posts' photos are per-user)
  const opts = { root: UPLOADS, cacheControl: false, headers: { 'Cache-Control': 'private, max-age=604800' } }
  if (isVideo(req.params.name)) return res.type(req.params.name.split('.').pop()).sendFile(req.params.name, opts)
  // ?w=480|960|1600: a smaller WebP copy for feed tiles, made on first request and kept in uploads/sized/ (never upscaled)
  const w = SIZES.includes(+req.query.w) ? +req.query.w : 0
  if (!w) return res.type('image/png').sendFile(req.params.name, opts)
  const sized = `sized/${req.params.name}-${w}.webp`
  if (!existsSync(join(UPLOADS, sized))) {
    await mkdir(join(UPLOADS, 'sized'), { recursive: true })
    await sharp(join(UPLOADS, req.params.name)).rotate().resize({ width: w, withoutEnlargement: true }).webp({ quality: 80 }).toFile(join(UPLOADS, sized + '.tmp'))
    await rename(join(UPLOADS, sized + '.tmp'), join(UPLOADS, sized)) // write then rename, so a second request never reads half a file
  }
  res.type('image/webp').sendFile(sized, opts)
})

// Photo post extras: layout preset and one caption per photo (in photo order)
const LAYOUTS = ['auto', 'top', 'left', 'grid']
const layoutOf = (v) => { must(!v || LAYOUTS.includes(v), 'Unknown photo layout'); return v || 'auto' }
function captionsOf(v, n) {
  let list = v ?? []
  if (typeof list === 'string') try { list = JSON.parse(list) } catch { list = null }
  must(Array.isArray(list) && list.length <= n, 'Send one caption per photo')
  const out = Array.from({ length: n }, (_, i) => text(list[i]) || null)
  must(out.every((c) => !c || c.length <= 500), 'Keep each photo caption under 500 characters')
  return out
}

const dropUploads = (files) => Promise.all((files || []).map((f) => unlink(f.path).catch(() => {})))

api.post('/posts', auth(), upload.media('photos', 10), async (req, res) => {
  const files = req.files || [], body = text(req.body.body), osa = req.user.kind === 'admin', activity_id = osa ? null : +req.body.activity_id || null
  let layout, captions, shared = null
  try {
    must(can(req, osa ? 'act.announcements_post' : 'act.posts_write'), 'Your role does not allow this', 403)
    must(files.every((f) => IMAGES.includes(f.mimetype) || VIDEOS.includes(f.mimetype)), 'Photos must be PNG or JPG, videos MP4 or WEBM')
    // Repost: share a public post into your own page (a repost of a repost shares the original)
    if (+req.body.shared_post_id) {
      const o = await one("SELECT p.id, p.shared_post_id FROM post p LEFT JOIN organization o ON o.id = p.org_id WHERE p.id = ? AND (p.org_id IS NULL OR o.status = 'accredited') AND p.hidden_reason IS NULL AND NOT p.held", [+req.body.shared_post_id])
      must(o, 'That post is no longer available to share', 404)
      must(!files.length, 'A repost cannot add photos')
      shared = o.shared_post_id || o.id
    }
    must(body || files.length || shared, 'Write something or add a photo')
    must(body.length <= 5000, 'Keep the post under 5000 characters')
    layout = layoutOf(req.body.layout); captions = captionsOf(req.body.captions, files.length)
    if (activity_id) must(await one("SELECT id FROM activity WHERE id = ? AND org_id = ? AND status = 'approved'", [activity_id, mine(req)]), 'Pick one of your approved activities')
    const r = !osa && await one('SELECT posting_restricted_until u FROM organization WHERE id = ? AND posting_restricted_until > NOW()', [mine(req)])
    must(!r, `OSA paused posting for your organization until ${r?.u}`, 403)
  } catch (e) { await dropUploads(files); throw e }
  const org_id = osa ? null : mine(req)
  const id = (await q('INSERT INTO post SET ?', [{ org_id, author_name: req.user.name, body, activity_id, layout, shared_post_id: shared }])).insertId
  for (const [i, f] of files.entries()) {
    // videos keep their extension in the stored name (see isVideo); the bytes were checked above
    const stored = VIDEOS.includes(f.mimetype) ? `${f.filename}.${kindOf(f.originalname)}` : f.filename
    if (stored !== f.filename) await rename(f.path, join(UPLOADS, stored))
    await q('INSERT INTO post_photo SET ?', [{ post_id: id, stored_name: stored, sort_no: i, caption: captions[i] }])
  }
  await log(org_id, req.actor, 'post.create', `Posted "${snippet(body) || `${files.length} photo(s)`}"`, id)
  if (!osa) await checkPost(req, id)
  if (shared) {
    const o = await one('SELECT org_id, body FROM post WHERE id = ?', [shared])
    if (o.org_id && o.org_id !== org_id) await notify(o.org_id, `${osa ? 'OSA' : req.user.org_name} reposted your post "${snippet(o.body)}"`, `/feed?org=${org_id || 'osa'}#post-${id}`)
  }
  res.json({ id, held: !!(await one('SELECT held FROM post WHERE id = ?', [id])).held })
})

// Edit text, photo layout, photo order and captions, and pin/unpin (one pinned post per org).
// photos: [{ name, caption }] in the new order; it must list exactly the post's photos (none added or dropped here).
api.put('/posts/:id', auth(), async (req, res) => {
  const p = await visiblePost(req, req.params.id)
  must(writer(req, p), 'Your role cannot manage posts', 403)
  if ('body' in req.body) {
    const body = text(req.body.body)
    must(body || p.shared_post_id || (await one('SELECT id FROM post_photo WHERE post_id = ? LIMIT 1', [p.id])), 'A post needs text or a photo')
    must(body.length <= 5000, 'Keep the post under 5000 characters')
    if (body !== p.body) { await q('UPDATE post SET body = ?, edited_at = NOW() WHERE id = ?', [body, p.id]); if (p.org_id) await checkPost(req, p.id) }
  }
  if ('layout' in req.body) await q('UPDATE post SET layout = ? WHERE id = ?', [layoutOf(req.body.layout), p.id])
  if ('photos' in req.body) {
    const have = (await q('SELECT stored_name FROM post_photo WHERE post_id = ?', [p.id])).map((x) => x.stored_name).sort()
    const list = Array.isArray(req.body.photos) ? req.body.photos : []
    must(list.map((x) => x?.name).sort().join('/') === have.join('/'), 'Photos changed while you were editing. Reload and try again.')
    const caps = captionsOf(list.map((x) => x.caption), list.length)
    for (const [i, x] of list.entries()) await q('UPDATE post_photo SET sort_no = ?, caption = ? WHERE post_id = ? AND stored_name = ?', [i, caps[i], p.id, x.name])
    await q('UPDATE post SET edited_at = NOW() WHERE id = ?', [p.id])
    if (p.org_id) await checkPost(req, p.id)
  }
  if (req.body.dismissed) {
    must(p.hidden_reason, 'Only a post OSA removed can be hidden from your feed')
    await q('UPDATE post SET dismissed_at = NOW() WHERE id = ?', [p.id])
  }
  if ('pinned' in req.body) {
    if (req.body.pinned) await q('UPDATE post SET pinned = FALSE WHERE org_id <=> ?', [p.org_id])
    await q('UPDATE post SET pinned = ? WHERE id = ?', [!!req.body.pinned, p.id])
  }
  await log(p.org_id, req.actor, 'post.update', `Updated post "${snippet(p.body)}"${'pinned' in req.body ? (req.body.pinned ? ' (pinned)' : ' (unpinned)') : ''}${req.body.dismissed ? ' (hid the removed post from its feed)' : ''}`)
  res.json({ ok: true })
})

api.delete('/posts/:id', auth(), async (req, res) => {
  const p = await visiblePost(req, req.params.id)
  must(writer(req, p), 'Your role cannot manage posts', 403)
  const photos = await q('SELECT stored_name FROM post_photo WHERE post_id = ?', [p.id])
  await q('DELETE FROM post WHERE id = ?', [p.id])
  await Promise.all(photos.flatMap((x) => [x.stored_name, ...SIZES.map((w) => `sized/${x.stored_name}-${w}.webp`)]).map((n) => unlink(join(UPLOADS, n)).catch(() => {})))
  await log(p.org_id, req.actor, 'post.delete', `Deleted post "${snippet(p.body)}"`)
  res.json({ ok: true })
})

// OSA moderation: hide (with a reason the org sees) or restore
api.post('/posts/:id/hide', auth('admin'), need('act.posts_moderate'), async (req, res) => {
  const p = await visiblePost(req, req.params.id), reason = text(req.body.reason)
  if (req.body.restore) {
    await q('UPDATE post SET hidden_reason = NULL, hidden_by = NULL, dismissed_at = NULL WHERE id = ?', [p.id])
    if (p.org_id) await notify(p.org_id, `OSA restored your post "${snippet(p.body)}"`, `/feed?org=${p.org_id}#post-${p.id}`)
    await log(p.org_id, req.actor, 'post.restore', `Restored post "${snippet(p.body)}"`)
  } else {
    must(reason && reason.length <= 300, 'Give the reason the organization will see')
    await q('UPDATE post SET hidden_reason = ?, hidden_by = ? WHERE id = ?', [reason, req.user.name, p.id])
    if (p.org_id) await notify(p.org_id, `OSA hid your post "${snippet(p.body)}". Reason: ${reason}`, `/feed?org=${p.org_id}#post-${p.id}`)
    await log(p.org_id, req.actor, 'post.hide', `Hid post "${snippet(p.body)}": ${reason}`)
  }
  res.json({ ok: true })
})

// Organizations a member may speak as: their own and any other where the same student (by student ID) is an
// active member, in each case only if that role is the top role or has act.speak_as_org.
async function speakOrgs(u) {
  if (u.kind !== 'member') return []
  const rows = await q(`SELECT o.id, o.name, o.acronym, o.logo_file, r.is_system, r.perms FROM member m
    JOIN organization o ON o.id = m.org_id JOIN org_role r ON r.id = m.role_id
    WHERE m.is_active AND o.status <> 'inactive' AND (m.id = ? OR (m.student_id IS NOT NULL AND m.student_id = (SELECT student_id FROM member WHERE id = ?)))
    ORDER BY m.id = ? DESC, o.name`, [u.id, u.id, u.id])
  return rows.filter((r) => r.is_system || JSON.parse(r.perms).includes('act.speak_as_org')).map(({ id, name, acronym, logo_file }) => ({ id, name, acronym, logo_file }))
}
api.get('/me/speak-as', auth(), async (req, res) => res.json(await speakOrgs(req.user)))

// What an account shows as when it reacts or comments (Facebook-style "interact as"): body.as is the org id
// picked from speakOrgs, defaulting to the first one; with none, the member speaks as themselves. OSA staff speak as OSA.
const shownAs = async (req) => {
  const u = req.user
  if (u.kind === 'admin') return { org_id: null, as_org: 1, name: 'Office of Student Affairs', label: `Office of Student Affairs · ${u.name}` }
  const orgs = await speakOrgs(u)
  const o = orgs.find((x) => x.id === +req.body.as) || (req.body.as === 'me' ? null : orgs[0])
  return o ? { org_id: o.id, as_org: 1, name: o.name, label: `${o.name} · ${u.name}` } : { org_id: u.org_id, as_org: 0, name: `${u.name} of ${u.org_name}`, label: u.name }
}

async function openPost(req) {
  const p = await visiblePost(req, req.params.id)
  must(!p.hidden_reason, 'This post is hidden by OSA')
  return p
}

api.post('/posts/:id/react', auth(), async (req, res) => {
  const p = await openPost(req), kind = req.body.kind
  if (!kind) await q('DELETE FROM post_reaction WHERE post_id = ? AND actor = ?', [p.id, actorOf(req.user)])
  else {
    must(REACTIONS.includes(kind), 'Unknown reaction')
    await q('REPLACE INTO post_reaction SET ?', [{ post_id: p.id, actor: actorOf(req.user), actor_name: (await shownAs(req)).label, kind }])
  }
  res.json({ ok: true })
})

// React to one photo of the post (photo window); same rules as reacting to the post
api.post('/posts/:id/photos/:name/react', auth(), async (req, res) => {
  const p = await openPost(req), kind = req.body.kind
  const f = await one('SELECT id FROM post_photo WHERE post_id = ? AND stored_name = ?', [p.id, req.params.name])
  must(f, 'Photo not found', 404)
  if (!kind) await q('DELETE FROM post_photo_reaction WHERE photo_id = ? AND actor = ?', [f.id, actorOf(req.user)])
  else {
    must(REACTIONS.includes(kind), 'Unknown reaction')
    await q('REPLACE INTO post_photo_reaction SET ?', [{ photo_id: f.id, actor: actorOf(req.user), actor_name: (await shownAs(req)).label, kind }])
  }
  res.json({ ok: true })
})

api.post('/posts/:id/comments', auth(), async (req, res) => {
  const p = await openPost(req), body = text(req.body.body), parent_id = +req.body.parent_id || null
  must(body, 'Write a comment')
  must(body.length <= 2000, 'Keep comments under 2000 characters')
  const parent = parent_id && await one('SELECT id, post_id, parent_id, actor, org_id, author_name, body FROM post_comment WHERE id = ? AND post_id = ? AND parent_id IS NULL', [parent_id, p.id])
  must(!parent_id || parent, 'Reply to a comment on this post')
  const who = await shownAs(req)
  const id = (await q('INSERT INTO post_comment SET ?', [{ post_id: p.id, parent_id, actor: actorOf(req.user), org_id: who.org_id, as_org: who.as_org, author_name: req.user.name, body }])).insertId
  const from = who.name
  if (p.org_id && who.org_id !== p.org_id) await notify(p.org_id, `${from} commented on your post: "${snippet(body)}"`, `/feed?org=${p.org_id}#post-${p.id}`)
  if (parent?.org_id && parent.org_id !== who.org_id && parent.org_id !== p.org_id)
    await notify(parent.org_id, `${from} replied to your comment: "${snippet(body)}"`, `/feed?org=${p.org_id || 'osa'}#post-${p.id}`)
  res.json({ id })
})

async function myComment(req) {
  const c = await one('SELECT id, post_id, parent_id, actor, org_id, author_name, body FROM post_comment WHERE id = ?', [req.params.id])
  must(c, 'Comment not found', 404)
  return { c, p: await visiblePost(req, c.post_id) }
}

api.put('/comments/:id', auth(), async (req, res) => {
  const { c } = await myComment(req), body = text(req.body.body)
  must(c.actor === actorOf(req.user), 'You can only edit your own comments', 403)
  must(body && body.length <= 2000, 'Write a comment (up to 2000 characters)')
  await q('UPDATE post_comment SET body = ?, edited_at = NOW() WHERE id = ?', [body, c.id])
  res.json({ ok: true })
})

// Authors remove their own; the post's org (with post rights) and OSA moderators remove any, and that is logged
api.delete('/comments/:id', auth(), async (req, res) => {
  const { c, p } = await myComment(req), own = c.actor === actorOf(req.user)
  must(own || writer(req, p) || moderator(req), 'You cannot remove this comment', 403)
  await q('DELETE FROM post_comment WHERE id = ?', [c.id])
  if (!own) await log(p.org_id, req.actor, 'comment.remove', `Removed a comment by ${c.author_name} on "${snippet(p.body)}": "${snippet(c.body)}"`)
  res.json({ ok: true })
})

// ---------- organization portal ----------
const org = express.Router()
api.use('/org', auth('member'), org)
const mine = (req) => req.user.org_id

// ?year= scopes files and activities to one school year (default: the current one)
org.get('/overview', async (req, res) => {
  const id = mine(req)
  const y = req.query.year ? await one('SELECT id, starts_on, ends_on FROM school_year WHERE id = ?', [req.query.year]) : await currentYear()
  const yid = y?.id || '', from = y?.starts_on || '1000-01-01', to = y?.ends_on || '9999-12-31'
  res.json({
    org: await one('SELECT id, name, acronym, org_type, description, adviser, mission, how_to_join, contact, socials, logo_file, banner_file, status, created_at FROM organization WHERE id = ?', [id]),
    notifications: await q('SELECT id, org_id, message, link, read_at, created_at FROM notification WHERE org_id = ? ORDER BY id DESC LIMIT 30', [id]),
    announcements: can(req, 'view.announcements') ? await orgNotices(req.user) : [],
    followers: { total: (await one('SELECT COUNT(*) n FROM org_follows WHERE org_id = ?', [id])).n, weekly: await followerSeries(id) },
    year: yid,
    files: can(req, 'view.files') ? await q(`SELECT s.status, COUNT(*) n FROM submission s LEFT JOIN org_term t ON t.id = s.term_id LEFT JOIN activity a ON a.id = s.activity_id
      WHERE s.org_id = ? AND (t.school_year = ? OR a.start_date BETWEEN ? AND ?) GROUP BY s.status`, [id, yid, from, to]) : [],
    activities: can(req, 'view.activities') ? await q('SELECT status, COUNT(*) n FROM activity WHERE org_id = ? AND start_date BETWEEN ? AND ? GROUP BY status', [id, from, to]) : [],
    missingPds: can(req, 'view.members') ? (await one('SELECT COUNT(*) n FROM member WHERE org_id = ? AND is_active AND pds_file_id IS NULL', [id])).n : 0,
  })
})

org.post('/notifications/read', async (req, res) => {
  await q('UPDATE notification SET read_at = NOW() WHERE org_id = ? AND read_at IS NULL', [mine(req)])
  res.json({ ok: true })
})

org.put('/profile', headOnly, async (req, res) => {
  const o = await one('SELECT id, name, acronym, org_type, description, adviser, mission, how_to_join, contact, socials, logo_file, banner_file, status, created_at FROM organization WHERE id = ?', [mine(req)])
  const next = Object.fromEntries(['acronym', 'description', 'adviser', 'mission', 'how_to_join', 'contact'].map((k) => [k, text(req.body[k]) || null]))
  // socials: only known networks, only http(s) links, so the public page never renders a javascript: URL
  const socials = Object.fromEntries(SOCIALS.map(([k]) => [k, text(req.body.socials?.[k])]).filter(([, v]) => v))
  for (const [k, v] of Object.entries(socials)) must(/^https?:\/\/\S+$/i.test(v) && v.length <= 300, `${SOCIALS.find(([s]) => s === k)[1]} link must start with https://`)
  next.socials = Object.keys(socials).length ? JSON.stringify(socials) : null
  await q('UPDATE organization SET ? WHERE id = ?', [next, o.id])
  await log(o.id, req.actor, 'org.profile', `Updated profile: ${Object.keys(next).filter((k) => next[k] !== o[k]).join(', ') || 'no changes'}`)
  res.json({ ok: true })
})

// Logo or header image for the public profile (PNG or JPG only)
org.post('/profile/:kind', headOnly, upload.single('image'), async (req, res) => {
  const col = { logo: 'logo_file', banner: 'banner_file' }[req.params.kind]
  const okImage = col && req.file && ['image/png', 'image/jpeg'].includes(req.file.mimetype)
  if (!okImage && req.file) await unlink(req.file.path).catch(() => {}) // don't keep rejected uploads
  must(col, 'Unknown image', 404)
  must(okImage, 'Upload a PNG or JPG image')
  const o = await one(`SELECT ${col} old FROM organization WHERE id = ?`, [mine(req)])
  await q(`UPDATE organization SET ${col} = ? WHERE id = ?`, [req.file.filename, mine(req)])
  if (o.old) await unlink(join(UPLOADS, o.old)).catch(() => {}) // drop the replaced image
  await log(mine(req), req.actor, 'org.profile', `Updated ${req.params.kind} image`)
  res.json({ ok: true })
})

// Requirement files
// ?year= keeps one school year's files
org.get('/submissions', need('view.files'), async (req, res) => res.json(req.query.year
  ? await submissionsWhere('s.org_id = ? AND s.school_year = ?', [mine(req), req.query.year])
  : await submissionsWhere('s.org_id = ?', [mine(req)])))

org.post('/submissions', need('act.files_submit'), upload.single('file'), async (req, res) => {
  const name = text(req.body.requirement_name)
  must(await one('SELECT id FROM requirement WHERE name = ?', [name]), 'Pick a requirement from the list')
  const activity_id = +req.body.activity_id || null, member_id = +req.body.member_id || null
  // Accreditation files go to a term (the given one, else this year's) and must be on that term's checklist
  let term_id = null
  if (!activity_id) {
    const t = req.body.term_id ? await termById(+req.body.term_id) : await one('SELECT t.id, t.org_id, t.school_year, t.track, t.status, y.is_current, y.renewal_open FROM org_term t JOIN school_year y ON y.id = t.school_year AND y.is_current WHERE t.org_id = ?', [mine(req)])
    must(t && t.org_id === mine(req), 'Your organization has no accreditation record for this school year')
    must(yearOpen(t), `A.Y. ${t.school_year} is closed. Its files can no longer change.`)
    must(await one('SELECT id FROM requirement WHERE name = ? AND category = ?', [name, `accreditation_${t.track}`]), 'That requirement is not on this year\'s checklist')
    term_id = t.id
  }
  if (activity_id) must(await one('SELECT id FROM activity WHERE id = ? AND org_id = ?', [activity_id, mine(req)]), 'Activity not found')
  if (member_id) must(await one('SELECT id FROM member WHERE id = ? AND org_id = ?', [member_id, mine(req)]), 'Member not found')
  const file_id = await saveFile(req.file, mine(req))
  const id = (await q('INSERT INTO submission SET ?', [{ org_id: mine(req), term_id, requirement_name: name, activity_id, member_id, file_id, submitted_by: req.user.name }])).insertId
  await log(mine(req), req.actor, 'file.submit', `Submitted "${name}" (${req.file.originalname})`)
  res.json({ id })
})

org.post('/submissions/:id/file', need('act.files_submit'), upload.single('file'), async (req, res) => {
  const s = await one('SELECT id, org_id, term_id, requirement_name, activity_id, member_id, file_id, status, remarks, submitted_by, reviewed_by, created_at, updated_at FROM submission WHERE id = ? AND org_id = ?', [req.params.id, mine(req)])
  must(s, 'Not found', 404)
  must(s.status !== 'approved', 'Approved files are locked')
  if (s.term_id) must(yearOpen(await termById(s.term_id)), 'That school year is closed. Its files can no longer change.')
  const file_id = await saveFile(req.file, mine(req))
  await q("UPDATE submission SET file_id = ?, status = 'to_review', submitted_by = ? WHERE id = ?", [file_id, req.user.name, s.id])
  await log(mine(req), req.actor, 'file.resubmit', `Re-submitted "${s.requirement_name}" (${req.file.originalname})`)
  res.json({ ok: true })
})

// Activities
const activityList = (where, args) => q(`SELECT a.id, a.title, a.activity_type, a.location, a.venue_name, a.venue_unlisted, a.start_date, a.end_date,
    a.status, a.step_index, a.published_at, a.reject_reason, a.reported_at, a.org_id, a.created_at, o.name org_name
  FROM activity a JOIN organization o ON o.id = a.org_id WHERE ${where} ORDER BY a.created_at DESC`, args)

org.get('/activities', need('view.activities'), async (req, res) => res.json({ list: await activityList('a.org_id = ?', [mine(req)]), steps: await steps() }))
org.get('/activities/:id', need('view.activities'), async (req, res) => res.json(await activityDetail(req.params.id, mine(req))))

async function activityFields(body) {
  const f = {
    title: text(body.title), activity_type: body.activity_type, location: body.location,
    start_date: body.start_date, end_date: body.end_date || body.start_date, description: text(body.description) || null,
    venue_name: text(body.venue_name), venue_unlisted: false, address: null, lat: null, lng: null, place_id: null,
  }
  must(f.title, 'Give the activity a title')
  must(['departmental', 'organization'].includes(f.activity_type), 'Pick an activity type')
  must(/^\d{4}-\d{2}-\d{2}$/.test(f.start_date || '') && f.end_date >= f.start_date, 'Check the dates')
  if (f.location === 'in') {
    // Strict venue: exact match to the list, or an explicitly unlisted in-campus venue for admins to verify.
    const listed = await one('SELECT name FROM venue WHERE is_active AND name = ?', [f.venue_name])
    must(listed || (body.venue_unlisted && f.venue_name), 'Pick a venue from the list, or choose "Other in-campus venue"')
    f.venue_unlisted = !listed
  } else {
    must(f.location === 'out', 'Pick in campus or outside campus')
    must(f.venue_name && Number.isFinite(+body.lat) && Number.isFinite(+body.lng) && body.lat !== '' && body.lat != null, 'Pin the location on the map')
    Object.assign(f, { address: text(body.address) || null, lat: +body.lat, lng: +body.lng, place_id: text(String(body.place_id ?? '')) || null })
  }
  return f
}

org.post('/activities', need('act.activities_manage'), async (req, res) => {
  const f = await activityFields(req.body)
  const id = (await q('INSERT INTO activity SET ?', [{ ...f, org_id: mine(req), created_by: req.user.id }])).insertId
  await log(mine(req), req.actor, 'activity.create', `Requested "${f.title}" at ${f.venue_name}${f.venue_unlisted ? ' (unlisted)' : ''}`)
  res.json({ id })
})

org.put('/activities/:id', need('act.activities_manage'), async (req, res) => {
  const a = await one('SELECT id, org_id, title, activity_type, location, venue_name, venue_unlisted, address, lat, lng, place_id, start_date, end_date, description, poster_file, status, step_index, published_at, reject_reason, report_summary, report_participants, report_file_id, reported_at, created_by, created_at FROM activity WHERE id = ? AND org_id = ?', [req.params.id, mine(req)])
  must(a, 'Not found', 404)
  must(a.status === 'to_revise', 'Only activities returned for revision can be edited')
  const f = await activityFields(req.body)
  await q("UPDATE activity SET ?, status = 'pending', step_index = 0, published_at = NULL WHERE id = ?", [f, a.id])
  await q("INSERT INTO approval (activity_id, step_name, action, actor) VALUES (?, 'Resubmitted', 'resubmitted', ?)", [a.id, req.actor])
  await log(mine(req), req.actor, 'activity.resubmit', `Revised and resubmitted "${f.title}"`)
  res.json({ ok: true })
})

// Event poster shown on the public events list and event page (PNG or JPG only)
org.post('/activities/:id/poster', need('act.activities_manage'), upload.single('image'), async (req, res) => {
  const a = await one('SELECT id, poster_file FROM activity WHERE id = ? AND org_id = ?', [req.params.id, mine(req)])
  const okImage = a && req.file && ['image/png', 'image/jpeg'].includes(req.file.mimetype)
  if (!okImage && req.file) await unlink(req.file.path).catch(() => {}) // don't keep rejected uploads
  must(a, 'Activity not found', 404)
  must(okImage, 'Upload a PNG or JPG image')
  await q('UPDATE activity SET poster_file = ? WHERE id = ?', [req.file.filename, a.id])
  if (a.poster_file) await unlink(join(UPLOADS, a.poster_file)).catch(() => {})
  await log(mine(req), req.actor, 'activity.poster', `Updated poster for EVT-${String(a.id).padStart(4, '0')}`)
  res.json({ ok: true })
})

org.post('/activities/:id/report', need('act.activities_manage'), upload.single('file'), async (req, res) => {
  const a = await one('SELECT id, org_id, title, activity_type, location, venue_name, venue_unlisted, address, lat, lng, place_id, start_date, end_date, description, poster_file, status, step_index, published_at, reject_reason, report_summary, report_participants, report_file_id, reported_at, created_by, created_at FROM activity WHERE id = ? AND org_id = ?', [req.params.id, mine(req)])
  must(a && a.status === 'approved', 'Only approved activities take an accomplishment report')
  must(a.end_date <= new Date().toISOString().slice(0, 10), 'File the accomplishment report after the event')
  must(text(req.body.summary), 'Write a short summary')
  const file_id = await saveFile(req.file, mine(req))
  await q('UPDATE activity SET report_summary = ?, report_participants = ?, report_file_id = ?, reported_at = NOW() WHERE id = ?',
    [text(req.body.summary), +req.body.participants || null, file_id, a.id])
  await log(mine(req), req.actor, 'activity.report', `Filed accomplishment report for "${a.title}"`)
  res.json({ ok: true })
})

// Members
org.get('/members', need('view.members'), async (req, res) => {
  res.json(await q(`SELECT m.id, m.full_name, m.student_id, m.email, m.position, m.parent_id, m.pds_file_id, m.username IS NOT NULL has_login, m.username,
      r.id role_id, r.name role_name, r.rank_no, r.is_system
    FROM member m JOIN org_role r ON r.id = m.role_id WHERE m.org_id = ? AND m.is_active ORDER BY r.rank_no, m.full_name`, [mine(req)]))
})

const pdfOnly = (f) => must(f && f.mimetype === 'application/pdf', 'The Personal Data Sheet must be a PDF')

org.post('/members', need('act.members_manage'), upload.single('pds'), async (req, res) => {
  const full_name = text(req.body.full_name)
  must(full_name, 'Enter the member name')
  pdfOnly(req.file)
  const role = await one('SELECT id FROM org_role WHERE org_id = ? AND is_default', [mine(req)])
  const pds_file_id = await saveFile(req.file, mine(req))
  const id = (await q('INSERT INTO member SET ?', [{
    org_id: mine(req), full_name, student_id: text(req.body.student_id) || null, email: text(req.body.email) || null,
    position: text(req.body.position) || 'Member', role_id: role.id, pds_file_id,
  }])).insertId
  await log(mine(req), req.actor, 'member.add', `Added member ${full_name}`)
  res.json({ id })
})

async function myMember(req) {
  const m = await one('SELECT m.id, m.org_id, m.full_name, m.position, m.parent_id, m.username, r.rank_no, r.is_system FROM member m JOIN org_role r ON r.id = m.role_id WHERE m.id = ? AND m.org_id = ? AND m.is_active', [req.params.id, mine(req)])
  must(m, 'Member not found', 404)
  return m
}

org.put('/members/:id', async (req, res) => {
  const m = await myMember(req)
  const b = req.body, changes = {}
  if (['full_name', 'student_id', 'email'].some((k) => k in b)) {
    must(can(req, 'act.members_manage'), 'Your role cannot edit member details', 403)
    Object.assign(changes, { full_name: text(b.full_name) || m.full_name, student_id: text(b.student_id) || null, email: text(b.email) || null })
  }
  if (['position', 'parent_id'].some((k) => k in b)) {
    must(can(req, 'act.profile_edit') || can(req, 'act.members_manage'), 'Your role cannot edit the Organization Chart', 403)
    const parent = +b.parent_id || null
    must(parent !== m.id, 'A member cannot report to themselves')
    if (parent) must(await one('SELECT id FROM member WHERE id = ? AND org_id = ? AND is_active', [parent, mine(req)]), 'Pick a member from this organization')
    Object.assign(changes, { position: text(b.position) || m.position, parent_id: parent })
  }
  must(Object.keys(changes).length, 'Nothing to change')
  await q('UPDATE member SET ? WHERE id = ?', [changes, m.id])
  await log(mine(req), req.actor, 'member.update', `Updated ${m.full_name}: ${Object.keys(changes).join(', ')}`)
  res.json({ ok: true })
})

org.post('/members/:id/pds', need('act.members_manage'), upload.single('pds'), async (req, res) => {
  const m = await myMember(req)
  pdfOnly(req.file)
  await q('UPDATE member SET pds_file_id = ? WHERE id = ?', [await saveFile(req.file, mine(req)), m.id])
  await log(mine(req), req.actor, 'member.pds', `Uploaded Personal Data Sheet for ${m.full_name}`)
  res.json({ ok: true })
})

org.post('/members/:id/login', need('act.members_manage'), async (req, res) => {
  const m = await myMember(req)
  must(req.user.is_system || req.user.rank_no < m.rank_no || m.id === req.user.id, 'You can only manage members ranked below you', 403)
  const username = text(req.body.username) || m.username
  must(/^[\w.@-]{3,50}$/.test(username || ''), 'Username: 3 to 50 letters, numbers, dots or dashes')
  must(!(await one('SELECT id FROM member WHERE username = ? AND id <> ? UNION SELECT id FROM admin WHERE username = ?', [username, m.id, username])), 'That username is taken')
  await q('UPDATE member SET username = ? WHERE id = ?', [username, m.id])
  const link = await passwordLink(req, 'member', m.id, m.username ? 'reset' : 'setup')
  await log(mine(req), req.actor, 'member.login', `Issued portal sign-in for ${m.full_name} (${username})`)
  res.json({ username, ...link })
})

org.delete('/members/:id', need('act.members_manage'), async (req, res) => {
  const m = await myMember(req)
  must(!m.is_system, 'The top leader cannot be removed', 403)
  must(req.user.is_system || req.user.rank_no < m.rank_no, 'You can only remove members ranked below you', 403)
  await q('UPDATE member SET is_active = FALSE, parent_id = NULL WHERE id = ?', [m.id])
  await q('UPDATE member SET parent_id = ? WHERE parent_id = ?', [m.parent_id, m.id])
  await log(mine(req), req.actor, 'member.remove', `Removed ${m.full_name}`)
  res.json({ ok: true })
})

mountRoles(org, { table: 'org_role', people: 'member', cat: ORG_PERMS, scope: (req) => ({ sql: 'org_id = ?', args: [mine(req)] }), orgOf: mine })


// Change log page: ?actor= (name contains), ?action= (type, e.g. post or post.create), ?from=&to= (YYYY-MM-DD), ?page= (50 a page)
async function logPage(req, scopeSql, args) {
  const f = req.query, where = [scopeSql]
  const types = (await q(`SELECT DISTINCT SUBSTRING_INDEX(l.action, '.', 1) t FROM change_log l WHERE ${scopeSql} ORDER BY t`, args)).map((r) => r.t)
  args = [...args]
  if (text(f.actor)) { where.push('l.actor LIKE ?'); args.push(`%${text(f.actor).replace(/[%_\\]/g, '\\$&')}%`) }
  if (/^[a-z_]+(\.[a-z_]+)?$/.test(f.action || '')) { where.push(f.action.includes('.') ? 'l.action = ?' : 'l.action LIKE ?'); args.push(f.action.includes('.') ? f.action : f.action + '.%') }
  if (/^\d{4}-\d{2}-\d{2}$/.test(f.from || '')) { where.push('l.created_at >= ?'); args.push(f.from) }
  if (/^\d{4}-\d{2}-\d{2}$/.test(f.to || '')) { where.push('l.created_at < ? + INTERVAL 1 DAY'); args.push(f.to) }
  const page = Math.max(1, Math.floor(+f.page) || 1)
  const rows = await q(`SELECT l.id, l.org_id, l.actor, l.actor_role, l.action, l.target_type, l.target_id, l.details, l.ip, l.created_at, o.name org_name
    FROM change_log l LEFT JOIN organization o ON o.id = l.org_id WHERE ${where.join(' AND ')} ORDER BY l.id DESC LIMIT 51 OFFSET ${(page - 1) * 50}`, args)
  return { items: rows.slice(0, 50), more: rows.length > 50, page, types }
}
// Org log: this org's own changes, plus OSA outcomes that affect it (moderation, status); the IP is OSA-only
org.get('/logs', need('view.logs'), async (req, res) => {
  const r = await logPage(req, 'l.org_id = ?', [mine(req)])
  res.json({ ...r, items: r.items.map(({ ip, ...x }) => x) })
})

// ---------- administration portal ----------
const adm = express.Router()
api.use('/admin', auth('admin'), adm)

// Can this admin act on the activity's current routing step?
const canRoute = (req, a, list) => {
  const step = list[a.step_index]
  return a.status === 'pending' && step && can(req, 'act.activities_route') && (req.user.is_system || !step.admin_role_id || step.admin_role_id === req.user.role_id)
}

adm.get('/overview', async (req, res) => {
  const list = await steps()
  const pending = await q("SELECT id, step_index, status FROM activity WHERE status = 'pending'")
  res.json({
    toReview: (await one("SELECT COUNT(*) n FROM submission WHERE status = 'to_review'")).n,
    files: await q('SELECT status, COUNT(*) n FROM submission GROUP BY status'),
    myQueue: pending.filter((a) => canRoute(req, a, list)).length,
    orgs: await q('SELECT status, COUNT(*) n FROM organization GROUP BY status'),
    upcoming: (await one('SELECT COUNT(*) n FROM activity WHERE published_at IS NOT NULL AND status <> "rejected" AND end_date >= CURDATE()')).n,
    unlistedVenues: (await one("SELECT COUNT(*) n FROM activity WHERE venue_unlisted AND status = 'pending'")).n,
    topFollowed: await q(`SELECT o.id, o.name, o.acronym, o.logo_file, COUNT(f.id) followers,
        SUM(f.created_at > NOW() - INTERVAL 30 DAY) new_30d
      FROM organization o JOIN org_follows f ON f.org_id = o.id WHERE o.status = 'accredited' GROUP BY o.id ORDER BY followers DESC, o.name LIMIT 5`),
    openFlags: (await one("SELECT COUNT(DISTINCT post_id) n FROM post_flags WHERE status = 'open'")).n,
  })
})

adm.get('/submissions', need('view.org_files'), async (req, res) => {
  const f = [['s.status = ?', req.query.status], ['s.school_year = ?', req.query.year]].filter(([, v]) => v)
  res.json(await submissionsWhere(f.map(([w]) => w).join(' AND ') || '1=1', f.map(([, v]) => v)))
})

adm.get('/submissions/:id', need('view.org_files'), async (req, res) => {
  const [s] = await submissionsWhere('s.id = ?', [req.params.id])
  must(s, 'File not found', 404)
  res.json(s)
})

adm.put('/submissions/:id', need('act.files_review'), async (req, res) => {
  const s = await one('SELECT id, org_id, requirement_name, activity_id, member_id, file_id, status, remarks, submitted_by, reviewed_by, created_at, updated_at FROM submission WHERE id = ?', [req.params.id])
  must(s, 'Not found', 404)
  must(STATUS_LABEL[req.body.status], 'Pick To Review, To Revise or Approved')
  const remarks = text(req.body.remarks) || null
  await q('UPDATE submission SET status = ?, remarks = ?, reviewed_by = ? WHERE id = ?', [req.body.status, remarks, req.user.name, s.id])
  const msg = `"${s.requirement_name}" is now ${STATUS_LABEL[req.body.status]}${remarks ? `: ${remarks}` : ''}`
  await notify(s.org_id, msg, '/org/files')
  await log(s.org_id, req.actor, 'file.review', msg)
  res.json({ ok: true })
})

adm.get('/activities', need('view.activities'), async (req, res) => {
  const list = await steps()
  res.json({ list: (await activityList('1=1', [])).map((a) => ({ ...a, can_act: canRoute(req, a, list) })), steps: list })
})

adm.get('/activities/:id', need('view.activities'), async (req, res) => {
  const a = await activityDetail(req.params.id)
  res.json({ ...a, can_act: canRoute(req, a, a.steps) })
})

adm.post('/activities/:id/decide', need('act.activities_route'), async (req, res) => {
  const list = await steps()
  const a = await one('SELECT id, org_id, title, activity_type, location, venue_name, venue_unlisted, address, lat, lng, place_id, start_date, end_date, description, poster_file, status, step_index, published_at, reject_reason, report_summary, report_participants, report_file_id, reported_at, created_by, created_at FROM activity WHERE id = ?', [req.params.id])
  must(a, 'Not found', 404)
  must(canRoute(req, a, list), 'This step is not yours to act on', 403)
  const step = list[a.step_index], reason = text(req.body.reason)
  const action = req.body.action
  must(['approve', 'revise', 'reject'].includes(action), 'Unknown action')
  must(action !== 'reject' || reason, 'A reason is required to reject')
  if (action === 'approve') {
    // every required document must be in and approved first (participant documents too, for trips outside campus)
    const reqs = await q('SELECT name, category FROM requirement WHERE category IN (?)', [a.location === 'in' ? ['activity_in'] : ['activity_out_org', 'activity_out_individual']])
    const subs = await q('SELECT requirement_name, member_id, status FROM submission WHERE activity_id = ?', [a.id])
    const members = [...new Set(subs.filter((s) => s.member_id).map((s) => s.member_id))]
    const missing = reqs.flatMap((r) => (r.category === 'activity_out_individual' ? members : [null])
      .filter((m) => !subs.some((s) => s.requirement_name === r.name && (s.member_id || null) === m && s.status === 'approved')).map(() => r.name))
    must(!missing.length, `Approve the required documents first: ${[...new Set(missing)].join(', ')}`)
    const next = a.step_index + 1
    const publishes = step.publishes || (!list.some((s) => s.publishes) && next === list.length)
    await q('UPDATE activity SET step_index = ?, status = ?, published_at = IF(?, NOW(), published_at) WHERE id = ?',
      [next, next >= list.length ? 'approved' : 'pending', publishes, a.id])
  } else {
    await q('UPDATE activity SET status = ?, reject_reason = ?, published_at = NULL WHERE id = ?', [action === 'reject' ? 'rejected' : 'to_revise', reason || null, a.id])
  }
  const verb = { approve: 'approved', revise: 'to_revise', reject: 'rejected' }[action]
  await q('INSERT INTO approval (activity_id, step_name, action, actor, reason) VALUES (?,?,?,?,?)', [a.id, step.name, verb, req.actor, reason || null])
  const msg = `"${a.title}": ${step.name} ${{ approve: 'approved', revise: 'returned it for revision', reject: 'rejected it' }[action]}${reason ? `. Reason: ${reason}` : ''}`
  await notify(a.org_id, msg, `/org/activities/${a.id}`)
  await log(a.org_id, req.actor, `activity.${verb}`, msg)
  res.json({ ok: true })
})

// Send an activity back to an earlier step (undo an approval). Only the role that owns that step, or the system role.
// The activity is unpublished until it is approved again.
adm.post('/activities/:id/revert', need('act.activities_route'), async (req, res) => {
  const list = await steps()
  const a = await one('SELECT id, org_id, title, step_index, status FROM activity WHERE id = ?', [req.params.id])
  must(a, 'Not found', 404)
  const to = Math.floor(+req.body.step), step = list[to]
  must(step && to < a.step_index, 'Pick a step that is already done')
  must(req.user.is_system || !step.admin_role_id || step.admin_role_id === req.user.role_id, 'Only the role for this step can revert it', 403)
  await q("UPDATE activity SET step_index = ?, status = 'pending', reject_reason = NULL, published_at = NULL WHERE id = ?", [to, a.id])
  await q("INSERT INTO approval (activity_id, step_name, action, actor, reason) VALUES (?,?, 'reverted', ?,?)", [a.id, step.name, req.actor, text(req.body.reason) || null])
  const msg = `"${a.title}" was sent back to ${step.name}`
  await notify(a.org_id, msg, `/org/activities/${a.id}`)
  await log(a.org_id, req.actor, 'activity.reverted', msg)
  res.json({ ok: true })
})

adm.post('/activities/:id/add-venue', need('act.settings_edit'), async (req, res) => {
  const a = await one('SELECT id, org_id, title, activity_type, location, venue_name, venue_unlisted, address, lat, lng, place_id, start_date, end_date, description, poster_file, status, step_index, published_at, reject_reason, report_summary, report_participants, report_file_id, reported_at, created_by, created_at FROM activity WHERE id = ? AND venue_unlisted', [req.params.id])
  must(a, 'No unlisted venue on this activity')
  await q('INSERT IGNORE INTO venue (name) VALUES (?)', [a.venue_name])
  await q('UPDATE activity SET venue_unlisted = FALSE WHERE venue_name = ? AND location = "in"', [a.venue_name])
  await log(null, req.actor, 'venue.add', `Added "${a.venue_name}" to the official venue list`)
  res.json({ ok: true })
})

// Organizations. Accounts are issued by OSA only (spec 4.1 A).
adm.get('/orgs', need('view.orgs'), async (req, res) => {
  res.json(await q(`SELECT o.id, o.name, o.acronym, o.org_type, o.description, o.adviser, o.mission, o.how_to_join, o.contact, o.socials, o.logo_file, o.banner_file, o.status, o.created_at, m.full_name leader, m.username leader_username, m.email leader_email,
      (SELECT COUNT(*) FROM member x WHERE x.org_id = o.id AND x.is_active) members
    FROM organization o LEFT JOIN org_role r ON r.org_id = o.id AND r.is_system LEFT JOIN member m ON m.role_id = r.id AND m.is_active
    ORDER BY o.name`))
})

adm.get('/orgs/:id/members', need('view.orgs'), async (req, res) => {
  // Personal details only for roles with view.pds
  const personal = can(req, 'view.pds') ? 'm.student_id, m.email, m.pds_file_id,' : ''
  res.json(await q(`SELECT m.id, m.full_name, ${personal} m.position, m.parent_id, r.name role_name, r.rank_no
    FROM member m JOIN org_role r ON r.id = m.role_id WHERE m.org_id = ? AND m.is_active ORDER BY r.rank_no, m.full_name`, [req.params.id]))
})

adm.post('/orgs', need('act.orgs_manage'), async (req, res) => {
  const b = req.body, name = text(b.name), leader = text(b.leader_name), username = text(b.leader_username)
  must(name && leader, 'Enter the organization and leader names')
  must(/^[\w.@-]{3,50}$/.test(username), 'Leader username: 3 to 50 letters, numbers, dots or dashes')
  must(!(await one('SELECT id FROM organization WHERE name = ?', [name])), 'That organization already exists')
  must(!(await one('SELECT id FROM member WHERE username = ? UNION SELECT id FROM admin WHERE username = ?', [username, username])), 'That username is taken')
  const id = (await q('INSERT INTO organization SET ?', [{ name, acronym: text(b.acronym) || null, org_type: text(b.org_type) || 'academic', adviser: text(b.adviser) || null }])).insertId
  const lead = (await q('INSERT INTO org_role SET ?', [{ org_id: id, name: text(b.leader_title) || 'President', rank_no: 0, perms: '[]', is_system: true }])).insertId
  await q('INSERT INTO org_role SET ?', [{ org_id: id, name: 'Member', rank_no: 9, perms: JSON.stringify(['view.activities', 'view.announcements', 'view.posts']), is_default: true }])
  const cur = await currentYear()
  if (cur) await q('INSERT INTO org_term SET ?', [{ org_id: id, school_year: cur.id, track: 'new' }])
  const leadId = (await q('INSERT INTO member SET ?', [{ org_id: id, full_name: leader, email: text(b.leader_email) || null, student_id: text(b.leader_student_id) || null, position: text(b.leader_title) || 'President', role_id: lead, username }])).insertId
  await log(id, req.actor, 'org.create', `Created organization "${name}" and issued an account to ${leader} (${username})`)
  res.json({ id, username, email: text(b.leader_email), ...(await passwordLink(req, 'member', leadId, 'setup')) })
})

adm.put('/orgs/:id', need('act.orgs_manage'), async (req, res) => {
  const o = await one('SELECT id, name, acronym, org_type, description, adviser, mission, how_to_join, contact, socials, logo_file, banner_file, status, created_at FROM organization WHERE id = ?', [req.params.id])
  must(o, 'Not found', 404)
  must(['pending', 'accredited', 'inactive'].includes(req.body.status), 'Pick a status')
  await q('UPDATE organization SET status = ? WHERE id = ?', [req.body.status, o.id])
  // the standing and this year's accreditation are the same decision
  await q('UPDATE org_term t JOIN school_year y ON y.id = t.school_year AND y.is_current SET t.status = ? WHERE t.org_id = ?', [req.body.status, o.id])
  await notify(o.id, `Organization status changed to ${req.body.status}`)
  await log(o.id, req.actor, 'org.status', `${o.name}: ${o.status} -> ${req.body.status}`)
  res.json({ ok: true })
})

adm.post('/orgs/:id/reset-password', need('act.orgs_manage'), async (req, res) => {
  const m = await one('SELECT m.id, m.org_id, m.full_name, m.username, m.email FROM member m JOIN org_role r ON r.id = m.role_id AND r.is_system WHERE m.org_id = ? AND m.is_active', [req.params.id])
  must(m, 'This organization has no leader account')
  const link = await passwordLink(req, 'member', m.id, 'reset')
  await log(m.org_id, req.actor, 'org.password', `Issued a password reset link for the leader account (${m.username})`, m.id)
  res.json({ username: m.username, email: m.email, ...link })
})

// Staff
adm.get('/staff', need('view.staff'), async (req, res) => {
  res.json(await q(`SELECT a.id, a.username, a.display_name, a.email, a.is_active, a.created_at, r.id role_id, r.name role_name, r.rank_no, r.is_system
    FROM admin a JOIN admin_role r ON r.id = a.role_id ORDER BY a.is_active DESC, r.rank_no, a.display_name`))
})

adm.post('/staff', need('act.staff_manage'), async (req, res) => {
  const username = text(req.body.username), display_name = text(req.body.display_name)
  must(display_name && /^[\w.@-]{3,50}$/.test(username), 'Enter a name and a username (3 to 50 letters, numbers, dots or dashes)')
  must(!(await one('SELECT id FROM member WHERE username = ? UNION SELECT id FROM admin WHERE username = ?', [username, username])), 'That username is taken')
  const role = await one('SELECT id, name, rank_no, is_system FROM admin_role WHERE id = ?', [req.body.role_id])
  must(role && !role.is_system && (req.user.is_system || req.user.rank_no < role.rank_no), 'Pick a role ranked below yours')
  // Unusable random hash until the person sets their own password from the setup link
  const newId = (await q('INSERT INTO admin SET ?', [{ username, display_name, email: text(req.body.email) || null, role_id: role.id, password_hash: hashPassword(randomBytes(32).toString('hex')) }])).insertId
  await log(null, req.actor, 'staff.create', `Created admin ${display_name} (${username}) as ${role.name}`)
  res.json({ username, email: text(req.body.email), ...(await passwordLink(req, 'admin', newId, 'setup')) })
})

adm.put('/staff/:id/active', need('act.staff_manage'), async (req, res) => {
  const a = await one('SELECT a.id, a.display_name, r.rank_no, r.is_system FROM admin a JOIN admin_role r ON r.id = a.role_id WHERE a.id = ?', [req.params.id])
  must(a && !a.is_system && a.id !== req.user.id, 'This account cannot be disabled', 403)
  must(req.user.is_system || req.user.rank_no < a.rank_no, 'You can only manage staff ranked below you', 403)
  await q('UPDATE admin SET is_active = ? WHERE id = ?', [!!req.body.active, a.id])
  await log(null, req.actor, 'staff.active', `${req.body.active ? 'Enabled' : 'Disabled'} ${a.display_name}`)
  res.json({ ok: true })
})

// Password reset for a staff account: a one-time link, never a password
adm.post('/staff/:id/reset', need('act.staff_manage'), async (req, res) => {
  const a = await one('SELECT a.id, a.username, a.display_name, a.email, r.rank_no, r.is_system FROM admin a JOIN admin_role r ON r.id = a.role_id WHERE a.id = ? AND a.is_active', [req.params.id])
  must(a, 'Not found', 404)
  must(req.user.is_system || (!a.is_system && req.user.rank_no < a.rank_no), 'You can only reset staff ranked below you', 403)
  const link = await passwordLink(req, 'admin', a.id, 'reset')
  await log(null, req.actor, 'staff.reset', `Issued a password reset link for ${a.display_name} (${a.username})`, a.id)
  res.json({ username: a.username, email: a.email, ...link })
})

mountRoles(adm, { table: 'admin_role', people: 'admin', cat: ADMIN_PERMS, scope: () => ({ sql: '1=1', args: [] }), orgOf: () => null })

// Settings: venues, templates, routing
adm.get('/venues', need('view.settings'), async (req, res) => res.json(await q('SELECT id, name, held_by_osa, is_active FROM venue ORDER BY is_active DESC, name')))

adm.post('/venues', need('act.settings_edit'), async (req, res) => {
  const name = text(req.body.name)
  must(name, 'Enter a venue name')
  must(!(await one('SELECT id FROM venue WHERE name = ?', [name])), 'That venue already exists')
  await q('INSERT INTO venue (name, held_by_osa) VALUES (?, ?)', [name, !!req.body.held_by_osa])
  await log(null, req.actor, 'venue.add', `Added venue "${name}"`)
  res.json({ ok: true })
})

adm.put('/venues/:id', need('act.settings_edit'), async (req, res) => {
  const v = await one('SELECT id, name, held_by_osa, is_active FROM venue WHERE id = ?', [req.params.id])
  must(v, 'Not found', 404)
  const next = { name: text(req.body.name) || v.name, held_by_osa: !!(req.body.held_by_osa ?? v.held_by_osa), is_active: !!(req.body.is_active ?? v.is_active) }
  await q('UPDATE venue SET ? WHERE id = ?', [next, v.id])
  await log(null, req.actor, 'venue.update', `Venue "${v.name}": ${JSON.stringify(next)}`)
  res.json({ ok: true })
})

// Checklists (requirement lists) OSA edits in Settings. Submissions store the requirement's name, so a rename carries them along.
const REQ_CATS = ['accreditation_new', 'accreditation_renew', 'activity_in', 'activity_out_org', 'activity_out_individual']
const reqName = (v) => { const n = text(v); must(n && n.length <= 160, 'Give the requirement a name under 160 characters'); return n }
adm.post('/requirements', need('act.settings_edit'), async (req, res) => {
  const name = reqName(req.body.name), category = req.body.category
  must(REQ_CATS.includes(category), 'Pick a checklist')
  must(!(await one('SELECT id FROM requirement WHERE name = ? AND category = ?', [name, category])), 'That checklist already has this requirement')
  await q('INSERT INTO requirement (name, category, sort_no) SELECT ?, ?, COALESCE(MAX(sort_no), 0) + 1 FROM requirement WHERE category = ?', [name, category, category])
  await log(null, req.actor, 'requirement.add', `Added "${name}" to the ${category} checklist`)
  res.json({ ok: true })
})
adm.put('/requirements/:id', need('act.settings_edit'), async (req, res) => {
  const r = await one('SELECT id, name, category, sort_no FROM requirement WHERE id = ?', [req.params.id])
  must(r, 'Not found', 404)
  if ('name' in req.body) {
    const name = reqName(req.body.name)
    must(!(await one('SELECT id FROM requirement WHERE name = ? AND category = ? AND id <> ?', [name, r.category, r.id])), 'That checklist already has this requirement')
    await q('UPDATE requirement SET name = ? WHERE id = ?', [name, r.id])
    // shortcut: a name used by two checklists keeps its old submissions on the other one; give each checklist its own names if that matters.
    if (!(await one('SELECT id FROM requirement WHERE name = ?', [r.name]))) await q('UPDATE submission SET requirement_name = ? WHERE requirement_name = ?', [name, r.name])
    await log(null, req.actor, 'requirement.rename', `Renamed "${r.name}" to "${name}" in the ${r.category} checklist`)
  }
  if (req.body.move === -1 || req.body.move === 1) {
    const other = await one(`SELECT id, sort_no FROM requirement WHERE category = ? AND sort_no ${req.body.move < 0 ? '<' : '>'} ? ORDER BY sort_no ${req.body.move < 0 ? 'DESC' : 'ASC'} LIMIT 1`, [r.category, r.sort_no])
    if (other) { await q('UPDATE requirement SET sort_no = ? WHERE id = ?', [other.sort_no, r.id]); await q('UPDATE requirement SET sort_no = ? WHERE id = ?', [r.sort_no, other.id]) }
  }
  res.json({ ok: true })
})
adm.delete('/requirements/:id', need('act.settings_edit'), async (req, res) => {
  const r = await one('SELECT id, name, category FROM requirement WHERE id = ?', [req.params.id])
  must(r, 'Not found', 404)
  await q('DELETE FROM requirement WHERE id = ?', [r.id]) // past submissions keep their name and stay on record
  await log(null, req.actor, 'requirement.delete', `Removed "${r.name}" from the ${r.category} checklist`)
  res.json({ ok: true })
})

adm.post('/templates', need('act.settings_edit'), async (req, res) => {
  must(text(req.body.title) && /^https?:\/\//.test(text(req.body.url)), 'Enter a title and a link starting with https://')
  await q('INSERT INTO template (title, url, description) VALUES (?,?,?)', [text(req.body.title), text(req.body.url), text(req.body.description) || null])
  await log(null, req.actor, 'template.add', `Added template "${text(req.body.title)}"`)
  res.json({ ok: true })
})

adm.put('/templates/:id', need('act.settings_edit'), async (req, res) => {
  const t = await one('SELECT id, title, url, description, sort_no FROM template WHERE id = ?', [req.params.id])
  must(t, 'Not found', 404)
  must(/^https?:\/\//.test(text(req.body.url) || t.url), 'Links must start with https://')
  await q('UPDATE template SET title = ?, url = ?, description = ? WHERE id = ?', [text(req.body.title) || t.title, text(req.body.url) || t.url, text(req.body.description) || null, t.id])
  await log(null, req.actor, 'template.update', `Updated template "${t.title}"`)
  res.json({ ok: true })
})

adm.delete('/templates/:id', need('act.settings_edit'), async (req, res) => {
  const t = await one('SELECT id, title, url, description, sort_no FROM template WHERE id = ?', [req.params.id])
  must(t, 'Not found', 404)
  await q('DELETE FROM template WHERE id = ?', [t.id])
  await log(null, req.actor, 'template.delete', `Removed template "${t.title}"`)
  res.json({ ok: true })
})

// ponytail: replacing routing steps keeps each pending activity's step_index, so it continues at the same position in the new list.
adm.put('/routing', need('act.settings_edit'), async (req, res) => {
  const list = (req.body.steps || []).map((s) => ({ name: text(s.name), admin_role_id: +s.admin_role_id || null, publishes: !!s.publishes }))
  must(list.length && list.every((s) => s.name), 'Every step needs a name')
  must(list.filter((s) => s.publishes).length <= 1, 'Only one step can be the final OSA approval')
  await q('DELETE FROM routing_step')
  for (const [i, s] of list.entries()) await q('INSERT INTO routing_step SET ?', [{ ...s, step_no: i + 1 }])
  await log(null, req.actor, 'routing.update', list.map((s, i) => `${i + 1}. ${s.name}${s.publishes ? ' (final OSA approval)' : ''}`).join('; '))
  res.json({ ok: true })
})

// Admin log: system-level entries only (each org's own changes stay in that org's log)
adm.get('/logs', need('view.logs'), async (req, res) => res.json(await logPage(req, "l.scope = 'admin'", [])))

mountFollows({ api, auth, must })
mountModeration({ api, adm, org, auth, need, can, must, text, visiblePost })
mountAnnouncements({ api, adm, org, auth, need, must, text, upload, UPLOADS })
mountTerms({ api, org, adm, auth, need, must, text })
mountHelp({ api, adm, need, must, text })

// ---------- errors + web app ----------
api.use((req, res) => res.status(404).json({ error: 'Not found' }))
app.use((err, req, res, next) => {
  if (err.code === 'ER_DUP_ENTRY') Object.assign(err, { status: 409, message: 'That record already exists' })
  if (err.name === 'MulterError') Object.assign(err, { status: 400, message: { LIMIT_FILE_SIZE: `Files can be up to ${MAX_MB} MB`, LIMIT_FILE_COUNT: 'Too many files at once', LIMIT_UNEXPECTED_FILE: 'Too many files, or an unexpected file' }[err.code] || 'That upload could not be read' })
  // No database (MySQL stopped, wrong port or login): say so instead of a generic error
  if (err.fatal || ['ECONNREFUSED', 'ETIMEDOUT', 'ER_ACCESS_DENIED_ERROR', 'ER_BAD_DB_ERROR'].includes(err.code)) {
    console.error(`Database unreachable: ${err.code} ${err.message}`)
    return res.status(503).json({ error: 'The portal database is not running. Start MySQL in XAMPP, then reload.', down: true })
  }
  const status = err.status || 500
  if (status === 500) console.error(err)
  res.status(status).json({ error: status === 500 ? 'Something went wrong on the server' : err.message })
})

for (const [from, to] of Object.entries(MOVED)) app.get(from, (req, res) => res.redirect(301, to))

if (process.env.NODE_ENV === 'production') {
  const dist = fileURLToPath(new URL('../dist/', import.meta.url))
  app.use(express.static(dist, { index: false }))
  const page = await readFile(join(dist, 'index.html'), 'utf8')
  app.get('/{*any}', async (req, res, next) => { try { send(res, await withHead(page, req.path, `${req.protocol}://${req.get('host')}`)) } catch (e) { next(e) } })
} else {
  const { createServer } = await import('vite')
  const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom' })
  app.use(vite.middlewares)
  const root = fileURLToPath(new URL('../index.html', import.meta.url))
  app.get('/{*any}', async (req, res, next) => {
    try { send(res, await withHead(await vite.transformIndexHtml(req.originalUrl, await readFile(root, 'utf8')), req.path, `${req.protocol}://${req.get('host')}`)) } catch (e) { next(e) }
  })
}

app.listen(PORT, () => console.log(`OSA Portal on http://localhost:${PORT}`))
