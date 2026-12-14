import { Link, useParams } from 'react-router-dom'
import { motion } from 'motion/react'
import { ArrowLeft, ArrowUpRight, MapPin } from 'lucide-react'
import { useApi, fmtDate, media } from '../lib.js'
import { Loading, Empty, OsaMark, usePageTitle } from '../ui.jsx'
import { Shell } from './OrgProfile.jsx'
import { MapView, USTP, directionsUrl } from '../Activity.jsx'

const month = (d) => new Date(d + 'T00:00').toLocaleString('en-US', { month: 'short' })
const weekday = (d) => new Date(d + 'T00:00').toLocaleString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })

// Luma-style event page: poster and host on the left, details on the right
export default function EventPage() {
  const { id } = useParams()
  const { data, error } = useApi(`/public/events/${id}`)
  usePageTitle(data?.event?.title)
  if (error) return <Shell><Empty>{error}</Empty></Shell>
  if (!data) return <Shell><Loading /></Shell>
  const e = data.event
  const multi = e.end_date !== e.start_date
  const where = e.lat && e.lng ? `${e.lat},${e.lng}` : [e.venue_name, e.address || 'USTP Cagayan de Oro'].join(', ')
  const maps = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(where)}`
  return (
    <Shell>
      <main className="mx-auto max-w-5xl px-5 py-10 sm:px-8">
        <Link to="/events" className="mb-8 inline-flex items-center gap-1 text-sm text-muted hover:text-navy"><ArrowLeft className="size-4" />All events</Link>
        <div className="grid gap-10 md:grid-cols-[340px_1fr]">
          <motion.aside initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
            {e.poster_file ? <img src={media(e.poster_file)} alt={`${e.title} poster`} className="w-full border border-line bg-navy" /> : (
            <div className="relative flex aspect-[4/5] flex-col justify-between overflow-hidden bg-navy p-6 text-white">
              <OsaMark light className="absolute -right-16 -top-8 w-80 opacity-10" />
              <div className="font-display text-8xl font-medium leading-none">{e.start_date.slice(8)}<span className="ml-2 text-xl uppercase text-gold">{month(e.start_date)}</span></div>
              <div className="relative font-display text-2xl font-semibold leading-tight">{e.title}</div>
            </div>)}
            <div>
              <h2 className="border-b border-line pb-2 text-sm font-medium text-muted">Hosted by</h2>
              {e.org_public ? (
                <Link to={`/orgs/${e.org_id}`} className="group mt-3 flex items-center gap-3">
                  {e.logo_file ? <img loading="lazy" decoding="async" src={media(e.logo_file)} alt={e.org_name} className="size-10 border border-line bg-white object-cover" />
                    : <span className="flex size-10 items-center justify-center bg-gold font-display text-xs font-bold text-ink">{(e.acronym || e.org_name).slice(0, 4)}</span>}
                  <span className="font-semibold text-navy group-hover:underline">{e.org_name}</span>
                  <ArrowUpRight className="ml-auto size-4 text-muted" />
                </Link>
              ) : <p className="mt-3 font-semibold text-navy">{e.org_name}</p>}
            </div>
          </motion.aside>

          <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.08 }}>
            <p className="font-mono text-xs uppercase tracking-[0.2em] text-gold">{e.activity_type} event · {e.location === 'in' ? 'On campus' : 'Off campus'}</p>
            <h1 className="mt-2 font-display text-4xl font-semibold tracking-tight text-navy sm:text-5xl">{e.title}</h1>

            <div className="mt-8 space-y-5">
              <Row icon={<div className="text-center leading-none"><div className="text-[10px] uppercase text-muted">{month(e.start_date)}</div><div className="font-semibold text-navy">{e.start_date.slice(8)}</div></div>}>
                <div className="font-semibold text-navy">{weekday(e.start_date)}{multi && ` to ${weekday(e.end_date)}`}</div>
                <div className="text-sm text-muted">{fmtDate(e.start_date)}{multi && ` – ${fmtDate(e.end_date)}`}</div>
              </Row>
              <Row icon={<MapPin className="size-5 text-navy" />}>
                <a href={maps} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-navy hover:underline">{e.venue_name}<ArrowUpRight className="size-4" /></a>
                <div className="text-sm text-muted">{e.address || 'USTP Cagayan de Oro'}</div>
              </Row>
            </div>
            {/* in-campus events pin the campus; outside events pin their exact spot */}
            <div className="mt-6 space-y-2">
              <MapView lat={e.lat || USTP[0]} lng={e.lng || USTP[1]} />
              <a href={directionsUrl(e.lat || USTP[0], e.lng || USTP[1])} target="_blank" rel="noreferrer" className="inline-flex rounded-lg border border-navy px-4 py-2 text-sm font-medium text-navy hover:bg-navy hover:text-white">Get directions</a>
            </div>

            <section className="mt-10">
              <h2 className="border-b border-line pb-2 text-sm font-medium text-muted">About event</h2>
              {e.description ? <p className="mt-4 whitespace-pre-line text-text/80">{e.description}</p> : <p className="mt-4 text-muted">Details will be posted by the organizer.</p>}
            </section>

            {e.org_description && (
              <section className="mt-10">
                <h2 className="border-b border-line pb-2 text-sm font-medium text-muted">About the organizer</h2>
                <p className="mt-4 text-text/80">{e.org_description}</p>
              </section>
            )}
          </motion.div>
        </div>
      </main>
    </Shell>
  )
}

const Row = ({ icon, children }) => (
  <div className="flex items-center gap-4">
    <span className="flex size-12 shrink-0 items-center justify-center border border-line bg-white">{icon}</span>
    <div>{children}</div>
  </div>
)
