// School years and each org's accreditation term per year (FDS org_term).
// OSA keeps one year current and opens re-accreditation for a year; accredited orgs then start their term for it.
import { q, one, log, notify } from './db.js'

const YEAR_COLS = 'id, starts_on, ends_on, is_current, renewal_open'
export const yearsList = () => q(`SELECT ${YEAR_COLS} FROM school_year ORDER BY id DESC`)
export const currentYear = () => one(`SELECT ${YEAR_COLS} FROM school_year WHERE is_current`)
// Files can still be submitted for the current year and for a year OSA opened re-accreditation for
export const yearOpen = (y) => !!y && (!!y.is_current || !!y.renewal_open)
export const termById = (id) => one(`SELECT t.id, t.org_id, t.school_year, t.track, t.status, y.is_current, y.renewal_open
  FROM org_term t JOIN school_year y ON y.id = t.school_year WHERE t.id = ?`, [id])

// Terms with progress: distinct requirements approved out of the term's checklist
const TERM_COLS = `t.id, t.org_id, t.school_year, t.track, t.status, t.created_at,
  (SELECT COUNT(*) FROM requirement r WHERE r.category = CONCAT('accreditation_', t.track)) required,
  (SELECT COUNT(DISTINCT s.requirement_name) FROM submission s WHERE s.term_id = t.id AND s.status = 'approved') approved,
  (SELECT COUNT(DISTINCT s.requirement_name) FROM submission s WHERE s.term_id = t.id) submitted`

