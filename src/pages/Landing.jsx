import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { motion, useReducedMotion } from 'motion/react'
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
gsap.registerPlugin(ScrollTrigger)
import { ArrowRight } from 'lucide-react'
import { useApi, today } from '../lib.js'
import { Logo, Empty, Loading, cx, usePageTitle } from '../ui.jsx'
import CampusMap, { MapLines } from '../CampusMap.jsx'
import { LatestPosts } from '../Posts.jsx'
import { NavLinks, QuinnLine, SiteFooter, Words } from '../PublicNav.jsx'
import { OsaPostCard, EventCard, OrgCard, SeeAll } from './Directory.jsx'

// Process steps shown on the hero card (header inspo: numbered step card over the photo)
const STEPS = [
  ['Submit requirements', 'Upload your accreditation papers and follow each one: To Review, To Revise, Approved.'],
  ['Get accredited', 'OSA checks your files. Accredited organizations are listed on this page.'],
  ['Request an activity', 'Pick the venue, attach the SARF, LIB and Program Design, and send it for approval.'],
  ['Routing approvals', 'SWDU Unit Head, OSA Director and VCSAS review in order. You are notified at every step.'],
  ['Hold your event', 'Approved events appear here under Active and Upcoming Events.'],
  ['File the report', 'After the event, file the accomplishment report in the portal.'],
]

