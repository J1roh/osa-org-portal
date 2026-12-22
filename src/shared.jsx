import { useState } from 'react'
import { Link } from 'react-router-dom'
import { motion, AnimatePresence } from 'motion/react'
import { Plus, Trash2, Lock, ArrowUpRight, Search, Check, X, Users } from 'lucide-react'
import { api, fmtDate, useApi, useAuth, usePaged, useUnsaved, confirmLeave, ask } from './lib.js'
import { Button, Card, Field, Input, Select, ErrorText, Table, Td, Empty, Loading, useAction, cx, Tabs, inputCls } from './ui.jsx'

// ---------- Change logs ----------
// Append-only log. Filters (who, action type, dates) run on the server; 50 entries load at a time as you scroll.
// showOrg: admin log (adds the organization, role and IP columns).
export function ChangeLog({ path, showOrg }) {
  const [f, setF] = useState({ actor: '', action: '', from: '', to: '' })
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString()
  const { items, more, data, end } = usePaged(`${path}?${qs}`)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Person" className="w-48"><Input placeholder="Name contains" value={f.actor} onChange={set('actor')} /></Field>
        <Field label="Action" className="w-44">
          <Select value={f.action} onChange={set('action')}><option value="">All actions</option>{(data?.types || []).map((t) => <option key={t}>{t}</option>)}</Select>
        </Field>
        <Field label="From" className="w-40"><Input type="date" value={f.from} onChange={set('from')} /></Field>
        <Field label="To" className="w-40"><Input type="date" min={f.from} value={f.to} onChange={set('to')} /></Field>
      </div>
      {!items ? <Loading /> : (
        <Table head={['When', 'Who', ...(showOrg ? ['Organization'] : []), 'What', ...(showOrg ? ['IP'] : [])]}>
          {items.map((r) => (
            <tr key={r.id}>
              <Td className="whitespace-nowrap font-mono text-xs text-muted">{fmtDate(r.created_at, true)}</Td>
              <Td className="whitespace-nowrap">{r.actor}{r.actor_role && <div className="text-xs text-muted">{r.actor_role}</div>}</Td>
              {showOrg && <Td className="text-muted">{r.org_name || 'OSA'}</Td>}
              <Td><span className="mr-2 rounded bg-canvas px-1.5 py-0.5 font-mono text-[11px]">{r.action}</span>{r.details}</Td>
              {showOrg && <Td className="font-mono text-xs text-muted">{r.ip}</Td>}
            </tr>
          ))}
        </Table>
      )}
      {items && !items.length && <Empty>No changes match.</Empty>}
      {more && <div ref={end}><Loading rows={1} /></div>}
    </div>
  )
}

