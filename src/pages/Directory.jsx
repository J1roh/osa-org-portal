// Full public lists: Events, Organizations. The landing page shows a short preview of each and links here.
import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { PhotoGrid } from '../Posts.jsx'
import { motion } from 'motion/react'
import { ArrowRight, MapPin, Search } from 'lucide-react'
import { useApi, fmtDate, today, fuzzy, media } from '../lib.js'
import { Empty, Loading, OsaMark, Avatar, listItem, cx, usePageTitle } from '../ui.jsx'
import { Shell } from './OrgProfile.jsx'

// ---------- cards (also used by the landing previews) ----------
// OSA feed post as a news card on the landing page: first line is the headline, the rest a short excerpt
export const OsaPostCard = ({ p, i }) => {
  const go = useNavigate()
  const [head, ...rest] = p.body.split('\n')
  // a repost has no photos of its own: use the original's photos and layout, read live, so edits to it show here too
  const s = p.shared && !p.shared.gone ? p.shared : null, src = p.photos.length ? p : s, to = `/feed?org=osa#post-${p.id}`
  return (
    <motion.article {...listItem(i)} className="overflow-hidden rounded-xl border border-line bg-white">
      {/* the same grid as the feed, so any layout the post uses looks the same here */}
      {src?.photos?.length > 0 && <PhotoGrid photos={src.photos} layout={src.layout} onOpen={() => go(to)} className="border-b" />}
      <Link to={to} className="block hover:bg-canvas/60">
        <div className="p-6">
          <div className="font-mono text-xs text-muted">{fmtDate(p.created_at)} · {p.author_name}</div>
          <h3 className="mt-2 font-display text-xl font-semibold text-navy">{head || 'Photo update'}</h3>
          {rest.join('\n').trim() && <p className="mt-2 line-clamp-3 whitespace-pre-line text-sm text-text/75">{rest.join('\n').trim()}</p>}
          {s && <p className="mt-3 truncate border-l-2 border-line pl-3 text-sm text-muted">Shared from <span className="font-medium text-text">{s.org_name}</span>: {s.body.split('\n')[0]}</p>}
        </div>
      </Link>
    </motion.article>
  )
}

// Event poster card for dark sections; light = for the cream page background
export const EventCard = ({ e, i, light }) => (
  <motion.article {...listItem(i)} className="transition duration-300 group-hover/ev:opacity-40 hover:!opacity-100"><Link to={`/events/${e.id}`} className="group/card block">
    <h3 className={cx('flex items-center gap-1.5 text-sm font-semibold', light && 'text-navy')}>{e.title}<ArrowRight className="size-4 shrink-0" /></h3>
    <p className={cx('mb-3 text-xs', light ? 'text-muted' : 'text-white/50')}>{e.org_name}</p>
    <div className="relative flex aspect-[4/5] flex-col justify-between overflow-hidden bg-navy p-5 text-[#ECEBE4]">
      {/* org's poster fills the card under a dark tint; hover clears the tint and the date so the poster shows plainly */}
      {e.poster_file ? <>
        <img loading="lazy" decoding="async" src={media(e.poster_file)} alt={e.title} className="absolute inset-0 size-full object-cover" />
        <div className="absolute inset-0 bg-ink/60 transition-opacity duration-300 group-hover/card:opacity-0" />
        {/* soft edges: stacked blur strips + light (white) fade at top and bottom, so the date and bottom bar blend in */}
        {[['top-0', 'bg-gradient-to-b', 'to-bottom'], ['bottom-0', 'bg-gradient-to-t', 'to-top']].map(([pos, grad, dir]) => (
          <div key={pos} className={cx('pointer-events-none absolute inset-x-0 h-1/3', pos)}>
            {[1, 2, 4].map((b, k) => (
              <div key={b} className="absolute inset-0" style={{ backdropFilter: `blur(${b}px)`, WebkitBackdropFilter: `blur(${b}px)`,
                maskImage: `linear-gradient(${dir.replace('to-', 'to ')}, #000 ${k * 25}%, transparent ${50 + k * 25}%)` }} />
            ))}
            <div className={cx('absolute inset-0 from-white/30 via-white/10 to-transparent', grad)} />
          </div>
        ))}
      </> : <OsaMark light className="absolute -right-16 -top-8 w-72 opacity-10" />}
      <div className={cx('relative font-display text-7xl font-medium leading-none', e.poster_file && 'transition-opacity duration-300 group-hover/card:opacity-0')}>{e.start_date.slice(8)}<span className="ml-2 text-lg uppercase text-gold">{new Date(e.start_date + 'T00:00').toLocaleString('en-US', { month: 'short' })}</span></div>
      <div className={cx('relative text-sm', e.poster_file && '-m-5 border-t border-white/10 bg-ink p-5')}>
        <div className={cx('font-mono text-xs', e.poster_file ? 'text-white/80' : 'text-white/60')}>{fmtDate(e.start_date)}{e.end_date !== e.start_date && ` – ${fmtDate(e.end_date)}`}</div>
        <div className="mt-1 flex items-center gap-1 font-medium text-white"><MapPin className="size-3.5 text-gold" />{e.venue_name}</div>
      </div>
    </div>
  </Link></motion.article>
)

