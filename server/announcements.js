// OSA notices to organization dashboards (like Canvas global announcements): title, rich text, optional image,
// optional link to a portal page, draft / publish / schedule. Aimed at all organizations, those pending or
// accredited, or chosen ones. They show as a banner on the org Overview until an account dismisses them.
// Public news goes in the feed instead (OSA posts there as the Office of Student Affairs).
import { unlink } from 'node:fs/promises'
import { join } from 'node:path'
import { q, one, log, notify } from './db.js'
import { followKey } from './follows.js'
import { cleanRich, plainRich as plain } from './rich.js'

export const TITLE_MAX = 120, BODY_MAX = 1000
export const TARGETS = ['all', 'pending', 'accredited', 'chosen']
// Org portal pages a notice may link to
export const LINKS = ['/org/files', '/org/activities', '/org/members', '/org/profile', '/org/guide']
// Live = not a draft, and its publish time has come
export const LIVE = "a.status <> 'draft' AND a.publish_at <= NOW()"
export const COLS = 'a.id, a.target, a.title, a.body, a.format, a.image_file, a.link, a.status, a.publish_at, a.posted_by, a.created_at, a.edited_at, a.edited_by'
// Notices aimed at org ? (status ?): all, its status, or chosen with it
const AIMED = `(a.target = 'all' OR a.target = ?
  OR (a.target = 'chosen' AND EXISTS (SELECT 1 FROM announcement_audience x WHERE x.announcement_id = a.id AND x.org_id = ?)))`

// Live notices for an org dashboard that this account has not dismissed
export const orgNotices = async (user) => {
  const o = await one('SELECT status FROM organization WHERE id = ?', [user.org_id])
  return q(`SELECT ${COLS} FROM announcement a WHERE ${LIVE} AND ${AIMED}
    AND NOT EXISTS (SELECT 1 FROM announcement_dismiss d WHERE d.announcement_id = a.id AND d.user_key = ?)
    ORDER BY a.publish_at DESC LIMIT 10`, [o?.status, user.org_id, followKey(user)])
}

