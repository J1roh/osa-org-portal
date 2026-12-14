import { Link } from 'react-router-dom'
import CampusMap, { MapLines } from '../CampusMap.jsx'
import { Logo, usePageTitle } from '../ui.jsx'

// 404 for unknown URLs, 403 for a signed-in user on the wrong portal.
// Full-screen campus map with the sign-in page's blur, fades and gold line grid; the code sits centered on top.
const COPY = {
  404: ['Page not found', 'You made it to campus, but this page is not on the map. It may have moved or the address was mistyped.'],
  403: ['No access', 'This part of campus is for another account. Sign in with the right one or head back.'],
}
const LINKS = [['/', 'Back to home'], ['/feed', 'Feed'], ['/orgs', 'Organizations'], ['/events', 'Events'], ['/signin', 'Sign in']]

export default function NotFound({ code = 404 }) {
  const [title, text] = COPY[code]
  usePageTitle(title)
  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden bg-navy text-white">
      <CampusMap className="absolute inset-0" pin={false} />
      <div className="pointer-events-none absolute inset-0 bg-navy/55" />
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[30%] bg-gradient-to-b from-ink/60 via-ink/20 to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[40%] bg-gradient-to-t from-ink via-ink/50 to-transparent" />
      <MapLines edge />

      <header className="relative p-6 sm:p-10"><Link to="/" className="inline-block"><Logo light /></Link></header>

      <main className="relative flex flex-1 flex-col items-center justify-center px-6 pb-24 text-center">
        <p className="font-mono text-xs font-bold uppercase tracking-[0.3em] text-gold">Error {code} · {title}</p>
        <h1 className="mt-2 font-display text-[34vw] font-semibold leading-[0.8] tracking-tighter sm:text-[22vw]" aria-label={`${code} ${title}`}>{code}</h1>
        <p className="mt-6 max-w-md text-white/80">{text}</p>
        <nav className="mt-8 flex flex-wrap justify-center gap-2 text-sm font-medium">
          {LINKS.map(([to, l], i) => (
            <Link key={to} to={to} className={i === 0
              ? 'border border-gold bg-gold px-5 py-2.5 text-ink hover:border-white hover:bg-white'
              : 'border border-white/30 px-5 py-2.5 text-white hover:border-gold hover:text-gold'}>{l}</Link>
          ))}
        </nav>
      </main>

      <p className="pointer-events-none absolute bottom-6 left-6 font-mono text-[11px] text-white/50 sm:left-10">8.4855° N, 124.6563° E · USTP Cagayan de Oro</p>
    </div>
  )
}
