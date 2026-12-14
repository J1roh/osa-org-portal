import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowUpRight, ChevronRight, FileText, Pencil, Search } from 'lucide-react'
import { usePageTitle, cx, Loading } from '../ui.jsx'
import { MapView, USTP, directionsUrl } from '../Activity.jsx'
import { PublicHeader, SiteFooter } from '../PublicNav.jsx'
import { fmtDate, fuzzy, useApi, useAuth } from '../lib.js'
import { SECTIONS, ACCOUNT_PATHS, findSection } from '../help/articles.js'
import NotFound from './NotFound.jsx'

// Help center after Roblox Support: home (sections) > section (article list) > article (sidebar + related).
export default function Help() {
  const { section, article } = useParams()
  const list = useApi('/help'), art = useApi(article ? `/help/${section}/${article}` : null)
  const sec = section && findSection(section)
  // each topic with its articles, in the order staff set
  const secs = SECTIONS.map((s) => ({ ...s, articles: (list.data || []).filter((a) => a.section === s.slug) }))
  usePageTitle(art.data?.title || sec?.title || 'Help center')
  if ((section && !sec) || (article && art.error)) return <NotFound />
  const crumbs = [['/help', 'Help center'], sec && [`/help/${sec.slug}`, sec.title], article && [null, art.data?.title || '…']].filter(Boolean)

  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <PublicHeader />
      <header className="-mt-px bg-navy text-white">
        <div className="mx-auto max-w-6xl px-5 pb-10 pt-6 sm:px-8">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <ol className="flex flex-wrap items-center gap-1.5 text-sm">
              {crumbs.map(([to, l], i) => (
                <li key={l} className="flex items-center gap-1.5">
                  {i > 0 && <ChevronRight className="size-3.5 text-white/40" />}
                  {to && i < crumbs.length - 1 ? <Link to={to} className="text-gold hover:underline">{l}</Link> : <span className="text-white/70">{l}</span>}
                </li>
              ))}
            </ol>
            <HelpSearch all={list.data || []} />
          </div>
          {!sec && <h1 className="mt-8 font-display text-4xl font-semibold tracking-tight sm:text-5xl">How can we help?</h1>}
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-12 sm:px-8">
        {!list.data || (article && !art.data) ? <Loading /> : article ? <ArticleView sec={secs.find((s) => s.slug === section)} art={art.data} secs={secs} /> : sec ? <SectionView sec={secs.find((s) => s.slug === section)} /> : <HomeView secs={secs} />}
      </main>
      <SiteFooter />
    </div>
  )
}

function HelpSearch({ all }) {
  const [q, setQ] = useState('')
  const hits = q.trim() ? fuzzy(q, all, (a) => a.title).slice(0, 6).map((a) => ({ ...a, sec: findSection(a.section) })) : []
  return (
    <div className="relative w-full sm:w-80">
      <Search className="absolute left-3 top-2.5 size-4 text-muted" />
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search help articles" aria-label="Search help articles"
        className="w-full rounded-full border border-white/20 bg-white py-2 pl-9 pr-4 text-sm text-text outline-none focus:border-gold" />
      {hits.length > 0 && (
        <ul className="absolute z-20 mt-1 w-full overflow-hidden rounded-lg border border-line bg-white text-sm text-text shadow-lg">
          {hits.map((a) => <li key={a.sec.slug + a.slug}><Link to={`/help/${a.sec.slug}/${a.slug}`} onClick={() => setQ('')} className="block px-4 py-2 hover:bg-canvas">{a.title}<span className="block text-xs text-muted">{a.sec.title}</span></Link></li>)}
        </ul>
      )}
    </div>
  )
}

const HomeView = ({ secs }) => (
  <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
    {secs.filter((s) => s.articles.length).map((s) => (
      <Link key={s.slug} to={`/help/${s.slug}`} className="group rounded-xl border border-line bg-white p-6 hover:border-navy">
        <h2 className="text-lg font-semibold text-navy group-hover:underline">{s.title}</h2>
        <p className="mt-1 text-sm text-muted">{s.blurb}</p>
        <p className="mt-4 font-mono text-[11px] uppercase tracking-[0.15em] text-gold">{s.articles.length} article{s.articles.length === 1 ? '' : 's'}</p>
      </Link>
    ))}
  </div>
)

const SectionView = ({ sec }) => (
  <>
    <h1 className="font-display text-3xl font-semibold tracking-tight text-navy">{sec.title}</h1>
    <p className="mt-2 text-muted">{sec.blurb}</p>
    <ul className="mt-8 divide-y divide-line rounded-xl border border-line bg-white">
      {sec.articles.map((a) => <li key={a.slug}><Link to={`/help/${sec.slug}/${a.slug}`} className="flex items-center justify-between px-5 py-4 font-medium text-navy hover:bg-canvas">{a.title}<ChevronRight className="size-4 text-muted" /></Link></li>)}
    </ul>
  </>
)

