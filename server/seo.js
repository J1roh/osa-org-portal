// Per-page <head> tags for crawlers and link previews. The app is a single-page app, so crawlers
// only ever see index.html: the server fills in title, description, share image and JSON-LD here.
import { one } from './db.js'
import { findSection } from '../src/help/articles.js'
import { getArticle } from './help.js'

const SITE = 'OSAOrgHub · USTP Office of Student Affairs'
const DEFAULT = 'Student organizations, events and news from the USTP Cagayan de Oro Office of Student Affairs.'
const STATIC = {
  '/': [SITE, DEFAULT],
  '/feed': ['Feed', 'Latest posts from USTP student organizations.'],
  '/events': ['Events', 'Approved student organization events at USTP Cagayan de Oro: happening now, upcoming and past.'],
  '/orgs': ['Organizations', 'Accredited student organizations of USTP Cagayan de Oro, with their events and how to join.'],
  '/help': ['Help center', 'Answers about portal accounts, OSA staff, organizations, posts and moderation.'],
  '/signin': ['Sign in', 'Sign in to the OSA Org Portal.'],
}
const PRIVATE = /^\/(org|admin|signin|set-password)(\/|$)/

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const cut = (s, n = 160) => { s = String(s ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s }

async function describe(path, origin) {
  const media = (f) => f && `${origin}/api/public/media/${f}`
  let m = path.match(/^\/orgs\/(\d+)$/)
  if (m) {
    const o = await one("SELECT id, name, acronym, description, logo_file, banner_file FROM organization WHERE id = ? AND status = 'accredited'", [m[1]])
    if (o) return { title: o.name, text: cut(o.description) || `${o.name}, a USTP student organization.`, image: media(o.banner_file || o.logo_file),
      ld: { '@context': 'https://schema.org', '@type': 'Organization', name: o.name, alternateName: o.acronym || undefined, url: `${origin}${path}`, logo: media(o.logo_file) || undefined, description: cut(o.description) || undefined } }
  }
  m = path.match(/^\/events\/(\d+)$/)
  if (m) {
    const e = await one(`SELECT a.title, a.description, a.start_date, a.end_date, a.venue_name, a.address, a.poster_file, o.name org_name
      FROM activity a JOIN organization o ON o.id = a.org_id WHERE a.id = ? AND a.published_at IS NOT NULL AND a.status <> 'rejected'`, [m[1]])
    if (e) return { title: e.title, text: cut(e.description) || `${e.title} by ${e.org_name}.`, image: media(e.poster_file),
      ld: { '@context': 'https://schema.org', '@type': 'Event', name: e.title, startDate: e.start_date, endDate: e.end_date, description: cut(e.description) || undefined,
        image: media(e.poster_file) || undefined, organizer: { '@type': 'Organization', name: e.org_name },
        location: e.venue_name ? { '@type': 'Place', name: e.venue_name, address: e.address || 'USTP Cagayan de Oro' } : undefined } }
  }
  m = path.match(/^\/help\/([\w-]+)(?:\/([\w-]+))?$/)
  if (m) {
    const sec = findSection(m[1]), art = m[2] ? await getArticle(m[1], m[2]) : null
    if (art) return { title: art.title, text: cut(art.body.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&')) || sec?.blurb }
    if (sec && !m[2]) return { title: sec.title, text: sec.blurb }
  }
  const s = STATIC[path] || (PRIVATE.test(path) && ['', DEFAULT])
  return s ? { title: s[0] || SITE, text: s[1] } : { title: 'Page not found', text: DEFAULT, missing: true }
}

// Returns [index.html with this page's head tags, HTTP status] (404 for unknown pages, orgs and events)
export async function withHead(html, path, origin) {
  const p = await describe(path, origin)
  const title = p.title === SITE ? SITE : `${p.title} · OSAOrgHub`
  const tags = [
    `<title>${esc(title)}</title>`,
    `<meta name="description" content="${esc(p.text)}" />`,
    `<meta property="og:title" content="${esc(title)}" />`,
    `<meta property="og:description" content="${esc(p.text)}" />`,
    `<meta property="og:url" content="${esc(origin + path)}" />`,
    `<meta property="og:type" content="website" />`,
    p.image && `<meta property="og:image" content="${esc(p.image)}" />`,
    `<meta name="twitter:card" content="${p.image ? 'summary_large_image' : 'summary'}" />`,
    (PRIVATE.test(path) || p.missing) && '<meta name="robots" content="noindex" />',
    p.ld && `<script type="application/ld+json">${JSON.stringify(p.ld).replace(/</g, '\\u003c')}</script>`,
  ].filter(Boolean).join('\n    ')
  return [html.replace(/<title>[^<]*<\/title>/, tags), p.missing ? 404 : 200]
}