// ---------- Discord-style roles (org and admin) ----------
// Left: role list (highest first). Right: the selected role's settings and permission switches.
export function RolesPanel({ base, cat }) {
  const { can, user } = useAuth()
  const { data, reload } = useApi(`${base}/roles`)
  const [sel, setSel] = useState(null) // role id, or 'new'
  const { error, run } = useAction()
  if (!data) return <Loading />
  const manage = can('act.roles_assign')
  const draft = { name: '', rank_no: user.rank_no + 1, perms: [], manageable: true }
  const role = sel === 'new' ? draft : data.find((r) => r.id === sel) || data.find((r) => r.manageable && !r.is_system) || data[0]
  const remove = (r) => ask(`Delete the role "${r.name}"?`).then((ok) => ok && run(async () => { await api(`${base}/roles/${r.id}`, { method: 'DELETE' }); setSel(null); reload() }))
  return (
    <Card className="grid overflow-hidden md:grid-cols-[250px_1fr]">
      <aside className="border-b border-line bg-canvas/40 p-3 md:border-b-0 md:border-r">
        <div className="mb-2 flex items-center justify-between px-2 pt-1">
          <span className="text-xs font-semibold uppercase tracking-wide text-muted">Roles · {data.length}</span>
          {manage && <button onClick={() => confirmLeave().then((ok) => ok && setSel('new'))} className="rounded-md p-1 text-muted hover:bg-surface-2 hover:text-text" aria-label="New role"><Plus className="size-4" /></button>}
        </div>
        <ul className="space-y-0.5">
          {sel === 'new' && <li className="flex items-center gap-2.5 rounded-lg bg-surface-2 px-3 py-2 text-sm font-medium"><span className="size-2.5 rounded-full bg-muted" />New role</li>}
          {data.map((r) => (
            <li key={r.id}>
              <button onClick={() => confirmLeave().then((ok) => ok && setSel(r.id))} className={cx('flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm transition-colors', role.id === r.id ? 'bg-surface-2 font-medium text-text' : 'text-muted hover:bg-surface-2/60 hover:text-text')}>
                <span className={cx('size-2.5 shrink-0 rounded-full', r.is_system ? 'bg-gold' : 'bg-muted/60')} style={r.color && !r.is_system ? { background: r.color } : undefined} />
                <span className="flex-1 truncate">{r.name}</span>
                {!!r.is_system && <Lock className="size-3.5 text-gold" aria-label="Top role" />}
                <span className="flex items-center gap-1 text-xs text-muted"><Users className="size-3" />{r.people}</span>
              </button>
            </li>
          ))}
        </ul>
        <p className="mt-3 px-2 text-xs leading-relaxed text-muted">Higher roles are listed first. You can manage roles ranked below yours (rank {user.rank_no}).</p>
      </aside>
      <RoleEditor key={sel === 'new' ? 'new' : role.id} base={base} cat={cat} role={role} editable={manage && role.manageable}
        onRemove={manage && role.manageable && role.id && !role.is_default ? () => remove(role) : null}
        onSaved={(id) => { reload(); if (id) setSel(id) }} onCancel={() => confirmLeave().then((ok) => ok && setSel(null))} error={error} />
    </Card>
  )
}

