import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { motion, useReducedMotion } from 'motion/react'
import { ArrowRight } from 'lucide-react'
import { Logo, cx } from './ui.jsx'
import { useAuth } from './lib.js'

// Public site nav, shared by the landing page and every public page (org, event, guide).
// Each item is its own page; the landing page keeps a short preview of each with a "See all" link.
const NAV = [['/events', 'Events'], ['/orgs', 'Organizations'], ['/feed', 'Feed']]

// Hover roll: the label slides up and a copy slides in from below
const Roll = ({ children }) => (
  <span className="relative block h-5 overflow-hidden leading-5">
    <span className="block transition-transform duration-300 ease-out group-hover:-translate-y-full">{children}</span>
    <span aria-hidden className="absolute inset-x-0 top-full block transition-transform duration-300 ease-out group-hover:-translate-y-full">{children}</span>
  </span>
)

// The current page is underlined (event and org pages count under their list). home: the gold Sign in CTA, landing page only.
export function NavLinks({ home = false }) {
  const { user } = useAuth()
  const path = useLocation().pathname
  const [hover, setHover] = useState(null)
  const on = hover ?? NAV.find(([to]) => path === to || path.startsWith(to + '/'))?.[0]
  return (
    <div className="ml-auto flex items-stretch border border-white/30 bg-ink/40 backdrop-blur-sm" onMouseLeave={() => setHover(null)}>
      {NAV.map(([to, label]) => (
        <Link key={to} to={to} onMouseEnter={() => setHover(to)} aria-current={path === to ? 'page' : undefined}
          className={cx('group relative hidden border-r border-white/30 px-5 py-3 text-[13px] font-medium uppercase tracking-wide transition-colors md:block', on === to ? 'text-gold' : 'text-white/85')}>
          <Roll>{label}</Roll>
          {on === to && <motion.span layoutId="nav-bar" className="absolute inset-x-0 bottom-0 h-0.5 bg-gold" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
        </Link>
      ))}
      <Link to={user ? (user.kind === 'admin' ? '/admin' : '/org') : '/signin'} className={cx('group flex items-center gap-2 px-5 py-3 text-[13px] uppercase tracking-wide transition-colors',
        home ? 'bg-gold font-bold text-ink hover:bg-white' : 'font-medium text-white/85 hover:text-gold')}>
        <Roll>{user ? 'Dashboard' : 'Sign in'}</Roll><ArrowRight className="size-4 transition-transform duration-300 group-hover:translate-x-1" />
      </Link>
    </div>
  )
}

// Quinn line: runs under the logo, then turns up to the top edge
export const QuinnLine = () => (
  <svg className="pointer-events-none absolute left-0 top-0 h-[84px] w-[470px]" viewBox="0 0 470 84" fill="none" stroke="#FCB316" strokeOpacity=".75">
    <path data-line strokeDasharray="600" d="M0 83 H420 a32 32 0 0 0 32 -32 V0" />
  </svg>
)

// Header for public pages other than the landing page
export const PublicHeader = () => (
  <header className="sticky top-0 z-30 overflow-x-clip bg-navy pb-6">
    <nav className="relative flex items-center gap-6 px-5 pt-6 text-sm text-white sm:px-8">
      <Link to="/" className="relative pb-4"><Logo light /></Link>
      <QuinnLine />
      <NavLinks />
    </nav>
  </header>
)

// motion.dev-style text reveal: each word slides up out of a mask and un-blurs, staggered, once in view.
// chars splits per letter instead (for the footer wordmark, no mask so tall glyphs aren't clipped).
export const Words = ({ children, delay = 0, chars = false, onLoad = false }) => {
  const still = useReducedMotion()
  if (still || typeof children !== 'string') return children
  const parts = chars ? [...children] : children.split(' ')
  const shown = { y: 0, opacity: 1, filter: 'blur(0px)' }
  return parts.map((w, i) => (
    <span key={i} className={cx('inline-block', !chars && '-mb-[0.15em] overflow-hidden pb-[0.15em] align-bottom')}>
      <motion.span className="inline-block" initial={{ y: chars ? '30%' : '100%', opacity: 0, filter: 'blur(6px)' }}
        {...(onLoad ? { animate: shown } : { whileInView: shown, viewport: { once: true } })}
        transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1], delay: delay + i * (chars ? 0.08 : 0.035) }}>
        {w}{!chars && i < parts.length - 1 && '\u00a0'}
      </motion.span>
    </span>
  ))
}


// Site footer for public pages.
export const SiteFooter = () => (
  <footer className="overflow-hidden border-t border-white/10 bg-navy px-5 pt-10 text-sm text-white sm:px-8">
    <div className="relative z-10 flex flex-wrap justify-between gap-8">
      <div className="grid grid-cols-2 gap-x-14 gap-y-6 sm:grid-cols-3">
        <ul className="leading-6"><li><Link to="/feed?org=osa" className="hover:text-gold">News from OSA</Link></li><li><Link to="/events" className="hover:text-gold">Events</Link></li><li><Link to="/orgs" className="hover:text-gold">Organizations</Link></li></ul>
        <ul className="leading-6"><li><Link to="/signin" className="hover:text-gold">Organization sign in</Link></li><li><Link to="/signin" className="hover:text-gold">OSA staff sign in</Link></li><li><Link to="/help" className="hover:text-gold">Help center</Link></li><li><Link to="/help/policies/privacy" className="hover:text-gold">Privacy</Link></li><li><Link to="/help/organizations/register" className="hover:text-gold">How to create an organization</Link></li></ul>
        <ul className="leading-6 text-white/50"><li>Office of Student Affairs</li><li>USTP Cagayan de Oro</li><li>C.M. Recto Ave, Lapasan</li></ul>
      </div>
      <p className="text-xs text-white/50">© {new Date().getFullYear()} OSA, USTP. All rights reserved.</p>
    </div>
    <div className="mt-16 flex flex-wrap items-end justify-between gap-4 pb-6">
      {/* decoration only: its letter boxes are taller than the 0.75 line height and reach up over the links, so it takes no clicks or text selection */}
      <div aria-hidden="true" className="pointer-events-none select-none font-display text-[26vw] font-medium leading-[0.75] tracking-tighter text-white sm:text-[18vw]"><Words chars>OSA</Words></div>
      <p className="pb-2 text-right font-medium text-gold"><Words delay={0.3}>Student leadership</Words><br /><Words delay={0.45}>& campus life</Words></p>
    </div>
  </footer>
)
