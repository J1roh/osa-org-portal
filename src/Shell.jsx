import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { motion, AnimatePresence } from 'motion/react'
import { LogOut, KeyRound, Menu, Search, ChevronRight, ChevronDown, PanelLeftClose, PanelLeftOpen, CornerDownLeft, Sun, Moon, Building2, CalendarDays, BookOpen, Newspaper, LifeBuoy } from 'lucide-react'
import { api, useAuth, confirmLeave } from './lib.js'
import { OsaMark, cx, Modal, Field, PasswordInput, Button, ErrorText, useAction, Avatar } from './ui.jsx'
import { PASSWORD_RULE, passwordProblem } from '../shared/password.js'

// Dashboard layout shared by both portals (SaaSable reference): grouped sidebar, top bar with
// breadcrumbs, Ctrl K page search and the user menu. Dark theme comes from the .dash scope in index.css.
// `nav` items: { to, label, icon, end, badge, group }
export default function Shell({ nav, subtitle, topRight, workspace, children }) {
  const { user } = useAuth()
  const loc = useLocation()
  const [open, setOpen] = useState(false) // mobile drawer
  const [slim, setSlim] = useState(() => localStorage.getItem('osa.slim') === '1')
  const [pw, setPw] = useState(false)
  // Light by default. Saved only when the user flips the toggle (new key: the old one stored dark for everyone automatically).
  const [light, setLight] = useState(() => localStorage.getItem('osa.theme.v2') !== 'dark')
  const toggleTheme = () => { localStorage.setItem('osa.theme.v2', light ? 'dark' : 'light'); setLight(!light) }
  const [finder, setFinder] = useState(false)
  useEffect(() => localStorage.setItem('osa.slim', slim ? '1' : '0'), [slim])
  useEffect(() => {
    const key = (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setFinder(true) } }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [])

  // Breadcrumbs: portal home > current section > detail page
  const root = nav[0].to
  const section = nav.filter((n) => n.to !== root && loc.pathname.startsWith(n.to)).sort((a, b) => b.to.length - a.to.length)[0]
  const rest = section && loc.pathname.slice(section.to.length).split('/').filter(Boolean)
  const crumbs = [['Home', root], section && [section.label, section.to], rest?.length && [rest[0] === 'new' ? 'New' : 'Details']].filter(Boolean)

  // Consecutive items with the same group share one heading
  const groups = nav.reduce((g, n) => { const last = g[g.length - 1]; if (last && last.name === (n.group || '')) last.items.push(n); else g.push({ name: n.group || '', items: [n] }); return g }, [])

  return (
    <div className={cx('dash', light && 'light', 'min-h-screen transition-[padding] duration-300', slim ? 'lg:pl-[76px]' : 'lg:pl-64')}>
      <aside className={cx('fixed inset-y-0 left-0 z-40 flex flex-col border-r border-line bg-canvas transition-[transform,width] duration-300 lg:translate-x-0',
        slim ? 'w-64 lg:w-[76px]' : 'w-64', open ? 'translate-x-0' : '-translate-x-full')}>
        <div className={cx('flex h-16 items-center border-b border-line px-4', slim ? 'lg:justify-center' : 'justify-between')}>
          <Link to={root} className={cx('flex items-center gap-2.5', slim && 'lg:hidden')}>
            <OsaMark light={!light} className="h-8 w-auto" />
            <span className="border-l border-line pl-2.5 text-[11px] font-semibold uppercase leading-tight tracking-wide text-text">OrgHub<span className="block font-normal normal-case tracking-normal text-muted">{subtitle}</span></span>
          </Link>
          <button onClick={() => setSlim(!slim)} className="hidden rounded-md border border-line p-1.5 text-muted hover:text-text lg:block" aria-label={slim ? 'Expand sidebar' : 'Collapse sidebar'}>
            {slim ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
          </button>
        </div>

        {/* Workspace card (Tracelo reference): which org or office this account works for */}
        <div className="mx-3 mt-3 rounded-xl border border-line bg-white">
        <div className={cx('flex items-center gap-3 p-2.5', slim && 'lg:justify-center lg:p-2')}>
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-gold font-display text-xs font-bold text-ink">{(user.org_name ? initials(user.org_name) : 'OSA')}</span>
          <span className={cx('min-w-0', slim && 'lg:hidden')}>
            <span className="block truncate text-sm font-semibold text-text">{user.org_name || 'Office of Student Affairs'}</span>
            <span className="block truncate text-xs text-muted">{user.role}</span>
          </span>
        </div>
        {workspace && <div className={cx('border-t border-line p-2', slim && 'lg:hidden')}>{workspace}</div>}
        </div>

        <nav className="mt-2 flex-1 overflow-y-auto px-3 pb-4">
          {groups.map((g, gi) => (
            <div key={gi} className="mt-4 first:mt-2">
              {g.name && <p className={cx('mb-1.5 px-3 text-[11px] font-medium text-muted', slim && 'lg:hidden')}>{g.name}</p>}
              {slim && gi > 0 && <div className="mx-3 mb-2 hidden border-t border-line lg:block" />}
              <div className="space-y-0.5">
                {g.items.map(({ to, label, icon: Icon, end, badge }) => (
                  <NavLink key={to} to={to} end={end} onClick={() => setOpen(false)} title={slim ? label : undefined}
                    className={({ isActive }) => cx('relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors',
                      slim && 'lg:justify-center', isActive ? 'bg-navy font-semibold text-white' : 'text-muted hover:bg-white hover:text-text')}>
                    <Icon className="size-[18px] shrink-0" />
                    <span className={cx('flex-1', slim && 'lg:hidden')}>{label}</span>
                    {!!badge && <span className={cx('rounded-md bg-gold px-1.5 text-[11px] font-bold text-ink', slim && 'lg:absolute lg:right-1 lg:top-0.5 lg:px-1')}>{badge}</span>}
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </nav>
        {/* Way out to the public side, pinned at the bottom (Roblox Creator Hub's "Roblox.com / Studio" links) */}
        <div className="space-y-0.5 border-t border-line px-3 py-3">
          {[['/feed', 'Feed', Newspaper], ['/help', 'Help center', LifeBuoy]].map(([to, label, Icon]) => (
            <Link key={to} to={to} title={slim ? label : undefined} className={cx('flex items-center gap-3 rounded-lg px-3 py-2 text-sm text-muted transition-colors hover:bg-white hover:text-text', slim && 'lg:justify-center')}>
              <Icon className="size-[18px] shrink-0" /><span className={cx(slim && 'lg:hidden')}>{label}</span>
            </Link>
          ))}
        </div>
      </aside>
      {open && <div className="fixed inset-0 z-30 bg-black/60 lg:hidden" onClick={() => setOpen(false)} />}

      <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-line bg-canvas/90 px-4 backdrop-blur lg:px-8">
        <button className="rounded-md border border-line p-1.5 lg:hidden" onClick={() => setOpen(true)} aria-label="Open menu"><Menu className="size-5" /></button>
        <ol className="hidden items-center gap-2 text-sm sm:flex">
          {crumbs.map(([l, to], i) => (
            <li key={i} className="flex items-center gap-2">
              {i > 0 && <ChevronRight className="size-3.5 text-muted" />}
              {to && i < crumbs.length - 1 ? <Link to={to} className="text-muted hover:text-text">{l}</Link> : <span className="font-medium text-text">{l}</span>}
            </li>
          ))}
        </ol>
        <div className="ml-auto flex items-center gap-2">
          <button onClick={() => setFinder(true)} className="flex w-56 items-center gap-2 rounded-lg border border-line bg-white px-3 py-1.5 text-sm text-muted hover:border-muted max-md:w-auto">
            <Search className="size-4" /><span className="flex-1 text-left max-md:hidden">Search</span>
            <kbd className="rounded border border-line px-1.5 font-mono text-[10px] max-md:hidden">Ctrl K</kbd>
          </button>
          <button onClick={toggleTheme} className="rounded-lg border border-line bg-white p-2 text-muted hover:border-muted hover:text-text"
            aria-label={light ? 'Switch to dark mode' : 'Switch to light mode'} title={light ? 'Dark mode' : 'Light mode'}>
            {light ? <Moon className="size-4" /> : <Sun className="size-4" />}
          </button>
          {topRight}
          <UserMenu onPassword={() => setPw(true)} />
        </div>
      </header>

      <AnimatePresence mode="wait">
        {/* a file page fills the whole area under the header, like the browser's own PDF tab */}
        <motion.main key={loc.pathname.split('/').slice(0, 3).join('/')} className={/^\/admin\/files\/\d+/.test(loc.pathname) ? 'h-[calc(100dvh-4rem)]' : 'mx-auto max-w-7xl p-4 sm:p-6 lg:p-8'}
          initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
          {children}
        </motion.main>
      </AnimatePresence>
      <Finder open={finder} onClose={() => setFinder(false)} nav={nav} />
      <PasswordModal open={pw} onClose={() => setPw(false)} />
    </div>
  )
}

const initials = (s) => s.split(/\s+/).filter((w) => /^[A-Za-z]/.test(w)).slice(0, 2).map((w) => w[0]).join('').toUpperCase()

function UserMenu({ onPassword }) {
  const { user, refresh } = useAuth()
  const go = useNavigate()
  const [open, setOpen] = useState(false)
  const box = useRef()
  useEffect(() => {
    const away = (e) => open && !box.current?.contains(e.target) && setOpen(false)
    addEventListener('mousedown', away)
    return () => removeEventListener('mousedown', away)
  }, [open])
  const signOut = async () => { if (!(await confirmLeave())) return; await api('/logout', { method: 'POST' }); await refresh(); go('/') }
  const item = 'flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-sm text-text hover:bg-surface-2'
  return (
    <div ref={box} className="relative">
      <button onClick={() => setOpen(!open)} className="flex items-center gap-2.5 rounded-lg py-1 pl-1 pr-2 hover:bg-white" aria-expanded={open} aria-label="Account menu">
        <Avatar name={user.name} />
        <span className="hidden text-left leading-tight md:block">
          <span className="block text-sm font-semibold text-text">{user.name}</span>
          <span className="block max-w-40 truncate text-[11px] text-muted">{user.role}</span>
        </span>
        <ChevronDown className="size-4 text-muted" />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.15 }}
            className="absolute right-0 z-30 mt-2 w-56 rounded-xl border border-line bg-white p-1.5 shadow-2xl shadow-black/40">
            <div className="border-b border-line px-3 pb-2.5 pt-1.5 text-xs text-muted">Signed in as<div className="truncate text-sm font-semibold text-text">{user.username}</div></div>
            <div className="pt-1.5">
              <button onClick={() => { setOpen(false); onPassword() }} className={item}><KeyRound className="size-4 text-muted" />Change password</button>
              <button onClick={signOut} className={item}><LogOut className="size-4 text-muted" />Sign out</button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

// Content Ctrl K also searches: organizations, events and help articles (loaded on first open)
let content
const loadContent = () => content ??= Promise.all([api('/public'), api('/help')]).then(([p, help]) => [
  ...p.orgs.map((o) => ({ to: `/orgs/${o.id}`, label: o.name, group: 'Organization', icon: Building2, words: `${o.acronym} ${o.org_type} ${o.description || ''}` })),
  ...p.events.map((e) => ({ to: `/events/${e.id}`, label: e.title, group: 'Event', icon: CalendarDays, words: `${e.org_name} ${e.acronym} ${e.venue_name || ''}` })),
  ...help.map((h) => ({ to: `/help/${h.section}/${h.slug}`, label: h.title, group: 'Help', icon: BookOpen, words: h.section })),
]).catch(() => { content = null; return [] })

// Ctrl K: jump to any page the account can open, or to matching content (every word typed must match)
function Finder({ open, onClose, nav }) {
  const go = useNavigate()
  const [q, setQ] = useState('')
  const [i, setI] = useState(0)
  const [items, setItems] = useState([])
  useEffect(() => { if (open) { setQ(''); setI(0); loadContent().then(setItems) } }, [open])
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  const match = (n) => words.every((w) => `${n.label} ${n.group || ''} ${n.words || ''}`.toLowerCase().includes(w))
  const hits = [...nav.filter(match), ...(q.trim().length > 1 ? items.filter(match).slice(0, 8) : [])]
  const pick = async (n) => { if (n && await confirmLeave()) { go(n.to); onClose() } }
  const key = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setI(Math.min(i + 1, hits.length - 1)) }
    if (e.key === 'ArrowUp') { e.preventDefault(); setI(Math.max(i - 1, 0)) }
    if (e.key === 'Enter') pick(hits[i])
  }
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 p-4 pt-[12vh]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          onMouseDown={(e) => e.target === e.currentTarget && onClose()} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
          <motion.div role="dialog" aria-label="Search" className="w-full max-w-lg overflow-hidden rounded-2xl border border-line bg-white shadow-2xl shadow-black/50"
            initial={{ y: 12, scale: 0.98 }} animate={{ y: 0, scale: 1 }} exit={{ y: 8, opacity: 0 }} transition={{ type: 'spring', duration: 0.3, bounce: 0.1 }}>
            <div className="flex items-center gap-3 border-b border-line px-4">
              <Search className="size-4 text-muted" />
              <input autoFocus value={q} onChange={(e) => { setQ(e.target.value); setI(0) }} onKeyDown={key} placeholder="Search pages, organizations, events, help…"
                className="w-full bg-transparent py-3.5 text-sm text-text outline-none placeholder:text-muted focus-visible:outline-none" />
              <kbd className="rounded border border-line px-1.5 font-mono text-[10px] text-muted">Esc</kbd>
            </div>
            <ul className="max-h-80 overflow-y-auto p-1.5">
              {hits.map((n, k) => (
                <li key={n.group + n.to + n.label}>
                  <button onMouseEnter={() => setI(k)} onClick={() => pick(n)} className={cx('flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm', k === i ? 'bg-surface-2 text-text' : 'text-muted')}>
                    <n.icon className="size-4 shrink-0" /><span className="flex-1 truncate">{n.label}</span>
                    {n.group && <span className="text-xs text-muted">{n.group}</span>}
                    {k === i && <CornerDownLeft className="size-3.5" />}
                  </button>
                </li>
              ))}
              {!hits.length && <li className="px-3 py-6 text-center text-sm text-muted">Nothing matches “{q}”.</li>}
            </ul>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

// Self-service: current password, new password, confirm. The server signs out the user's other sessions.
function PasswordModal({ open, onClose }) {
  const { user } = useAuth()
  const blank = { current: '', password: '', confirm: '' }
  const [f, setF] = useState(blank), [done, setDone] = useState(false)
  const { busy, error, setError, run } = useAction()
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const close = () => { setF(blank); setDone(false); setError(''); onClose() }
  const save = (e) => {
    e.preventDefault()
    const problem = passwordProblem(f.password, user?.username)
    if (problem) return setError(problem)
    if (f.password !== f.confirm) return setError('The new passwords do not match')
    run(async () => { await api('/me/password', { method: 'PUT', body: { current: f.current, password: f.password } }); setF(blank); setDone(true) })
  }
  return (
    <Modal open={open} onClose={close} title="Change password">
      {done ? (
        <div className="space-y-4">
          <p className="text-sm text-text">Password changed. Any other device signed in to your account was signed out.</p>
          <Button onClick={close}>Done</Button>
        </div>
      ) : (
        <form onSubmit={save} className="space-y-3">
          <Field label="Current password"><PasswordInput value={f.current} onChange={set('current')} autoComplete="current-password" required /></Field>
          <Field label="New password" hint={PASSWORD_RULE}><PasswordInput value={f.password} onChange={set('password')} autoComplete="new-password" required /></Field>
          <Field label="Confirm new password"><PasswordInput value={f.confirm} onChange={set('confirm')} autoComplete="new-password" required /></Field>
          <ErrorText>{error}</ErrorText>
          <Button busy={busy}>Save password</Button>
        </form>
      )}
    </Modal>
  )
}