function RoleEditor({ base, cat, role, editable, onRemove, onSaved, onCancel, error: outer }) {
  const { user } = useAuth()
  const staff = base === '/admin' // staff roles also carry the badge shown on their comments
  const start = { name: role.name, rank_no: role.rank_no, color: role.color || '', perms: [...role.perms], ...(staff ? { badge: role.badge || '' } : {}) }
  const [r, setR] = useState(start)
  const [tab, setTab] = useState('perms')
  const [q, setQ] = useState('')
  const { busy, error, run } = useAction()
  const has = (p) => r.perms.includes(p)
  const mine = (p) => user.is_system || user.perms.includes(p)
  const dirty = JSON.stringify(r) !== JSON.stringify(start)
  useUnsaved(dirty && !role.is_system)
  const toggle = (p) => {
    let perms = has(p) ? r.perms.filter((x) => x !== p) : [...r.perms, p]
    // Turning a view off also turns off actions that need it.
    if (p.startsWith('view.') && has(p)) perms = perms.filter((x) => !(x.startsWith('act.') && cat.actions[x.slice(4)].view === p.slice(5)))
    setR({ ...r, perms })
  }
  const save = () => run(async () => {
    const res = await api(role.id ? `${base}/roles/${role.id}` : `${base}/roles`, { method: role.id ? 'PUT' : 'POST', body: { name: r.name, rank_no: r.rank_no, color: r.color, perms: r.perms, ...(staff ? { badge: r.badge } : {}) } })
    onSaved(role.id ? null : res?.id)
  })
  const match = (l) => l.toLowerCase().includes(q.toLowerCase())
  const views = Object.entries(cat.views).filter(([, l]) => match(l))
  const actions = Object.entries(cat.actions).filter(([, a]) => match(a.label))
  const locked = !editable || role.is_system
  return (
    <section className="relative min-w-0 p-6 pb-24">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-bold uppercase tracking-wide text-navy">{role.id ? `Edit role — ${role.name}` : 'New role'}</h2>
        {onRemove && <Button kind="danger" className="py-1.5" onClick={onRemove}><Trash2 className="size-4" />Delete role</Button>}
      </div>
      <Tabs className="mt-4" value={tab} onChange={setTab} tabs={[['display', 'Display'], ['perms', 'Permissions'], ...(role.id ? [['people', `${base === '/admin' ? 'Members' : 'Organization members'} (${role.people})`]] : [])]} />
      {role.is_system ? <p className="mt-5 rounded-xl border border-line bg-canvas/50 p-4 text-sm text-muted"><Lock className="mr-1.5 inline size-4 text-gold" />This is the top role. It always has every permission and cannot be changed.</p>
        : !editable && <p className="mt-5 text-sm text-muted">View only. This role is ranked at or above yours.</p>}

      {tab === 'display' && (
        <div className="mt-5 grid max-w-xl gap-4 sm:grid-cols-[1fr_140px]">
          <Field label="Role name" hint="e.g. Vice President, Secretary, Treasurer"><Input value={r.name} disabled={locked} onChange={(e) => setR({ ...r, name: e.target.value })} autoFocus={!role.id} /></Field>
          <Field label="Rank" hint={`Lower = higher. Must be above ${user.rank_no}.`}><Input type="number" min={user.rank_no + 1} value={r.rank_no} disabled={locked} onChange={(e) => setR({ ...r, rank_no: e.target.value })} /></Field>
          <Field label="Role color" hint="Shown on the role list and next to names in member lists.">
            <div className="flex flex-wrap gap-2 pt-1">
              {ROLE_COLORS.map((c) => (
                <button key={c} type="button" disabled={locked} onClick={() => setR({ ...r, color: c })} aria-label={c || 'Default'} aria-pressed={r.color === c}
                  className={cx('flex size-8 items-center justify-center rounded-md border border-line disabled:cursor-not-allowed', !c && 'bg-muted/60', r.color === c && 'ring-2 ring-navy ring-offset-2')} style={c ? { background: c } : undefined}>
                  {r.color === c && <Check className="size-4 text-white" strokeWidth={3} />}
                </button>
              ))}
            </div>
          </Field>
          <div />
          {staff && <Field label="Comment badge" hint="The office shown next to their name on comments, like VCSAS or SWDU. Empty shows OSA."><Input value={r.badge} maxLength={12} disabled={locked} placeholder="OSA" onChange={(e) => setR({ ...r, badge: e.target.value.toUpperCase() })} /></Field>}
        </div>
      )}
      {tab === 'people' && <RoleMembers base={base} role={role} editable={editable && !role.is_system} />}
      {tab === 'perms' && !role.is_system && (
        <div className="mt-5">
          <div className="relative">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search permissions" className={cx(inputCls, 'py-2.5 pr-10')} />
            <Search className="absolute right-3 top-3 size-4 text-muted" />
          </div>
          <PermGroup title="What this role can see" onClear={!locked && (() => setR({ ...r, perms: [] }))}>
            {views.map(([k, l]) => <Toggle key={k} on={has(`view.${k}`)} disabled={locked || !mine(`view.${k}`)} onClick={() => toggle(`view.${k}`)} hint={`Opens the ${l.toLowerCase()} pages.`}>{l}</Toggle>)}
          </PermGroup>
          <PermGroup title="What this role can do">
            {actions.map(([k, a]) => {
              const viewOn = has(`view.${a.view}`)
              return <Toggle key={k} on={has(`act.${k}`)} disabled={locked || !viewOn || !mine(`act.${k}`)} onClick={() => toggle(`act.${k}`)}
                hint={!viewOn ? `Needs the “${cat.views[a.view]}” view first.` : `Part of ${cat.views[a.view]?.toLowerCase()}.`}>{a.label}</Toggle>
            })}
          </PermGroup>
          {!views.length && !actions.length && <p className="py-8 text-center text-sm text-muted">No permission matches “{q}”.</p>}
        </div>
      )}
      <div className="mt-4"><ErrorText>{error || outer}</ErrorText></div>

      {/* Discord-style unsaved changes bar */}
      <AnimatePresence>
        {!locked && (dirty || !role.id) && (
          <motion.div initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 20, opacity: 0 }}
            className="absolute inset-x-6 bottom-5 flex flex-wrap items-center gap-3 rounded-xl border border-line bg-canvas px-4 py-3 shadow-2xl shadow-black/40">
            <span className="flex-1 text-sm text-text">{role.id ? 'Careful — you have unsaved changes!' : 'Name the role, pick its permissions, then create it.'}</span>
            <button onClick={() => (role.id ? setR(start) : onCancel())} className="text-sm text-muted hover:text-text hover:underline">{role.id ? 'Reset' : 'Cancel'}</button>
            <Button kind="gold" busy={busy} onClick={save} className="py-1.5">{role.id ? 'Save changes' : 'Create role'}</Button>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  )
}

