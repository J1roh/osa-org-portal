// Help center articles: anyone can read them; staff with act.help_edit add, edit and delete them.
// Bodies are HTML from the editor, sanitized to the editor's own tags (server/rich.js).
import { q, one, log } from './db.js'
import { cleanRich as clean, plainRich as plain } from './rich.js'
import { findSection, WIDGETS } from '../src/help/articles.js'

const BODY_MAX = 20000
const slugify = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80)
const LIST = 'SELECT id, section, slug, title, position FROM help_article ORDER BY section, position, id'

export const getArticle = (section, slug) =>
  one('SELECT id, section, slug, title, body, widget, related, updated_at FROM help_article WHERE section = ? AND slug = ?', [section, slug])

export default function mountHelp({ api, adm, need, must, text }) {
  api.get('/help', async (req, res) => res.json(await q(LIST)))
  api.get('/help/:section/:slug', async (req, res) => {
    const a = await getArticle(req.params.section, req.params.slug)
    must(a, 'Article not found', 404)
    res.json(a)
  })

  // Staff: the same list with who changed each article last, and one article for the editor
  adm.get('/help', need('view.help'), async (req, res) =>
    res.json(await q('SELECT id, section, slug, title, widget, position, updated_by, updated_at FROM help_article ORDER BY section, position, id')))
  adm.get('/help/:id', need('view.help'), async (req, res) => {
    const a = await one('SELECT * FROM help_article WHERE id = ?', [req.params.id])
    must(a, 'Article not found', 404)
    res.json(a)
  })

  async function fields(req, id) {
    const b = req.body, title = text(b.title), body = clean(b.body), section = text(b.section)
    must(findSection(section), 'Pick a topic')
    must(title && title.length <= 160, 'Give the article a title under 160 characters')
    must(plain(body) || b.widget, 'Write the article')
    must(body.length <= BODY_MAX, 'The article is too long')
    must(WIDGETS.some(([w]) => w === (b.widget || '')), 'Unknown live block')
    const slug = slugify(text(b.slug) || title)
    must(slug, 'The link name needs letters or numbers')
    must(!(await one('SELECT id FROM help_article WHERE section = ? AND slug = ? AND id <> ?', [section, slug, id || 0])), 'Another article in this topic already uses that link name')
    // up to 4 hand-picked related articles, as ids that exist; none keeps the automatic pick
    const want = [...new Set((Array.isArray(b.related) ? b.related : String(b.related || '').split(',')).map(Number).filter((n) => n > 0 && n !== id))].slice(0, 4)
    const found = want.length ? (await q('SELECT id FROM help_article WHERE id IN (?)', [want])).map((r) => r.id) : []
    const related = want.filter((n) => found.includes(n)).join(',') || null
    return { section, slug, title, body, widget: b.widget || null, related, position: Math.max(0, Math.floor(+b.position) || 0), updated_by: req.user.name }
  }

  adm.post('/help', need('act.help_edit'), async (req, res) => {
    const f = await fields(req)
    const { insertId } = await q('INSERT INTO help_article SET ?', [f])
    await log(null, req.actor, 'help.create', `Help article "${f.title}" (/help/${f.section}/${f.slug})`, insertId)
    res.json({ id: insertId, ...f })
  })
  adm.put('/help/:id', need('act.help_edit'), async (req, res) => {
    const old = await one('SELECT section, slug, title FROM help_article WHERE id = ?', [req.params.id])
    must(old, 'Article not found', 404)
    const f = await fields(req, +req.params.id)
    await q('UPDATE help_article SET ? WHERE id = ?', [f, req.params.id])
    const moved = old.section !== f.section || old.slug !== f.slug ? `, moved from /help/${old.section}/${old.slug}` : ''
    await log(null, req.actor, 'help.edit', `Help article "${f.title}"${moved}`, +req.params.id)
    res.json({ id: +req.params.id, ...f })
  })
  adm.delete('/help/:id', need('act.help_edit'), async (req, res) => {
    const old = await one('SELECT title, section, slug FROM help_article WHERE id = ?', [req.params.id])
    must(old, 'Article not found', 404)
    await q('DELETE FROM help_article WHERE id = ?', [req.params.id])
    await log(null, req.actor, 'help.delete', `Help article "${old.title}" (/help/${old.section}/${old.slug})`, +req.params.id)
    res.json({ ok: true })
  })
}