function ArticleView({ sec, art, secs }) {
  const { user, can } = useAuth()
  const go = useNavigate()
  // hand-picked in the editor, else one article from each other topic
  const every = secs.flatMap((s) => s.articles.map((a) => ({ ...a, sec: s })))
  const picked = String(art.related || '').split(',').map(Number).map((n) => every.find((a) => a.id === n)).filter(Boolean)
  const related = picked.length ? picked : secs.filter((s) => s.slug !== sec.slug && s.articles.length).map((s) => ({ ...s.articles[0], sec: s })).slice(0, 4)
  // in-site links inside the article open without reloading the page
  const follow = (e) => { const a = e.target.closest('a'); if (a?.getAttribute('href')?.startsWith('/')) { e.preventDefault(); go(a.getAttribute('href')) } }
  return (
    <div className="grid gap-10 lg:grid-cols-[220px_1fr]">
      <nav aria-label="Articles in this section">
        <h2 className="text-sm font-semibold text-navy">Articles in this section</h2>
        <ul className="mt-3 space-y-1 text-sm">
          {sec.articles.map((a) => (
            <li key={a.slug}><Link to={`/help/${sec.slug}/${a.slug}`} aria-current={a.id === art.id ? 'page' : undefined}
              className={cx('block rounded-md px-3 py-2', a.id === art.id ? 'bg-navy font-medium text-white' : 'text-text/80 hover:bg-white')}>{a.title}</Link></li>
          ))}
        </ul>
      </nav>
      <article>
        <h1 className="font-display text-3xl font-semibold tracking-tight text-navy sm:text-4xl">{art.title}</h1>
        <p className="mt-2 flex items-center gap-3 text-xs text-muted">Updated {fmtDate(art.updated_at)}
          {user?.kind === 'admin' && can('act.help_edit') && <Link to={`/admin/help/${art.id}`} className="inline-flex items-center gap-1 font-semibold text-navy hover:text-gold"><Pencil className="size-3.5" />Edit article</Link>}
        </p>
        {/* body is HTML the server sanitized to the editor's tags (help.js) */}
        <div onClick={follow} className="help-body mt-6 max-w-3xl text-text/85" dangerouslySetInnerHTML={{ __html: art.body }} />
        {art.widget && <div className="mt-6 max-w-3xl"><Widget w={art.widget} /></div>}
        <section className="mt-14 max-w-3xl border-t border-line pt-6">
          <h2 className="font-semibold text-navy">Related articles</h2>
          <ul className="mt-3 space-y-2 text-sm">{related.map((a) => <li key={a.id}><Link to={`/help/${a.sec.slug}/${a.slug}`} className="text-navy underline hover:text-gold">{a.title}</Link></li>)}</ul>
        </section>
      </article>
    </div>
  )
}

// Live blocks an article can end with (chosen in the editor)
function Widget({ w }) {
  if (w === 'requirements') return <Requirements />
  if (w === 'map') return (
    <div className="space-y-3">
      {/* shortcut: pins the USTP CDO campus, not the OSA office itself; swap in the office coordinates once OSA confirms them. */}
      <MapView lat={USTP[0]} lng={USTP[1]} />
      <a href={directionsUrl(...USTP)} target="_blank" rel="noreferrer" className="inline-flex rounded-lg border border-navy px-4 py-2 text-sm font-medium text-navy hover:bg-navy hover:text-white">Get directions</a>
    </div>
  )
  // Account paths: full-width stacked rows, one per path
  return (
    <ol className="space-y-3">
      {ACCOUNT_PATHS.map((p, i) => (
        <li key={p.who} className="grid gap-4 rounded-xl border border-line bg-white p-6 md:grid-cols-[1.1fr_1fr_1fr]">
          <div>
            <span className="font-mono text-sm font-bold text-gold">{String(i + 1).padStart(2, '0')}</span>
            <h3 className="mt-1 text-lg font-semibold text-navy">{p.who}</h3>
            <p className="mt-1 text-sm text-text/80">{p.how}</p>
          </div>
          <div><p className="font-mono text-[11px] uppercase tracking-[0.15em] text-muted">Who to contact</p><p className="mt-1 text-sm">{p.contact}</p></div>
          <div><p className="font-mono text-[11px] uppercase tracking-[0.15em] text-muted">What to prepare</p><p className="mt-1 text-sm">{p.prepare}{p.link && <> <Link to={p.link[0]} className="font-semibold text-navy underline hover:text-gold">{p.link[1]}</Link></>}</p></div>
        </li>
      ))}
    </ol>
  )
}

// OSA's live checklist and downloadable forms (managed by admins, so not stored in articles.js)
function Requirements() {
  const { data, loading } = useApi('/public')
  if (loading) return <Loading />
  return (
    <>
      <h2 className="pt-4 text-xl font-semibold text-navy">Documents to give OSA</h2>
      <ul className="divide-y divide-line rounded-xl border border-line bg-white">
        {data.newOrgRequirements.map((r) => <li key={r.name} className="flex items-start gap-3 px-4 py-3 text-sm"><FileText className="mt-0.5 size-4 shrink-0 text-navy" />{r.name}</li>)}
      </ul>
      {data.templates.length > 0 && <>
        <h2 className="pt-4 text-xl font-semibold text-navy">Forms and templates</h2>
        <ul className="space-y-2">
          {data.templates.map((t) => <li key={t.url}><a href={t.url} target="_blank" rel="noreferrer" className="flex items-center justify-between rounded-lg border border-line bg-white px-4 py-3 text-sm font-medium text-navy hover:border-navy">{t.title}<ArrowUpRight className="size-4 text-gold" /></a></li>)}
        </ul>
      </>}
    </>
  )
}