// Flat swatches ('' = default gray)
const ROLE_COLORS = ['', '#1A1851', '#2563EB', '#0891B2', '#059669', '#CA8A04', '#EA580C', '#DC2626', '#DB2777', '#7C3AED']

// Discord's "Manage members": who has this role, and add someone to it (it moves them from their current role)
function RoleMembers({ base, role, editable }) {
  const { data, reload } = useApi(`${base}/roles/people`)
  const [q, setQ] = useState('')
  const { busy, error, run } = useAction()
  if (!data) return <Loading />
  const inRole = data.filter((p) => p.role_id === role.id && `${p.name} ${p.username}`.toLowerCase().includes(q.toLowerCase()))
  const others = data.filter((p) => p.role_id !== role.id)
  const add = (id) => id && run(async () => { await api(`${base}/${base === '/admin' ? 'staff' : 'members'}/${id}/role`, { method: 'PUT', body: { role_id: role.id } }); reload() })
  return (
    <div className="mt-5 space-y-4">
      <div className="flex flex-wrap gap-3">
        <div className="relative min-w-48 flex-1">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={base === '/admin' ? 'Search members' : 'Search organization members'} className={cx(inputCls, 'py-2.5 pr-10')} />
          <Search className="absolute right-3 top-3 size-4 text-muted" />
        </div>
        {editable && !!others.length && (
          <Select disabled={busy} value="" onChange={(e) => add(+e.target.value)} className="w-auto min-w-44 py-2.5" aria-label="Add members">
            <option value="">Add members…</option>
            {others.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        )}
      </div>
      <ErrorText>{error}</ErrorText>
      <ul className="divide-y divide-line rounded-xl border border-line">
        {inRole.map((p) => (
          <li key={p.id} className="flex items-center gap-3 px-4 py-3 text-sm">
            <span className="size-2.5 shrink-0 rounded-full bg-muted/60" style={role.color ? { background: role.color } : undefined} />
            <span className="flex-1 font-medium text-text">{p.name}</span><span className="text-xs text-muted">{p.username}</span>
          </li>
        ))}
        {!inRole.length && <li className="px-4 py-8 text-center text-sm text-muted">{q ? `No member matches “${q}”.` : 'Nobody has this role yet.'}</li>}
      </ul>
    </div>
  )
}

const PermGroup = ({ title, onClear, children }) => (
  <div className="mt-6">
    <div className="flex items-center justify-between border-b border-line pb-2">
      <h3 className="text-xs font-bold uppercase tracking-wide text-muted">{title}</h3>
      {onClear && <button onClick={onClear} className="text-xs font-medium text-gold hover:underline">Clear permissions</button>}
    </div>
    <div className="divide-y divide-line">{children}</div>
  </div>
)

// Discord-style permission row: label and help text on the left, switch with check / cross on the right
function Toggle({ on, disabled, onClick, children, hint }) {
  return (
    <button type="button" role="switch" aria-checked={on} disabled={disabled} onClick={onClick}
      className="flex w-full items-center gap-4 py-4 text-left disabled:cursor-not-allowed disabled:opacity-50">
      <span className="flex-1"><span className="block text-[15px] font-semibold text-text">{children}</span>{hint && <span className="mt-1 block text-sm text-muted">{hint}</span>}</span>
      <span className={cx('flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors', on ? 'bg-emerald-600' : 'bg-line')}>
        <motion.span layout transition={{ type: 'spring', stiffness: 600, damping: 35 }} className={cx('flex size-5 items-center justify-center rounded-full bg-[#fff]', on && 'ml-auto')}>
          {on ? <Check className="size-3 text-emerald-700" strokeWidth={3} style={{ color: '#059669' }} /> : <X className="size-3" strokeWidth={3} style={{ color: '#64748b' }} />}
        </motion.span>
      </span>
    </button>
  )
}

// Assign-role dropdown shown next to a person
export function RolePicker({ base, person, path, onDone }) {
  const { user } = useAuth()
  const { data } = useApi(`${base}/roles`)
  const { busy, error, run } = useAction()
  if (!data) return null
  const options = data.filter((r) => !r.is_system && (user.is_system || r.rank_no > user.rank_no))
  const locked = person.is_system || !(user.is_system || person.rank_no > user.rank_no)
  if (locked) return <span className="text-sm">{person.role_name}</span>
  return (
    <span>
      <Select disabled={busy} value={person.role_id} className="w-auto min-w-36 py-1"
        onChange={(e) => run(async () => { await api(path, { method: 'PUT', body: { role_id: +e.target.value } }); onDone() })}>
        {!options.some((r) => r.id === person.role_id) && <option value={person.role_id}>{person.role_name}</option>}
        {options.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
      </Select>
      {error && <span className="block text-xs text-rose-600">{error}</span>}
    </span>
  )
}

// ---------- Overview pieces (SaaSable reference) ----------
export function Gauge({ value, total, label, sub }) {
  const pct = total ? value / total : 0
  const len = Math.PI * 80 // half circle, r = 80
  return (
    <div className="text-center">
      <svg viewBox="0 0 200 110" className="mx-auto w-48" aria-hidden>
        <path d="M20 100 A80 80 0 0 1 180 100" fill="none" stroke="var(--color-line)" strokeWidth="12" strokeLinecap="round" />
        <motion.path d="M20 100 A80 80 0 0 1 180 100" fill="none" stroke="var(--color-gold)" strokeWidth="12" strokeLinecap="round"
          strokeDasharray={len} initial={{ strokeDashoffset: len }} animate={{ strokeDashoffset: len * (1 - pct) }} transition={{ duration: 1, ease: 'easeOut' }} />
      </svg>
      <div className="-mt-10 font-display text-3xl font-semibold text-navy">{Math.round(pct * 100)}%</div>
      <div className="mt-1 text-xs text-muted">{label}</div>
      {sub && <div className="mt-0.5 text-xs text-muted">{sub}</div>}
    </div>
  )
}

const BAR = { approved: ['bg-emerald-600', 'Approved'], to_revise: ['bg-rose-600', 'To Revise'], to_review: ['bg-amber-500', 'To Review'] }
export function StatusBreakdown({ rows }) {
  const total = Object.keys(BAR).reduce((s, k) => s + (rows.find((r) => r.status === k)?.n || 0), 0)
  return (
    <div>
      <div className="flex h-2 gap-0.5 overflow-hidden rounded-full bg-line">
        {Object.entries(BAR).map(([k, [c]]) => { const n = rows.find((r) => r.status === k)?.n || 0; return n ? <motion.div key={k} className={c} initial={{ width: 0 }} animate={{ width: `${(n / total) * 100}%` }} /> : null })}
      </div>
      <ul className="mt-4 space-y-2 text-sm">
        {Object.entries(BAR).map(([k, [c, l]]) => {
          const n = rows.find((r) => r.status === k)?.n || 0
          return <li key={k} className="flex items-center gap-2"><span className={cx('size-2 rounded-full', c)} /><span className="flex-1 text-muted">{l}</span><b className="font-semibold">{n}</b><span className="w-10 text-right text-xs text-muted">{total ? Math.round((n / total) * 100) : 0}%</span></li>
        })}
      </ul>
    </div>
  )
}

// Titled card used on the overview pages
export const Panel = ({ title, sub, action, children, className }) => (
  <Card className={cx('p-6', className)}>
    {(title || action) && (
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div><h2 className="text-base font-semibold text-navy">{title}</h2>{sub && <p className="mt-0.5 text-xs text-muted">{sub}</p>}</div>
        {action}
      </div>
    )}
    {children}
  </Card>
)
// KPI strip: one bordered card split into columns (SaaSable "Unique Visitors | Page View | ...")
const COLS = { 2: 'sm:grid-cols-2', 3: 'sm:grid-cols-3', 4: 'sm:grid-cols-2 xl:grid-cols-4', 5: 'sm:grid-cols-3 xl:grid-cols-5' }
export const Stats = ({ children }) => {
  const kids = [children].flat(9).filter(Boolean)
  return <div className={cx('grid gap-px overflow-hidden rounded-2xl border border-line bg-line [&>*]:bg-white', COLS[kids.length])}>{kids}</div>
}
const TONE = { gold: 'bg-amber-50 text-amber-600', rose: 'bg-rose-50 text-rose-600', navy: 'bg-surface-2 text-muted', green: 'bg-emerald-50 text-emerald-600' }
export function Stat({ label, value, tone = 'navy', to, sub, icon: Icon }) {
  const T = to ? Link : 'div'
  return (
    <T to={to} className={cx('group block p-5 transition-colors', to && 'hover:!bg-surface-2')}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium text-text">{label}</span>
        {Icon && <span className={cx('rounded-lg p-1.5', TONE[tone])}><Icon className="size-4" /></span>}
      </div>
      <div className="mt-4 font-display text-[32px] font-semibold leading-none tracking-tight text-navy tabular-nums">{value}</div>
      <div className="mt-2 flex items-center gap-1 text-xs text-muted">{sub}{to && <ArrowUpRight className="ml-auto size-3.5 opacity-0 transition-opacity group-hover:opacity-100" />}</div>
    </T>
  )
}

// Ranked list with thin progress bars (SaaSable "Top Pages / Top Sources")
export function BarList({ rows, empty = 'Nothing yet.' }) {
  const max = Math.max(1, ...rows.map((r) => r.n))
  if (!rows.length) return <p className="py-6 text-center text-sm text-muted">{empty}</p>
  return (
    <ul className="space-y-3.5">
      {rows.map((r, i) => (
        <li key={r.label}>
          <div className="flex items-baseline justify-between gap-3 text-sm"><span className="truncate text-text">{r.label}</span><span className="font-semibold tabular-nums">{r.n}</span></div>
          <div className="mt-1.5 h-1 rounded-full bg-line"><motion.div className="h-1 rounded-full bg-navy/70" initial={{ width: 0 }} animate={{ width: `${(r.n / max) * 100}%` }} transition={{ delay: i * 0.05, duration: 0.6 }} /></div>
        </li>
      ))}
    </ul>
  )
}
// Count rows by a key, biggest first
export const rank = (list, key, top = 5) => Object.entries(list.reduce((m, x) => { const k = key(x); if (k) m[k] = (m[k] || 0) + 1; return m }, {}))
  .map(([label, n]) => ({ label, n })).sort((a, b) => b.n - a.n).slice(0, top)

// Line chart of activities per month (SaaSable "Analysis"). Flat translucent fill, no gradient.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
// Twelve months of a calendar year (2026) or a school year ('2026-2027', August to July)
const monthsOf = (year) => {
  const [a, b] = String(year).split('-')
  return MONTHS.map((_, i) => { const m = b ? (i + 7) % 12 : i, y = b && m < 7 ? b : a; return { label: MONTHS[m], year: y, key: `${y}-${String(m + 1).padStart(2, '0')}` } })
}
export function MonthChart({ series, year }) {
  const months = monthsOf(year)
  const W = 720, H = 220, L = 32, B = 24, T = 10
  const max = Math.max(4, ...series.flatMap((s) => s.values))
  const step = Math.ceil(max / 4)
  const top = step * 4
  const x = (i) => L + (i * (W - L - 8)) / 11
  const y = (v) => T + (H - T - B) * (1 - v / top)
  const [hover, setHover] = useState(null)
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-4 text-xs text-muted">
        {series.map((s) => <span key={s.name} className="flex items-center gap-1.5"><span className="size-2.5 rounded-full" style={{ background: s.color }} />{s.name}</span>)}
        <span className="ml-auto font-mono">{year}</span>
      </div>
      <div className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full" onMouseLeave={() => setHover(null)} role="img" aria-label={`Activities per month in ${year}`}>
          {[0, 1, 2, 3, 4].map((k) => (
            <g key={k}>
              <line x1={L} x2={W} y1={y(k * step)} y2={y(k * step)} stroke="var(--color-line)" strokeDasharray={k ? '3 4' : undefined} />
              <text x={L - 8} y={y(k * step) + 4} textAnchor="end" className="fill-muted text-[10px]">{k * step}</text>
            </g>
          ))}
          {months.map((m, i) => <text key={m.key} x={x(i)} y={H - 6} textAnchor="middle" className="fill-muted text-[10px]">{m.label}</text>)}
          {series.map((s, si) => {
            const pts = s.values.map((v, i) => `${x(i)},${y(v)}`).join(' ')
            return (
              <g key={s.name}>
                {si === 0 && <polygon points={`${x(0)},${y(0)} ${pts} ${x(11)},${y(0)}`} fill={s.color} opacity="0.08" />}
                <motion.polyline points={pts} fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round"
                  initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1.1, ease: 'easeOut', delay: si * 0.15 }} />
                {hover !== null && <circle cx={x(hover)} cy={y(s.values[hover])} r="4" fill="var(--color-white)" stroke={s.color} strokeWidth="2" />}
              </g>
            )
          })}
          {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={T} y2={H - B} stroke="var(--color-muted)" strokeOpacity=".4" />}
          {MONTHS.map((m, i) => <rect key={m} x={x(i) - (W - L) / 24} y={0} width={(W - L) / 12} height={H} fill="transparent" onMouseEnter={() => setHover(i)} />)}
        </svg>
        {hover !== null && (
          <div className="pointer-events-none absolute top-0 rounded-lg border border-line bg-canvas px-3 py-2 text-xs shadow-xl"
            style={{ left: `${(x(hover) / W) * 100}%`, transform: `translateX(${hover > 8 ? '-110%' : '10%'})` }}>
            <div className="mb-1 font-semibold text-text">{months[hover].label} {months[hover].year}</div>
            {series.map((s) => <div key={s.name} className="flex items-center gap-2 text-muted"><span className="size-2 rounded-full" style={{ background: s.color }} />{s.name}<b className="ml-auto pl-3 text-text">{s.values[hover]}</b></div>)}
          </div>
        )}
      </div>
    </div>
  )
}
// Activities of one year (calendar or school), grouped by month of their start date
export const perMonth = (list, year, keep = () => true) => monthsOf(year).map(({ key }) => list.filter((a) => keep(a) && a.start_date?.startsWith(key)).length)