export default function mountAnnouncements({ api, adm, org, auth, need, must, text, upload, UPLOADS }) {
  // Validate a submitted notice; returns the row fields
  function fields(req, existing) {
    const b = req.body, title = text(b.title), body = cleanRich(b.body)
    must(title, 'Give the notice a title')
    must(title.length <= TITLE_MAX, `Keep the title under ${TITLE_MAX} characters`)
    must(plain(body), 'Write the notice')
    must(plain(body).length <= BODY_MAX, `Keep the notice under ${BODY_MAX} characters`)
    must(TARGETS.includes(b.target), 'Pick which organizations get it')
    must(!b.link || LINKS.includes(b.link), 'Pick a page from the list')
    const action = b.action || 'publish'
    must(['draft', 'publish', 'schedule'].includes(action), 'Pick save draft, publish or schedule')
    let publish_at = existing?.status === 'published' && action === 'publish' ? existing.publish_at : new Date()
    if (action === 'schedule') {
      publish_at = new Date(b.publish_at)
      must(!isNaN(publish_at) && publish_at > Date.now(), 'Pick a future date and time')
    }
    return { title, body, format: 'html', target: b.target, link: b.link || null, status: { draft: 'draft', publish: 'published', schedule: 'scheduled' }[action], publish_at }
  }
  const image = (req) => {
    if (!req.file) return {}
    must(['image/png', 'image/jpeg'].includes(req.file.mimetype), 'The image must be PNG or JPG')
    must(req.file.size <= 5 * 1024 * 1024, 'Keep the image under 5 MB')
    return { image_file: req.file.filename }
  }
  const drop = (name) => name && unlink(join(UPLOADS, name)).catch(() => {})
  // Run a handler; if it fails, don't keep the uploaded file
  const keepUploadOnlyIfOk = (fn) => async (req, res) => { try { await fn(req, res) } catch (e) { await drop(req.file?.filename); throw e } }

  async function save(req, res, existing) {
    const f = { ...fields(req, existing), ...image(req) }
    const orgs = f.target === 'chosen' ? [...new Set(JSON.parse(req.body.org_ids || '[]').map(Number).filter(Boolean))] : []
    must(f.target !== 'chosen' || orgs.length, 'Tick at least one organization')
    if (existing && (f.image_file || req.body.remove_image === '1')) await drop(existing.image_file)
    if (req.body.remove_image === '1' && !f.image_file) f.image_file = null
    let id = existing?.id
    if (existing) await q('UPDATE announcement SET ?, edited_at = NOW(), edited_by = ? WHERE id = ?', [f, req.user.name, id])
    else id = (await q('INSERT INTO announcement SET ?', [{ ...f, scope: 'org', posted_by: req.user.name }])).insertId
    await q('DELETE FROM announcement_audience WHERE announcement_id = ?', [id])
    for (const o of orgs) await q('INSERT IGNORE INTO announcement_audience SET ?', [{ announcement_id: id, org_id: o }])
    // shortcut: scheduled notices notify nobody when they go live; add a timer job if OSA asks for it
    if (f.status === 'published' && !existing) {
      const to = orgs.length ? orgs : (await q(`SELECT id FROM organization WHERE status ${f.target === 'all' ? "<> 'inactive'" : '= ?'}`, [f.target])).map((r) => r.id)
      for (const o of to) await notify(o, `OSA notice: ${f.title}`, '/org')
    }
    const verb = existing ? 'announcement.update' : 'announcement.post'
    await log(null, req.actor, verb, `${existing ? 'Edited' : { draft: 'Saved draft', published: 'Published', scheduled: `Scheduled for ${new Date(f.publish_at).toISOString().slice(0, 16)}` }[f.status]} notice "${f.title}"${existing && existing.title !== f.title ? ` (was "${existing.title}")` : ''}`, id)
    res.json({ id })
  }
  const find = async (req) => { const a = await one(`SELECT ${COLS} FROM announcement a WHERE a.id = ?`, [req.params.id]); must(a, 'Not found', 404); return a }

  // ---- OSA ----
  adm.get('/announcements', need('view.announcements'), async (req, res) => {
    const rows = await q(`SELECT ${COLS} FROM announcement a ORDER BY a.created_at DESC LIMIT 100`)
    const aud = rows.length ? await q('SELECT announcement_id, org_id FROM announcement_audience WHERE announcement_id IN (?)', [rows.map((r) => r.id)]) : []
    res.json(rows.map((r) => ({ ...r, org_ids: aud.filter((x) => x.announcement_id === r.id).map((x) => x.org_id) })))
  })
  adm.post('/announcements', need('act.announcements_post'), upload.single('image'), keepUploadOnlyIfOk((req, res) => save(req, res)))
  adm.put('/announcements/:id', need('act.announcements_post'), upload.single('image'), keepUploadOnlyIfOk(async (req, res) => save(req, res, await find(req))))
  adm.delete('/announcements/:id', need('act.announcements_post'), async (req, res) => {
    const a = await find(req)
    await q('DELETE FROM announcement WHERE id = ?', [a.id])
    await drop(a.image_file)
    await log(null, req.actor, 'announcement.delete', `Deleted notice "${a.title}"`, a.id)
    res.json({ ok: true })
  })

  // ---- organization: hide a notice from this account's Overview ----
  org.post('/announcements/:id/dismiss', async (req, res) => {
    must((await orgNotices(req.user)).some((a) => a.id === +req.params.id), 'Not found', 404)
    await q('INSERT IGNORE INTO announcement_dismiss SET ?', [{ announcement_id: +req.params.id, user_key: followKey(req.user) }])
    res.json({ ok: true })
  })

  // Images: OSA staff, or a member of an organization the live notice is aimed at
  api.get('/announcements/image/:name', auth(), async (req, res) => {
    const a = await one(`SELECT a.id FROM announcement a WHERE a.image_file = ?`, [req.params.name])
    must(a && (req.user.kind === 'admin' || (await orgNotices(req.user)).some((x) => x.id === a.id)), 'Image not found', 404)
    res.type('image/png').sendFile(req.params.name, { root: UPLOADS })
  })
}
