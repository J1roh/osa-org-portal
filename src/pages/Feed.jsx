import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Search, X, Newspaper, Image, ArrowRight, MapPin, LayoutDashboard } from 'lucide-react'
import { useApi, useAuth } from '../lib.js'
import { cx, Segmented, usePageTitle } from '../ui.jsx'
import { PublicHeader } from '../PublicNav.jsx'
import { PostFeed, OrgBadge, useSpeakAs } from '../Posts.jsx'

// All organizations' posts in one feed (LinkedIn / X / Facebook layout): who you are on the left,
// the feed in the middle, organizations and upcoming events on the right. Filters live in the URL
// (?org=, ?q=, ?photos=1, ?following=1) so a filtered feed can be shared.
export default function Feed() {
  const { user, can } = useAuth()
  const speak = useSpeakAs()
  const [params, setParams] = useSearchParams()
  const org = params.get('org'), photos = params.get('photos'), q = params.get('q') || '', following = user && params.get('following')
  const [search, setSearch] = useState(q)
  const pub = useApi('/public').data
  usePageTitle('Feed')
  const set = (k, v) => { const p = new URLSearchParams(params); v ? p.set(k, v) : p.delete(k); setParams(p, { replace: true }) }
  useEffect(() => { const t = setTimeout(() => search !== q && set('q', search.trim()), 350); return () => clearTimeout(t) }, [search])
  // OSA's own page comes first; its posts are org=osa
  const orgs = [{ id: 'osa', name: 'Office of Student Affairs', acronym: 'OSA', org_type: 'Official news' }, ...(pub?.orgs || [])]
  const picked = orgs.find((o) => String(o.id) === org)
  const query = new URLSearchParams(Object.entries({ org, photos, q, following }).filter(([, v]) => v)).toString()
  const filters = [[null, 'All posts', Newspaper], ['1', 'With photos', Image]]

  return (
    <div className="min-h-screen bg-canvas">
      <PublicHeader />
      <div className="mx-auto grid max-w-7xl gap-6 px-4 py-8 sm:px-8 lg:grid-cols-[250px_minmax(0,1fr)_300px]">
        {/* left: identity + filters */}
        <aside className="space-y-4 lg:sticky lg:top-32 lg:self-start">
          <div className="overflow-hidden rounded-2xl border border-line bg-white">
            <div className="h-14 bg-navy" />
            <div className="-mt-7 px-5 pb-5">
              {user ? <>
                <OrgBadge logo={user.org_logo} name={user.kind === 'admin' ? 'OSA' : user.org_name} size="size-14 border-4 border-white" />
                <div className="mt-2 font-semibold text-navy">{user.kind === 'admin' ? 'Office of Student Affairs' : user.org_name}</div>
                <div className="text-xs text-muted">{user.name} · {user.role}</div>
                <p className="mt-3 text-xs text-muted">{user.kind === 'admin' ? 'You react and comment as OSA.' : !speak.org ? 'You react and comment as yourself.' : `You react and comment as ${speak.org.name}.${speak.orgs.length > 1 ? ' Switch organizations with the picture next to any comment box.' : ''}`}</p>
                <Link to={user.kind === 'admin' ? '/admin' : '/org'} className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-navy hover:underline"><LayoutDashboard className="size-4" />Dashboard</Link>
              </> : <>
                <OrgBadge name="OSA" size="size-14 border-4 border-white" />
                <div className="mt-2 font-semibold text-navy">Organization feed</div>
                <p className="mt-1 text-sm text-muted">Updates from OSA and USTP student organizations. Sign in with your organization account to react and comment.</p>
                <Link to="/signin?next=/feed" className="mt-4 flex items-center justify-center gap-2 rounded-full bg-navy px-4 py-2 text-sm font-semibold text-white hover:bg-ink">Sign in<ArrowRight className="size-4" /></Link>
              </>}
            </div>
          </div>
          <nav className="rounded-2xl border border-line bg-white p-2" aria-label="Feed filters">
            {filters.map(([v, label, Icon]) => (
              <button key={label} onClick={() => set('photos', v)} aria-current={(photos || null) === v ? 'true' : undefined}
                className={cx('flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium', (photos || null) === v ? 'bg-surface-2 text-navy' : 'text-muted hover:bg-surface-2 hover:text-navy')}>
                <Icon className="size-[18px]" />{label}
              </button>
            ))}
          </nav>
        </aside>

        {/* middle: search, composer, posts */}
        <main className="min-w-0 space-y-4">
          <label className="relative block">
            <Search className="absolute left-4 top-3 size-4 text-muted" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search posts and organizations" aria-label="Search posts"
              className="w-full rounded-full border border-line bg-white py-2.5 pl-11 pr-4 text-sm text-text outline-none placeholder:text-muted focus:border-navy" />
          </label>
          {user && <Segmented options={[['', 'All'], ['1', 'Following']]} value={following || ''} onChange={(v) => set('following', v)} />}
          {(picked || q) && (
            <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
              Showing
              {picked && <Chip onClear={() => set('org', null)}>{picked.name}</Chip>}
              {q && <Chip onClear={() => { setSearch(''); set('q', null) }}>"{q}"</Chip>}
            </div>
          )}
          <PostFeed key={query} query={query} compose={!q && (user?.kind === 'admin' ? (!org || org === 'osa') && can('act.announcements_post') : (!org || org === String(user?.org_id)) && can('act.posts_write'))}
            empty={following ? 'No posts from organizations you follow yet. Follow organizations from their cards or pages.' : q || org || photos ? 'No posts match these filters.' : 'No posts yet. Organizations share their updates here.'} />
        </main>

        {/* right: organizations (click to filter) + upcoming events */}
        <aside className="space-y-4 lg:sticky lg:top-32 lg:self-start">
          <section className="rounded-2xl border border-line bg-white p-5">
            <h2 className="mb-3 font-mono text-xs uppercase tracking-[0.2em] text-muted">Organizations</h2>
            <ul className="space-y-1">
              {orgs.map((o) => (
                <li key={o.id} className="flex items-center gap-2">
                  <button onClick={() => set('org', String(o.id) === org ? null : String(o.id))}
                    className={cx('flex min-w-0 flex-1 items-center gap-3 rounded-xl p-2 text-left hover:bg-surface-2', String(o.id) === org && 'bg-surface-2')}>
                    <OrgBadge logo={o.logo_file} name={o.acronym || o.name} size="size-9" />
                    <span className="min-w-0"><span className="block truncate text-sm font-semibold text-navy">{o.name}</span><span className="block text-xs capitalize text-muted">{o.org_type}</span></span>
                  </button>
                  {o.id !== 'osa' && <Link to={`/orgs/${o.id}`} aria-label={`${o.name} page`} className="rounded-full p-2 text-muted hover:bg-surface-2 hover:text-navy"><ArrowRight className="size-4" /></Link>}
                </li>
              ))}
            </ul>
          </section>
          {pub?.events?.length > 0 && (
            <section className="rounded-2xl border border-line bg-white p-5">
              <h2 className="mb-3 font-mono text-xs uppercase tracking-[0.2em] text-muted">Upcoming events</h2>
              <ul className="space-y-3">
                {pub.events.slice(0, 4).map((e) => (
                  <li key={e.id}><Link to={`/events/${e.id}`} className="group flex gap-3">
                    <div className="w-11 shrink-0 rounded-lg border border-line py-1 text-center leading-none">
                      <div className="text-[10px] uppercase text-gold">{new Date(e.start_date + 'T00:00').toLocaleString('en-US', { month: 'short' })}</div>
                      <div className="font-display text-lg font-semibold text-navy">{e.start_date.slice(8)}</div>
                    </div>
                    <div className="min-w-0"><div className="truncate text-sm font-semibold text-navy group-hover:underline">{e.title}</div><div className="flex items-center gap-1 truncate text-xs text-muted"><MapPin className="size-3" />{e.acronym || e.org_name} · {e.venue_name}</div></div>
                  </Link></li>
                ))}
              </ul>
            </section>
          )}
          {/* the feed scrolls forever, so its footer links sit here (Facebook's right column) */}
          <nav aria-label="Site links" className="px-1 text-xs leading-6 text-muted">
            {[['/help', 'Help center'], ['/help/policies/privacy', 'Privacy'], ['/help/organizations/register', 'Create an organization'], ['/feed?org=osa', 'News from OSA'], ['/events', 'Events']].map(([to, l]) => (
              <Link key={to} to={to} className="mr-3 hover:text-navy hover:underline">{l}</Link>
            ))}
            <p>© {new Date().getFullYear()} OSA, USTP Cagayan de Oro</p>
          </nav>
        </aside>
      </div>
    </div>
  )
}

const Chip = ({ children, onClear }) => (
  <span className="inline-flex items-center gap-1 rounded-full border border-line bg-white py-1 pl-3 pr-1.5 font-medium text-navy">
    {children}<button onClick={onClear} aria-label="Clear filter" className="rounded-full p-0.5 hover:bg-surface-2"><X className="size-3.5" /></button>
  </span>
)
