import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'

export const Auth = createContext(null)
export const useAuth = () => useContext(Auth)

// fetch wrapper: JSON in, JSON out, throws the server's error message.
export async function api(path, { method = 'GET', body, form } = {}) {
  const res = await fetch(`/api${path}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: form || (body ? JSON.stringify(body) : undefined),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw Object.assign(new Error(data.error || `Request failed (${res.status})`), { status: res.status, down: !!data.down })
  return data
}

// Load data once and give back a reload function.
export function useApi(path) {
  const [state, setState] = useState({ data: null, error: null, loading: true })
  const reload = useCallback(() => {
    if (!path) return
    return api(path).then((data) => setState({ data, error: null, loading: false }), (e) => setState({ data: null, error: e.message, loading: false }))
  }, [path])
  useEffect(() => { reload() }, [reload])
  return { ...state, reload }
}

// Infinite scroll for page-numbered list endpoints that answer { items, more }: the next page is
// appended when the `end` element comes within 400px of the screen. `data` is the first page's full reply.
export function usePaged(path) {
  const [s, setS] = useState({ items: null, more: false, page: 1, data: null, error: null })
  const [busy, setBusy] = useState(false)
  const end = useRef(null)
  const url = (n) => `${path}${path.includes('?') ? '&' : '?'}page=${n}`
  const reload = useCallback(() => api(url(1)).then((d) => setS({ items: d.items, more: d.more, page: 1, data: d, error: null }), (e) => setS((c) => ({ ...c, error: e.message }))), [path]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setS((c) => ({ ...c, items: null })); reload() }, [reload])
  const next = async () => {
    if (busy || !s.more) return
    setBusy(true)
    try { const d = await api(url(s.page + 1)); setS((c) => ({ ...c, items: [...c.items, ...d.items], more: d.more, page: c.page + 1 })) }
    catch (e) { setS((c) => ({ ...c, error: e.message })) } finally { setBusy(false) }
  }
  useEffect(() => {
    const io = new IntersectionObserver(([e]) => e.isIntersecting && next(), { rootMargin: '400px' })
    if (end.current) io.observe(end.current)
    return () => io.disconnect()
  })
  return { ...s, busy, reload, end }
}

// MM/DD/YYYY everywhere (spec 3). Accepts 'YYYY-MM-DD' or 'YYYY-MM-DD HH:MM:SS'.
export function fmtDate(v, withTime = false) {
  if (!v) return '—'
  const [d, t] = String(v).replace('T', ' ').split(' ')
  const [y, m, day] = d.split('-')
  if (!withTime || !t) return `${m}/${day}/${y}`
  const [hh, mm] = t.split(':')
  const h = +hh % 12 || 12
  return `${m}/${day}/${y} ${h}:${mm} ${+hh < 12 ? 'AM' : 'PM'}`
}

// URL of an org's uploaded logo or header image (null when none)
export const media = (name) => (name ? `/api/public/media/${name}` : null)

// organization.socials is stored as JSON text
export const socialsOf = (s) => { try { return JSON.parse(s) || {} } catch { return {} } }

export const today = () => new Date().toLocaleDateString('en-CA')

// Loose fuzzy match: query letters must appear in order. Lower score = better.
export function fuzzy(query, items, key = (x) => x) {
  const qy = query.toLowerCase().replace(/\s+/g, '')
  if (!qy) return items
  return items
    .map((it) => {
      const s = key(it).toLowerCase()
      let i = 0, gaps = 0, last = -1
      for (let j = 0; j < s.length && i < qy.length; j++) if (s[j] === qy[i]) { if (last >= 0) gaps += j - last - 1; last = j; i++ }
      return i === qy.length ? { it, score: gaps + (s.includes(query.toLowerCase()) ? -100 : 0) } : null
    })
    .filter(Boolean)
    .sort((a, b) => a.score - b.score)
    .map((x) => x.it)
}

export const ref = (prefix, id, date) => `${prefix}-${String(date || '').slice(0, 4) || new Date().getFullYear()}-${String(id).padStart(3, '0')}`

// ---- In-app confirm ----
// ask({ title, body, ok, cancel, danger }) shows the styled confirm window (AskHost in ui.jsx) and resolves to true or false.
// Replaces the browser's plain confirm() everywhere. Only "reload / close tab" still uses the browser's own box:
// browsers do not let a page draw its own window there.
export const askStore = { show: null }
// 'Delete "X"? This is logged.' -> title 'Delete "X"?', body 'This is logged.', button 'Delete' (red)
const fromText = (t) => {
  const i = t.indexOf('? '), verb = t.match(/^\w+/)?.[0] || 'OK'
  return { title: i < 0 ? t : t.slice(0, i + 1), body: i < 0 ? '' : t.slice(i + 2), ok: verb, danger: /^(Delete|Remove|Disable|Discard)$/.test(verb) }
}
export const ask = (opts) => new Promise((resolve) => {
  if (!askStore.show) return resolve(window.confirm(opts.body || opts.title)) // host not mounted yet
  askStore.show({ ...(typeof opts === 'string' ? fromText(opts) : opts), resolve })
})
const DISCARD = { title: 'Discard changes?', body: "You'll lose what you've written here.", ok: 'Discard', cancel: 'Keep editing', danger: true }
const LEAVE = { title: 'Leave this page?', body: "You have unsaved changes. You'll lose them if you leave.", ok: 'Leave', cancel: 'Stay', danger: true }

// ---- Unsaved changes ----
// Like Gmail or GitHub: a form that was edited asks before its work is thrown away
// (closing it, following a link, Back, reload, closing the tab, signing out).
// A field's starting value is noted the first time the person touches the form, so forms that load data first work too.
const guards = new Set()
export const hasUnsaved = () => [...guards].some((g) => g())
export const confirmLeave = async () => !hasUnsaved() || ask(LEAVE)
const FIELDS = 'input:not([type=search]):not([type=hidden]):not([data-noguard]):not([data-noguard] *), textarea:not([data-noguard]), select:not([data-noguard]), [contenteditable=true]' // [data-noguard] on a wrapper: view controls (sorts), not data
const valueOf = (el) => (el.isContentEditable ? el.innerHTML : el.type === 'checkbox' || el.type === 'radio' ? el.checked : el.value)

// Returns { dirty(), confirmDiscard(), saved() }. Put ref on the form's outer element. discard: the window's wording.
export function useFormGuard(ref, active = true, discard) {
  const words = useRef(discard)
  words.current = discard
  const start = useRef(new WeakMap()), live = useRef(active)
  live.current = active
  const api = useRef(null)
  if (!api.current) {
    const note = () => ref.current?.querySelectorAll(FIELDS).forEach((el) => start.current.has(el) || start.current.set(el, valueOf(el)))
    // data-initial on a field gives its clean value up front (for fields that change without being touched)
    const dirty = () => live.current && !!ref.current && [...ref.current.querySelectorAll(FIELDS)].some((el) => el.dataset.initial != null ? el.dataset.initial !== valueOf(el) : start.current.has(el) && start.current.get(el) !== valueOf(el))
    api.current = { note, dirty, confirmDiscard: async () => !dirty() || ask({ ...DISCARD, ...words.current }), saved: () => { start.current = new WeakMap() } } // values are noted again at the next touch
  }
  useEffect(() => {
    const el = ref.current, { note, dirty } = api.current
    if (!el) return
    el.addEventListener('pointerdown', note, true); el.addEventListener('keydown', note, true); el.addEventListener('focusin', note, true)
    // Cancel / Discard buttons marked data-dismiss ask first too
    // an approved click is replayed with passing set, so it goes through
    let passing = false
    const dismiss = (e) => {
      note()
      const btn = e.target.closest?.('[data-dismiss]')
      if (!btn || passing || !dirty()) return
      e.preventDefault(); e.stopPropagation()
      api.current.confirmDiscard().then((ok) => { if (ok) { passing = true; btn.click(); passing = false } })
    }
    el.addEventListener('click', dismiss, true)
    guards.add(dirty)
    return () => {
      guards.delete(dirty)
      el.removeEventListener('pointerdown', note, true); el.removeEventListener('keydown', note, true); el.removeEventListener('focusin', note, true)
      el.removeEventListener('click', dismiss, true)
    }
  }) // every render: the element can appear later (a modal opening, a form after loading)
  return api.current
}

if (typeof window !== 'undefined') {
  addEventListener('beforeunload', (e) => { if (hasUnsaved()) e.preventDefault() })
  // In-app links. Runs before React Router's own handler, which never sees a cancelled click.
  let leaving = false
  document.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[href]')
    if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || a.target === '_blank' || a.origin !== location.origin) return
    if (a.pathname === location.pathname && a.hash) return
    if (leaving || !hasUnsaved()) return
    e.preventDefault(); e.stopPropagation()
    ask(LEAVE).then((ok) => { if (ok) { leaving = true; a.click(); leaving = false } })
  }, true)
  // Back. Registered before the router's listener: the move is undone with go(1) while the window asks, then redone if approved.
  // shortcut: treats every history move as Back; a guarded Forward would go back instead. Forward from a half-written form is rare.
  let undoing = false, passing = false
  addEventListener('popstate', (e) => {
    if (undoing) { undoing = false; e.stopImmediatePropagation(); return }
    if (passing) { passing = false; return }
    if (!hasUnsaved()) return
    e.stopImmediatePropagation(); undoing = true; history.go(1)
    ask(LEAVE).then((ok) => { if (ok) { passing = true; history.go(-1) } })
  })
}
// Same guard for forms that already know whether they changed (their own dirty flag)
export function useUnsaved(dirty) {
  const now = useRef(dirty)
  now.current = dirty
  useEffect(() => { const g = () => now.current; guards.add(g); return () => guards.delete(g) }, [])
}