export default function mountTerms({ api, org, adm, auth, need, must, text }) {
  api.get('/years', auth(), async (req, res) => res.json(await yearsList()))

  org.get('/terms', async (req, res) => {
    const id = req.user.org_id
    res.json({ years: await yearsList(), terms: await q(`SELECT ${TERM_COLS} FROM org_term t WHERE t.org_id = ? ORDER BY t.school_year DESC`, [id]) })
  })

  // Start re-accreditation for a year OSA opened. Only orgs accredited in an earlier year renew.
  org.post('/terms', need('act.files_submit'), async (req, res) => {
    const orgId = req.user.org_id, y = await one(`SELECT ${YEAR_COLS} FROM school_year WHERE id = ?`, [text(req.body.school_year)])
    must(y?.renewal_open, 'OSA has not opened re-accreditation for that school year')
    must(!(await one('SELECT id FROM org_term WHERE org_id = ? AND school_year = ?', [orgId, y.id])), 'Your organization already has a record for that school year')
    must(await one("SELECT id FROM org_term WHERE org_id = ? AND school_year < ? AND status = 'accredited'", [orgId, y.id]), 'Only organizations accredited in an earlier year can re-accredit')
    const id = (await q('INSERT INTO org_term SET ?', [{ org_id: orgId, school_year: y.id, track: 'renew' }])).insertId
    await log(orgId, req.actor, 'term.start', `Started re-accreditation for A.Y. ${y.id}`)
    res.json({ id })
  })

  // ---------- OSA ----------
  adm.get('/years', need('view.orgs'), async (req, res) => {
    res.json(await q(`SELECT y.id, y.starts_on, y.ends_on, y.is_current, y.renewal_open,
        (SELECT COUNT(*) FROM org_term t WHERE t.school_year = y.id) terms,
        (SELECT COUNT(*) FROM org_term t WHERE t.school_year = y.id AND t.status = 'accredited') accredited
      FROM school_year y ORDER BY y.id DESC`))
  })

  adm.post('/years', need('act.orgs_manage'), async (req, res) => {
    const m = text(req.body.id).match(/^(\d{4})-(\d{4})$/)
    must(m && +m[2] === +m[1] + 1, 'Write the school year like 2027-2028')
    must(!(await one('SELECT id FROM school_year WHERE id = ?', [m[0]])), 'That school year already exists')
    await q('INSERT INTO school_year SET ?', [{ id: m[0], starts_on: `${m[1]}-08-01`, ends_on: `${m[2]}-07-31` }])
    await log(null, req.actor, 'year.add', `Added A.Y. ${m[0]}`)
    res.json({ id: m[0] })
  })

  // { is_current: true } makes it the current year; { renewal_open: bool } lets accredited orgs start re-accreditation for it
  adm.put('/years/:id', need('act.orgs_manage'), async (req, res) => {
    const y = await one(`SELECT ${YEAR_COLS} FROM school_year WHERE id = ?`, [req.params.id])
    must(y, 'School year not found', 404)
    if (req.body.is_current === true && !y.is_current) {
      await q('UPDATE school_year SET is_current = (id = ?)', [y.id])
      await log(null, req.actor, 'year.current', `Made A.Y. ${y.id} the current school year`)
    }
    if (typeof req.body.renewal_open === 'boolean' && req.body.renewal_open !== !!y.renewal_open) {
      await q('UPDATE school_year SET renewal_open = ? WHERE id = ?', [req.body.renewal_open, y.id])
      await log(null, req.actor, 'year.renewal', `${req.body.renewal_open ? 'Opened' : 'Closed'} re-accreditation for A.Y. ${y.id}`)
      if (req.body.renewal_open) {
        const orgs = await q("SELECT DISTINCT org_id FROM org_term WHERE school_year < ? AND status = 'accredited' AND org_id NOT IN (SELECT org_id FROM org_term WHERE school_year = ?)", [y.id, y.id])
        for (const o of orgs) await notify(o.org_id, `Re-accreditation for A.Y. ${y.id} is open. Start it from your Overview.`, '/org')
      }
    }
    res.json({ ok: true })
  })

  // Every org with its term for the year (null term = no record that year)
  adm.get('/terms', need('view.orgs'), async (req, res) => {
    const year = text(req.query.year) || (await currentYear())?.id
    res.json(await q(`SELECT o.id org_id, o.name org_name, o.acronym, o.org_type, o.logo_file, o.status org_status,
        (SELECT MAX(x.school_year) FROM org_term x WHERE x.org_id = o.id AND x.school_year < ? AND x.status = 'accredited') last_accredited,
        ${TERM_COLS.replace(/t\.org_id, /, '')}
      FROM organization o LEFT JOIN org_term t ON t.org_id = o.id AND t.school_year = ?
      ORDER BY t.id IS NULL, o.name`, [year, year]))
  })

  // OSA adds an org to a year by hand (a new org, or a late renewal)
  adm.post('/terms', need('act.orgs_manage'), async (req, res) => {
    const orgId = +req.body.org_id, year = text(req.body.school_year), track = req.body.track
    must(['new', 'renew'].includes(track), 'Pick New organization or Re-accreditation')
    must(await one('SELECT id FROM school_year WHERE id = ?', [year]), 'School year not found')
    const o = await one('SELECT id, name FROM organization WHERE id = ?', [orgId])
    must(o, 'Organization not found', 404)
    must(!(await one('SELECT id FROM org_term WHERE org_id = ? AND school_year = ?', [orgId, year])), `${o.name} already has a record for A.Y. ${year}`)
    const id = (await q('INSERT INTO org_term SET ?', [{ org_id: orgId, school_year: year, track }])).insertId
    await log(orgId, req.actor, 'term.add', `OSA added ${o.name} to A.Y. ${year} (${track === 'new' ? 'new organization' : 're-accreditation'})`)
    res.json({ id })
  })

  // Accreditation decision for one year. The current year's decision is also the org's standing (sign-in, public page).
  adm.put('/terms/:id', need('act.orgs_manage'), async (req, res) => {
    const t = await termById(req.params.id)
    must(t, 'Not found', 404)
    must(['pending', 'accredited', 'inactive'].includes(req.body.status), 'Pick a status')
    if (req.body.status === t.status) return res.json({ ok: true })
    await q('UPDATE org_term SET status = ? WHERE id = ?', [req.body.status, t.id])
    if (t.is_current) await q('UPDATE organization SET status = ? WHERE id = ?', [req.body.status, t.org_id])
    await notify(t.org_id, `A.Y. ${t.school_year} accreditation: ${req.body.status}`, '/org/files')
    await log(t.org_id, req.actor, 'term.status', `A.Y. ${t.school_year}: ${t.status} -> ${req.body.status}`)
    res.json({ ok: true })
  })
}