export const OrgCard = ({ o, i }) => (
  <motion.div {...listItem(i)}>
    <Link to={`/orgs/${o.id}`} className="group flex h-full gap-3 rounded-xl border border-line bg-white p-5 transition-colors hover:border-navy">
      {o.logo_file ? <img loading="lazy" decoding="async" src={media(o.logo_file)} alt={o.name} className="size-10 shrink-0 rounded-full border border-line bg-white object-cover" /> : <Avatar name={o.name} />}
      <div className="flex-1">
        <h3 className="flex items-center justify-between gap-2 font-semibold text-navy">{o.name}<ArrowRight className="size-4 shrink-0 text-gold transition-transform group-hover:translate-x-1" /></h3>
        <p className="text-xs capitalize text-muted">{o.acronym && `${o.acronym} · `}{o.org_type}</p>
        {o.description && <p className="mt-2 line-clamp-3 text-sm text-text/75">{o.description}</p>}
        <p className="mt-3 text-xs font-semibold text-navy">View profile, events and how to join</p>
      </div>
    </Link>
  </motion.div>
)

// "See all" link under a landing preview
export const SeeAll = ({ to, children, light }) => (
  <Link to={to} className={cx('group inline-flex items-center gap-1.5 text-sm font-semibold hover:underline', light ? 'text-white' : 'text-navy')}>
    {children}<ArrowRight className="size-4 text-gold transition-transform group-hover:translate-x-1" />
  </Link>
)

// ---------- page frame: title, search, filter pills; filters live in the URL so a filtered list can be shared ----------
function useParam(name, fallback = '') {
  const [sp, setSp] = useSearchParams()
  return [sp.get(name) || fallback, (v) => setSp((p) => { v && v !== fallback ? p.set(name, v) : p.delete(name); return p }, { replace: true })]
}
const Pills = ({ value, onChange, options }) => (
  <div className="flex flex-wrap gap-1.5" role="group">
    {options.map(([v, l, n]) => (
      <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)}
        className={cx('rounded-full border px-3.5 py-1.5 text-xs font-semibold capitalize', value === v ? 'border-navy bg-navy text-white' : 'border-line bg-white text-muted hover:border-navy hover:text-navy')}>
        {l}{n != null && <span className="ml-1.5 font-mono font-normal opacity-70">{n}</span>}
      </button>
    ))}
  </div>
)
function Page({ title, sub, q, setQ, searchLabel, filters, children }) {
  usePageTitle(title)
  return (
    <Shell>
      <main className="mx-auto max-w-7xl px-5 py-10 sm:px-8">
        <h1 className="font-display text-4xl font-semibold tracking-tight text-navy sm:text-5xl">{title}</h1>
        <p className="mt-2 max-w-2xl text-text/75">{sub}</p>
        <div className="mt-8 flex flex-wrap items-center gap-3">
          <label className="relative w-full sm:w-80">
            <Search className="absolute left-3 top-2.5 size-4 text-muted" />
            <input type="search" aria-label={searchLabel} placeholder={searchLabel} value={q} onChange={(e) => setQ(e.target.value)}
              className="w-full rounded-full border border-line bg-white py-2 pl-9 pr-4 text-sm outline-none focus:border-navy" />
          </label>
          {filters}
        </div>
        <div className="mt-8">{children}</div>
      </main>
    </Shell>
  )
}

export function EventsPage() {
  const { data } = useApi('/public')
  const past = useApi('/public/events/past')
  const [q, setQ] = useParam('q'), [when, setWhen] = useParam('when', 'upcoming')
  const now = today(), all = data?.events || []
  const groups = { active: all.filter((e) => e.start_date <= now), upcoming: all.filter((e) => e.start_date > now), past: past.data || [] }
  const list = fuzzy(q, groups[when] || [], (e) => `${e.title} ${e.org_name} ${e.acronym || ''} ${e.venue_name}`)
  const loading = when === 'past' ? !past.data : !data
  return (
    <Page title="Events" sub="Every event here passed SWDU, the OSA Director and VCSAS before OSA published it." q={q} setQ={setQ} searchLabel="Search events, organizations or venues"
      filters={<Pills value={when} onChange={setWhen} options={[['active', 'Happening now', data && groups.active.length], ['upcoming', 'Upcoming', data && groups.upcoming.length], ['past', 'Past']]} />}>
      {loading ? <Loading /> : list.length ? <div className="group/ev grid gap-6 sm:grid-cols-2 lg:grid-cols-4">{list.map((e, i) => <EventCard key={e.id} e={e} i={i} light />)}</div>
        : <Empty>{q ? `No events match "${q}".` : when === 'active' ? 'No events happening today.' : when === 'past' ? 'No past events yet.' : 'No upcoming approved events yet.'}</Empty>}
    </Page>
  )
}

export function OrgsPage() {
  const { data } = useApi('/public')
  const [q, setQ] = useParam('q'), [type, setType] = useParam('type', 'all')
  const orgs = data?.orgs || []
  const types = [...new Set(orgs.map((o) => o.org_type))].sort()
  const list = fuzzy(q, orgs.filter((o) => type === 'all' || o.org_type === type), (o) => `${o.name} ${o.acronym || ''} ${o.description || ''}`)
  return (
    <Page title="Organizations" sub="Accredited student organizations of USTP Cagayan de Oro. Open one to see its events, posts and how to join." q={q} setQ={setQ} searchLabel="Search organizations"
      filters={data && <Pills value={type} onChange={setType} options={[['all', 'All', orgs.length], ...types.map((t) => [t, t, orgs.filter((o) => o.org_type === t).length])]} />}>
      {!data ? <Loading /> : list.length ? <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{list.map((o, i) => <OrgCard key={o.id} o={o} i={i} />)}</div>
        : <Empty>{q ? `No organizations match "${q}".` : 'No accredited organizations yet.'}</Empty>}
    </Page>
  )
}