export default function Landing() {
  const { data, loading } = useApi('/public')
  const news = useApi('/posts?org=osa&public=1&limit=4')
  usePageTitle(undefined)
  const root = useRef(null)
  const [step, setStep] = useState(0)
  const [when, setWhen] = useState('upcoming')

  useEffect(() => {
    const ctx = gsap.context(() => {
      gsap.from('[data-reveal]', { y: 40, opacity: 0, duration: 0.9, stagger: 0.1, ease: 'power3.out' })
      gsap.from('[data-line]', { strokeDashoffset: (i, el) => el.getAttribute('stroke-dasharray'), duration: 2.2, ease: 'power2.inOut', stagger: 0.15 })
      // Scroll parallax: map drifts down slowly, lines a bit faster, text rises and fades
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
        const st = { trigger: '[data-hero]', start: 'top top', end: 'bottom top', scrub: true }
        gsap.to('[data-px="map"]', { yPercent: 55, ease: 'none', scrollTrigger: st })
        gsap.to('[data-px="lines"]', { yPercent: 30, ease: 'none', scrollTrigger: st })
        gsap.to('[data-px="text"]', { y: -120, opacity: 0, ease: 'none', scrollTrigger: st })
      }
    }, root)
    const t = setInterval(() => setStep((s) => (s + 1) % STEPS.length), 4500)
    return () => { ctx.revert(); clearInterval(t) }
  }, [])

  const now = today()
  const allEvents = data?.events || []
  const events = allEvents.filter((e) => (when === 'active' ? e.start_date <= now : e.start_date > now))

  return (
    <div ref={root} className="min-h-screen bg-canvas">
      {/* Hero: 3D map of USTP CDO in OSA navy, Quinn-style nav on top */}
      <header data-hero className="relative flex min-h-[640px] h-[78vh] flex-col overflow-hidden bg-navy">
        <div data-px="map" className="absolute inset-0"><CampusMap className="absolute inset-0" /></div>
        <MapLines data-px="lines" />
        {/* dark fade from the text line down (the map draws its own tilt-shift blur) */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[45%]">
          <div className="absolute inset-0 bg-gradient-to-t from-ink via-ink/60 to-transparent" />
        </div>

        {/* same dark fade, mirrored at the top behind the nav */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-[25%]">
          <div className="absolute inset-0 bg-gradient-to-b from-ink/45 via-ink/15 to-transparent" />
        </div>

        {/* Quinn nav: logo left on a thin line, plain links right */}
        <nav className="relative z-10 flex items-center gap-6 px-5 pt-6 text-sm text-white sm:px-8">
          <Link to="/" className="relative pb-4"><Logo light /></Link>
          {/* Quinn line: runs under the logo, then turns up to the top edge */}
          <QuinnLine />
          <NavLinks home />
        </nav>

        <div data-px="text" className="pointer-events-none relative z-10 mt-auto grid gap-6 px-5 pb-16 sm:px-8 lg:grid-cols-[1fr_360px] lg:items-end">
          <div>
            <p data-reveal className="mb-4 font-mono text-xs uppercase tracking-[0.2em] text-gold">USTP Cagayan de Oro</p>
            <h1 className="font-display text-[clamp(2.25rem,calc((100vw-460px)/15),5.75rem)] font-semibold leading-[1] tracking-tight text-white">
              <span className="sm:whitespace-nowrap"><Words onLoad delay={0.2}>Start an org. Plan an event.</Words></span><br className="hidden sm:block" /> <span className="whitespace-nowrap"><Words onLoad delay={0.45}>Get it approved.</Words></span>
            </h1>
          </div>
          <div data-reveal className="pointer-events-auto rounded-md bg-canvas p-5">
            <div className="mb-3 flex gap-1.5" aria-hidden>
              {STEPS.map((_, i) => <button key={i} onClick={() => setStep(i)} className={cx('h-1.5 rounded-full transition-all', i === step ? 'w-6 bg-navy' : 'w-1.5 bg-line')} tabIndex={-1} />)}
            </div>
            <motion.div key={step} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4 }}>
              <h2 className="font-display text-lg font-bold text-navy"><span className="mr-2 font-mono text-sm text-gold">{String(step + 1).padStart(2, '0')}</span>{STEPS[step][0]}</h2>
              <p className="mt-1 text-sm text-text/75">{STEPS[step][1]}</p>
            </motion.div>
          </div>
        </div>

        {/* Notched tag */}
        <div className="absolute bottom-0 left-0 z-10 flex items-center gap-2 bg-canvas py-2 pl-5 pr-10 text-xs font-medium text-navy [clip-path:polygon(0_0,85%_0,100%_100%,0_100%)] sm:pl-8">
          <span className="size-2 rounded-full border-2 border-gold" />Office of Student Affairs · USTP
        </div>
      </header>

      {/* Intro band: big heading left, short text + CTA right */}
      <section className="border-b border-line">
        <div className="mx-auto grid max-w-7xl gap-8 px-5 py-14 sm:px-8 lg:grid-cols-[1.6fr_1fr]">
          <h2 className="font-display text-4xl font-semibold leading-tight tracking-tight text-navy sm:text-5xl"><Words>Your central hub for organization accreditation and event approvals.</Words></h2>
          <div className="flex flex-col justify-end gap-5 border-line lg:border-l lg:pl-10">
            <p className="text-text/75"><Words delay={0.3}>Organizations follow their requirements and activity requests in one place. OSA reviews, routes and approves, and every step is logged.</Words></p>
            <Link to="/signin" className="inline-flex w-fit items-center gap-2 rounded-md bg-gold px-5 py-2.5 text-sm font-semibold text-ink hover:bg-[#e9a40f]">Sign in to the portal <ArrowRight className="size-4" /></Link>
          </div>
        </div>
      </section>

      {/* footer reveal (motion.dev): the page slides up off the footer, which waits underneath */}
      <main className="relative z-10 bg-canvas pb-px">
        {/* OSA news stays first after the intro (spec 5): OSA's latest feed posts */}
        <section id="announcements" className="mx-auto max-w-7xl scroll-mt-4 px-5 py-14 sm:px-8">
          <div className="flex flex-wrap items-baseline justify-between gap-3"><Eyebrow>News from OSA</Eyebrow><SeeAll to="/feed?org=osa">All OSA posts</SeeAll></div>
          {!news.data ? <Loading /> : news.data.length ? (
            <div className="grid gap-3 md:grid-cols-2">{news.data.map((p, i) => <OsaPostCard key={p.id} p={p} i={i} />)}</div>
          ) : <Empty>No news from OSA right now.</Empty>}
        </section>

        {/* Events (Old Tom Capital style): split intro with big figures, then label + arrow over tall panels */}
        <section id="events" className="scroll-mt-4 bg-ink text-[#ECEBE4]">
          <div className="mx-auto grid max-w-7xl border-x border-white/10 lg:grid-cols-2">
            <div className="flex flex-col gap-6 border-white/10 px-5 py-14 sm:px-8 lg:border-r">
              <h2 className="text-xl"><Words>Campus Events in Plain Sight</Words></h2>
              <p className="max-w-md text-2xl leading-snug text-white/70"><Words delay={0.2}>Every event here passed SWDU, the OSA Director and VCSAS. Approved requests appear the moment OSA publishes them.</Words></p>
              <div className="mt-auto flex gap-2">
                {[['active', 'Active Events'], ['upcoming', 'Upcoming Events']].map(([v, l]) => (
                  <button key={v} onClick={() => setWhen(v)} className={cx('rounded-full px-4 py-2 text-[11px] font-semibold uppercase tracking-wider', when === v ? 'bg-[#D9D5C3] text-ink' : 'border border-white/20 text-white/70 hover:text-white')}>{l}</button>
                ))}
              </div>
            </div>
            <div className="divide-y divide-white/10">
              {[[allEvents.filter((e) => e.start_date <= now).length, 'Active events', 'Happening today across campus'],
                [allEvents.filter((e) => e.start_date > now).length, 'Upcoming events', 'Approved and published by OSA'],
                [data?.orgs.length ?? 0, 'Accredited organizations', 'Listed below with their profile']].map(([n, l, sub]) => (
                <div key={l} className="px-5 py-8 sm:px-8">
                  {/* number left, label + sub stacked right (Jiroh's ref) */}
                  <div className="flex items-center gap-6">
                    <div className="w-24 shrink-0 font-display text-7xl font-semibold leading-none text-white tabular-nums">{loading ? '–' : <Words chars>{String(n).padStart(2, '0')}</Words>}</div>
                    <div>
                      <div className="font-display text-2xl font-semibold leading-tight text-white"><Words delay={0.1}>{l}</Words></div>
                      <p className="mt-1 text-sm text-white/60"><Words delay={0.3}>{sub}</Words></p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="mx-auto max-w-7xl border-x border-t border-white/10 px-5 py-12 sm:px-8">
            {loading ? <Loading /> : events.length ? (
              <div className="group/ev grid gap-4 md:grid-cols-3">{events.slice(0, 3).map((e, i) => <EventCard key={e.id} e={e} i={i} />)}</div>
            ) : <div className="border border-dashed border-white/20 p-10 text-center text-sm text-white/50">{when === 'active' ? 'No events happening today.' : 'No upcoming approved events yet.'}</div>}
            <div className="mt-8"><SeeAll light to={`/events${when === 'active' ? '?when=active' : ''}`}>All events, including past ones</SeeAll></div>
          </div>
        </section>

        <section id="organizations" className="mx-auto max-w-7xl scroll-mt-4 px-5 py-14 sm:px-8">
          <div className="flex flex-wrap items-baseline justify-between gap-3"><Eyebrow>Accredited Organizations</Eyebrow>{!loading && <SeeAll to="/orgs">All {data.orgs.length} organizations</SeeAll>}</div>
          {loading ? <Loading /> : data.orgs.length ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{data.orgs.slice(0, 6).map((o, i) => <OrgCard key={o.id} o={o} i={i} />)}</div>
          ) : <Empty>No accredited organizations yet.</Empty>}
        </section>

        <LatestPosts title={<div className="mb-6 flex flex-wrap items-end justify-between gap-3"><Eyebrow>Latest from organizations</Eyebrow><Link to="/feed" className="group inline-flex items-center gap-1.5 text-sm font-semibold text-navy hover:underline">Open the feed<ArrowRight className="size-4 text-gold transition-transform group-hover:translate-x-1" /></Link></div>} />
      </main>

      <SiteFooter />
    </div>
  )
}

// Nav after portfolio.jmraut.dev: hard-bordered boxes, label rolls up on hover,
// one gold bar slides to the hovered (or current) link, gold CTA turns white on hover.
// No viewport margin, so text at the very end of the page still triggers.

const Eyebrow = ({ children, light }) => (
  <h2 className={cx('mb-6 flex items-center gap-3 font-mono text-xs uppercase tracking-[0.2em]', light ? 'text-gold' : 'text-muted')}>
    <motion.span initial={{ scaleX: 0 }} whileInView={{ scaleX: 1 }} viewport={{ once: true }} transition={{ duration: 0.6 }} className="h-px w-8 origin-left bg-gold" /><span><Words delay={0.15}>{children}</Words></span>
  </h2>
)
