import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { motion } from 'motion/react'
import { ArrowLeft, MapPin, Users, Facebook, Instagram, Music2, Youtube, Twitter, Linkedin, Globe } from 'lucide-react'
import { SOCIALS } from '../../shared/perms.js'
import { PublicHeader, SiteFooter } from '../PublicNav.jsx'
import { PostFeed } from '../Posts.jsx'
import { useApi, useAuth, fmtDate, media, socialsOf } from '../lib.js'
import { FollowButton } from '../components/FollowButton.jsx'
import { Loading, Empty, Avatar, listItem, usePageTitle } from '../ui.jsx'

const ICON = { facebook: Facebook, instagram: Instagram, tiktok: Music2, youtube: Youtube, x: Twitter, linkedin: Linkedin, website: Globe }

// Contact can be an email or a link; anything else shows as plain text
const contactHref = (c) => (/^https?:\/\//i.test(c) ? c : /^[^\s@]+@[^\s@]+$/.test(c) ? `mailto:${c}` : null)

export default function OrgProfile() {
  const { id } = useParams()
  const { data, error } = useApi(`/public/orgs/${id}`)
  usePageTitle(data?.org?.name)
  const { user } = useAuth()
  const [followers, setFollowers] = useState(null)
  if (error) return <Shell><Empty>{error}</Empty></Shell>
  if (!data) return <Shell><Loading /></Shell>
  const { org, officers, events, reports } = data
  const href = org.contact && contactHref(org.contact)
  const socials = SOCIALS.filter(([k]) => socialsOf(org.socials)[k])
  return (
    <Shell>
      {/* LinkedIn / X style profile header: banner, logo overlapping its bottom edge, actions on the right */}
      <section className="mx-auto max-w-6xl px-5 pt-6 sm:px-8">
        <Link to="/orgs" className="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-navy"><ArrowLeft className="size-4" />All organizations</Link>
        <div className="overflow-hidden rounded-xl border border-line bg-white">
          {org.banner_file
            ? <img src={media(org.banner_file)} alt={`${org.name} header`} className="aspect-[2048/758] max-h-[360px] w-full object-cover" />
            : <div className="h-40 bg-navy sm:h-52" />}
          <div className="px-5 pb-6 sm:px-8">
            <div className="flex flex-wrap items-end justify-between gap-3">
              {org.logo_file
                ? <img src={media(org.logo_file)} alt={`${org.name} logo`} className="-mt-14 size-28 rounded-xl border-4 border-white bg-white object-cover shadow-sm sm:-mt-20 sm:size-36" />
                : <span className="-mt-14 flex size-28 items-center justify-center rounded-xl border-4 border-white bg-gold font-display text-3xl font-bold text-ink sm:-mt-20 sm:size-36">{(org.acronym || org.name).slice(0, 4)}</span>}
              <div className="flex items-center gap-2 pt-3">
                <FollowButton orgId={org.id} onChange={(r) => setFollowers(r.followers)} className="px-4 py-1.5 text-sm" />
                {href && <a href={href} target="_blank" rel="noreferrer" className="rounded-full border border-navy px-4 py-1.5 text-sm font-semibold text-navy hover:bg-navy hover:text-white">Contact</a>}
                <a href="#join" className="rounded-full bg-navy px-4 py-1.5 text-sm font-semibold text-white hover:bg-ink">How to join</a>
              </div>
            </div>
            <h1 className="mt-3 font-display text-3xl font-semibold tracking-tight text-navy sm:text-4xl">{org.name}</h1>
            <p className="text-sm text-muted">{org.acronym && `@${org.acronym.toLowerCase()} · `}<span className="capitalize">{org.org_type}</span> organization · USTP Cagayan de Oro</p>
            {org.description && <p className="mt-3 max-w-2xl text-text/80">{org.description}</p>}
            <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted">
              <span><b className="text-navy">{followers ?? data.followers}</b> follower{(followers ?? data.followers) === 1 ? '' : 's'}</span>
              <span><b className="text-navy">{officers.length}</b> officer{officers.length === 1 ? '' : 's'}</span>
              <span><b className="text-navy">{events.length}</b> upcoming event{events.length === 1 ? '' : 's'}</span>
              <span><b className="text-navy">{reports.length}</b> accomplishment{reports.length === 1 ? '' : 's'}</span>
            </p>
            {socials.length > 0 && (
              <div className="mt-4 flex flex-wrap gap-2">
                {socials.map(([k, label]) => { const Icon = ICON[k]; return (
                  <a key={k} href={socialsOf(org.socials)[k]} target="_blank" rel="noreferrer" aria-label={label} title={label}
                    className="flex size-9 items-center justify-center rounded-full border border-line text-navy transition hover:border-navy hover:bg-navy hover:text-white"><Icon className="size-4" /></a>
                ) })}
              </div>
            )}
          </div>
        </div>
      </section>

      <main className="mx-auto grid max-w-6xl gap-12 px-5 py-10 sm:px-8 lg:grid-cols-[1fr_340px]">
        <div className="space-y-12">
          <Block title="What we do">{org.mission ? <p className="whitespace-pre-line text-text/80">{org.mission}</p> : <Empty>This organization has not added its programs yet.</Empty>}</Block>

          <Block title="Posts"><PostFeed query={`org=${org.id}`} empty="No posts yet." /></Block>

          <Block title="Upcoming events">
            {events.length ? (
              <ul className="divide-y divide-line rounded-xl border border-line bg-white">
                {events.map((e, i) => (
                  <motion.li key={e.id} {...listItem(i)}><Link to={`/events/${e.id}`} className="flex items-center gap-5 px-5 py-4 hover:bg-canvas">
                    <div className="w-14 text-center font-display leading-none text-navy"><div className="text-3xl font-semibold">{e.start_date.slice(8)}</div><div className="text-xs uppercase text-gold">{new Date(e.start_date + 'T00:00').toLocaleString('en-US', { month: 'short' })}</div></div>
                    <div><div className="font-semibold text-navy">{e.title}</div><div className="flex items-center gap-1 text-sm text-muted"><MapPin className="size-3.5" />{e.venue_name} · {fmtDate(e.start_date)}</div></div>
                  </Link></motion.li>
                ))}
              </ul>
            ) : <Empty>No upcoming events.</Empty>}
          </Block>

          <Block title="Accomplishments">
            {reports.length ? (
              <div className="grid gap-3 sm:grid-cols-2">
                {reports.map((r, i) => (
                  <motion.article key={r.id} {...listItem(i)} className="rounded-xl border border-line bg-white p-5">
                    <div className="font-mono text-xs text-muted">{fmtDate(r.start_date)} · {r.venue_name}</div>
                    <h3 className="mt-1 font-semibold text-navy">{r.title}</h3>
                    {r.report_summary && <p className="mt-2 text-sm text-text/75">{r.report_summary}</p>}
                    {r.report_participants > 0 && <p className="mt-3 flex items-center gap-1 text-xs font-medium text-navy"><Users className="size-3.5 text-gold" />{r.report_participants} participants</p>}
                  </motion.article>
                ))}
              </div>
            ) : <Empty>No accomplishment reports yet.</Empty>}
          </Block>
        </div>

        <aside className="space-y-6">
          <div id="join" className="scroll-mt-6 rounded-xl bg-gold p-6 text-ink">
            <h2 className="font-display text-xl font-bold">How to join</h2>
            <p className="mt-2 whitespace-pre-line text-sm">{org.how_to_join || 'Contact the organization or visit the Office of Student Affairs to ask about membership.'}</p>
            {org.contact && (href ? <a href={href} target="_blank" rel="noreferrer" className="mt-4 inline-block break-all rounded-full bg-ink px-4 py-2 text-sm font-semibold text-white">{org.contact}</a> : <p className="mt-4 text-sm font-semibold">{org.contact}</p>)}
          </div>
          <div className="rounded-xl border border-line bg-white p-6">
            <h2 className="mb-4 font-mono text-xs uppercase tracking-[0.2em] text-muted">Officers</h2>
            {org.adviser && org.adviser !== 'TBA' && <p className="mb-3 text-sm"><span className="text-muted">Adviser:</span> {org.adviser}</p>}
            {officers.length ? (
              <ul className="space-y-3">{officers.map((m) => <li key={m.full_name + m.position} className="flex items-center gap-3 text-sm"><Avatar name={m.full_name} /><div><div className="font-medium text-navy">{m.full_name}</div><div className="text-xs text-muted">{m.position}</div></div></li>)}</ul>
            ) : <p className="text-sm text-muted">Not listed yet.</p>}
          </div>
        </aside>
      </main>
      {/* Sticky mobile actions: follow (or sign in to follow) and how to join */}
      <div className="h-20 sm:hidden" />
      <div className="fixed inset-x-0 bottom-0 z-30 flex gap-2 border-t border-line bg-white p-3 sm:hidden">
        {user ? <FollowButton orgId={org.id} onChange={(r) => setFollowers(r.followers)} className="flex-1 justify-center py-2.5 text-sm" />
          : <Link to={`/signin?next=/orgs/${org.id}`} className="flex-1 rounded-full border border-navy py-2.5 text-center text-sm font-semibold text-navy">Sign in to follow</Link>}
        <a href="#join" className="flex-1 rounded-full bg-navy py-2.5 text-center text-sm font-semibold text-white">How to join</a>
      </div>
    </Shell>
  )
}

const Block = ({ title, children }) => (
  <section><h2 className="mb-4 font-mono text-xs uppercase tracking-[0.2em] text-muted">{title}</h2>{children}</section>
)

export const Shell = ({ children }) => (
  <div className="flex min-h-screen flex-col bg-canvas">
    <PublicHeader />
    <div className="flex-1">{children}</div>
    <SiteFooter />
  </div>
)
