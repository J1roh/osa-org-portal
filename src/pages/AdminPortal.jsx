import { useState } from 'react'
import { Routes, Route, Link, useNavigate, useParams, Navigate, useSearchParams, useLocation } from 'react-router-dom'
import { motion, AnimatePresence } from 'motion/react'
import { LayoutDashboard, FolderCheck, CalendarDays, Building2, ShieldCheck, Megaphone, Settings, History, Plus, ArrowLeft, ArrowUp, ArrowDown, Trash2, X, Check, RotateCcw, Clock, MapPin, Newspaper, Flag, Search, KeyRound, Heart, LifeBuoy, FileText, BadgeCheck } from 'lucide-react'
import { api, fmtDate, useApi, useAuth, ask } from '../lib.js'
import { ADMIN_PERMS } from '../../shared/perms.js'
import Shell from '../Shell.jsx'
import { Button, Card, Status, PageHead, Empty, Loading, Table, Td, FileLink, canPreview, Modal, Field, Input, Select, ErrorText, Credentials, useAction, cx, Avatar, Tabs, Segmented, Combobox } from '../ui.jsx'
import { ActivityDetail, ReviewForm, activityStatus } from '../Activity.jsx'
import { AnnouncementList, AnnouncementComposer } from '../components/Announcements.jsx'
import { ModerationPage } from '../components/Moderation.jsx'
import { HelpList, HelpEditor } from '../components/HelpAdmin.jsx'
import { ChangeLog, RolesPanel, RolePicker, Stat, Stats, Gauge, StatusBreakdown, Panel, BarList, rank, MonthChart, perMonth } from '../shared.jsx'
import { Accreditation } from '../components/AccreditationAdmin.jsx'

export default function AdminPortal() {
  const { can } = useAuth()
  const ov = useApi('/admin/overview')
  const nav = [
    { to: '/admin', label: 'Overview', icon: LayoutDashboard, end: true },
    can('view.orgs') && { to: '/admin/accreditation', label: 'Accreditation', icon: BadgeCheck, group: 'Review' },
    can('view.org_files') && { to: '/admin/files', label: 'Org files', icon: FolderCheck, badge: ov.data?.toReview, group: 'Review' },
    can('view.activities') && { to: '/admin/activities', label: 'Activities', icon: CalendarDays, badge: ov.data?.myQueue, group: 'Review' },
    can('view.posts') && { to: '/feed', label: 'Feed', icon: Newspaper, group: 'Review' },
    can('view.posts') && { to: '/admin/moderation', label: 'Moderation', icon: Flag, badge: ov.data?.openFlags, group: 'Review' },
    can('view.orgs') && { to: '/admin/orgs', label: 'Organizations', icon: Building2, group: 'Manage' },
    can('view.staff') && { to: '/admin/staff', label: 'Staff & roles', icon: ShieldCheck, group: 'Manage' },
    can('view.announcements') && { to: '/admin/announcements', label: 'Notices', icon: Megaphone, group: 'Manage' },
    can('view.help') && { to: '/admin/help', label: 'Help center', icon: LifeBuoy, group: 'Manage' },
    can('view.settings') && { to: '/admin/settings', label: 'Settings', icon: Settings, group: 'System' },
    can('view.logs') && { to: '/admin/logs', label: 'Admin log', icon: History, group: 'System' },
  ].filter(Boolean)
  const gate = (perm, el) => (can(perm) ? el : <Navigate to="/admin" replace />)
  return (
    <Shell nav={nav} subtitle="Administration">
      <Routes>
        <Route index element={<Overview ov={ov} />} />
        <Route path="files" element={gate('view.org_files', <Files onChange={ov.reload} />)} />
        <Route path="files/:id" element={gate('view.org_files', <FileReview onChange={ov.reload} />)} />
        <Route path="activities" element={gate('view.activities', <Activities />)} />
        <Route path="activities/:id" element={gate('view.activities', <ActivityPage />)} />
        <Route path="orgs" element={gate('view.orgs', <Orgs />)} />
        <Route path="accreditation" element={gate('view.orgs', <Accreditation />)} />
        <Route path="posts" element={<Navigate to="/admin/moderation" replace />} />
        <Route path="moderation" element={gate('view.posts', <ModerationPage />)} />
        <Route path="staff" element={gate('view.staff', <Staff />)} />
        <Route path="announcements" element={gate('view.announcements', <Announcements />)} />
        <Route path="help" element={gate('view.help', <HelpList />)} />
        <Route path="help/:id" element={gate('view.help', <HelpEditor />)} />
        <Route path="settings" element={gate('view.settings', <SettingsPage />)} />
        <Route path="logs" element={gate('view.logs', <><PageHead title="Admin log" sub="System-level actions: accounts, roles, password resets, moderation, rules, organization approvals and settings. Each organization's own changes are in its log." /><ChangeLog path="/admin/logs" showOrg /></>)} />
      </Routes>
    </Shell>
  )
}

const n = (rows, s) => rows?.find((r) => r.status === s)?.n || 0

const greet = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening' }

function Overview({ ov }) {
  const { user, can } = useAuth()
  const acts = useApi(can('view.activities') ? '/admin/activities' : null)
  if (!ov.data) return <Loading />
  const d = ov.data
  const totalOrgs = d.orgs.reduce((s, r) => s + r.n, 0)
  const list = acts.data?.list || []
  const year = new Date().getFullYear()
  const mine = list.filter((a) => a.can_act)
  return (
    <div className="space-y-6">
      <PageHead title={`${greet()}, ${user.name.split(' ')[0]}`} sub="Here's what is waiting in the Office of Student Affairs today.">
        {can('view.org_files') && <Link to="/admin/files" className="inline-flex items-center gap-2 rounded-lg border border-line bg-white px-4 py-2 text-sm font-semibold hover:border-muted"><FolderCheck className="size-4" />Review files</Link>}
        {can('view.activities') && <Link to="/admin/activities" className="inline-flex items-center gap-2 rounded-lg bg-gold px-4 py-2 text-sm font-semibold text-ink hover:bg-[#e9a40f]"><CalendarDays className="size-4" />Open my queue</Link>}
      </PageHead>
      <Stats>
        {can('view.org_files') && <Stat label="Files to review" value={d.toReview} tone="gold" icon={FolderCheck} to="/admin/files" sub="Waiting for an OSA decision" />}
        {can('view.activities') && <Stat label="At your step" value={d.myQueue} tone="gold" icon={Clock} to="/admin/activities" sub="Activity requests to confirm" />}
        {can('view.posts') && <Stat label="Flagged posts" value={d.openFlags} tone="rose" icon={Flag} to="/admin/moderation" sub="Waiting in the moderation queue" />}
        {can('view.activities') && <Stat label="Unlisted venues" value={d.unlistedVenues} tone="rose" icon={MapPin} to="/admin/activities" sub="Need a location check" />}
        <Stat label="Upcoming events" value={d.upcoming} tone="green" icon={Check} sub="Approved and public" />
      </Stats>

      <div className="grid gap-6 xl:grid-cols-[1fr_320px]">
        {can('view.activities') ? (
          <Panel title="Activity requests" sub={`Requests by event month, ${year}. Hover a month for numbers.`}>
            <MonthChart year={year} series={[
              { name: 'Requested', color: 'var(--color-navy)', values: perMonth(list, year) },
              { name: 'Approved', color: '#fcb316', values: perMonth(list, year, (a) => a.status === 'approved') },
            ]} />
          </Panel>
        ) : <span />}
        {can('view.orgs') && (
          <Panel title="Accreditation" sub="Organizations this school year">
            <Gauge value={n(d.orgs, 'accredited')} total={totalOrgs} label={`${n(d.orgs, 'accredited')} of ${totalOrgs} organizations accredited`} />
            <dl className="mt-6 grid grid-cols-3 gap-px overflow-hidden rounded-xl border border-line bg-line text-center [&>div]:bg-white [&>div]:py-3">
              {[['accredited', 'Accredited'], ['pending', 'Pending'], ['inactive', 'Inactive']].map(([k, l]) => (
                <div key={k}><dt className="text-[11px] text-muted">{l}</dt><dd className="mt-0.5 font-display text-lg font-semibold">{n(d.orgs, k)}</dd></div>
              ))}
            </dl>
          </Panel>
        )}
      </div>

      <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
        {can('view.org_files') && <Panel title="Files status" sub="All organization requirements"><StatusBreakdown rows={d.files} /></Panel>}
        {can('view.activities') && <Panel title="Most active organizations" sub="By number of activity requests"><BarList rows={rank(list, (a) => a.org_name)} /></Panel>}
        {can('view.activities') && <Panel title="Most used venues" sub="Across all activity requests"><BarList rows={rank(list, (a) => a.venue_name)} /></Panel>}
        <Panel title="Most followed organizations" sub="Followers, with new ones in the last 30 days">
          {d.topFollowed.length ? (
            <ol className="space-y-2 text-sm">
              {d.topFollowed.map((o, i) => (
                <li key={o.id} className="flex items-center gap-3">
                  <span className="w-4 font-mono text-xs text-muted">{i + 1}</span>
                  <Link to={`/orgs/${o.id}`} className="min-w-0 flex-1 truncate font-medium text-navy hover:underline">{o.name}</Link>
                  <span className="flex items-center gap-1 tabular-nums"><Heart className="size-3.5 text-gold" />{o.followers}</span>
                  <span className="w-10 text-right font-mono text-xs text-muted">+{o.new_30d || 0}</span>
                </li>
              ))}
            </ol>
          ) : <p className="py-6 text-center text-sm text-muted">No followers yet.</p>}
        </Panel>
      </div>

      {can('view.activities') && (
        <section>
          <div className="mb-3 flex items-end justify-between">
            <div><h2 className="text-base font-semibold text-navy">Waiting at your step</h2><p className="text-xs text-muted">Requests you can confirm or send back now.</p></div>
            <Link to="/admin/activities" className="text-sm text-muted hover:text-text">View all</Link>
          </div>
          {!acts.data ? <Loading /> : mine.length ? <ActivityTable rows={mine} steps={acts.data.steps} /> : <Empty>Nothing is waiting for you.</Empty>}
        </section>
      )}
    </div>
  )
}

function ActivityTable({ rows, steps }) {
  const go = useNavigate()
  return (
    <Table head={['Activity', 'Organization', 'Date', 'Venue', 'Status']}>
      {rows.map((a) => (
        <tr key={a.id} className="cursor-pointer hover:bg-canvas" onClick={() => go(`/admin/activities/${a.id}`)}>
          <Td><Link to={`/admin/activities/${a.id}`} className="font-medium text-navy hover:underline">{a.title}</Link>{a.can_act && <span className="ml-2 inline-block whitespace-nowrap rounded bg-gold px-1.5 text-[11px] font-bold text-ink">Your step</span>}<div className="font-mono text-[11px] text-muted">EVT-{String(a.id).padStart(4, '0')}</div></Td>
          <Td><span className="flex items-center gap-2"><Avatar name={a.org_name} />{a.org_name}</span></Td>
          <Td className="whitespace-nowrap">{fmtDate(a.start_date)}</Td>
          <Td>{a.venue_name}{!!a.venue_unlisted && <span className="ml-1 rounded bg-amber-50 px-1 text-[11px] font-semibold text-amber-600">Unlisted</span>}{a.location === 'out' && <span className="ml-1 text-[11px] text-muted">(outside)</span>}</Td>
          <Td>{activityStatus(a, steps)}</Td>
        </tr>
      ))}
    </Table>
  )
}

// ---------- Files ----------
// One submitted file on its own page: the file fills the screen, details and the review form sit beside it
function FileReview({ onChange }) {
  const { id } = useParams()
  const { can } = useAuth()
  const go = useNavigate()
  const { data: s, error } = useApi(`/admin/submissions/${id}`)
  const list = useLocation().state?.back || '/admin/files' // the list as it was filtered
  const back = <Link to={list} className="inline-flex items-center gap-1 text-sm text-muted hover:text-navy"><ArrowLeft className="size-4" />Back to files</Link>
  if (error) return <div className="space-y-4 p-8">{back}<ErrorText>{error}</ErrorText></div>
  if (!s) return <Loading />
  return (
    <div className="flex h-full flex-col lg:flex-row">
      {canPreview(s.file_name)
        ? <iframe src={`/api/files/${s.file_id}`} title={s.file_name} className="min-h-[70dvh] w-full flex-1 bg-surface-2 lg:h-full lg:min-h-0" />
        : <div className="flex flex-1 items-center justify-center p-8 text-sm text-muted">This file type cannot be shown in the browser. Use Download file.</div>}
      <aside className="w-full shrink-0 space-y-5 overflow-y-auto border-t border-line p-6 lg:w-96 lg:border-l lg:border-t-0">
        {back}
        <div>
          <h1 className="font-display text-xl font-semibold text-navy">{s.requirement_name}</h1>
          <p className="mt-1 text-sm text-muted">{s.org_name}{s.member_name ? ` · ${s.member_name}` : ''} · submitted by {s.submitted_by}</p>
        </div>
        <div className="space-y-2 border-y border-line py-4 text-sm">
          <div className="flex items-center justify-between gap-2"><span className="font-medium">Status</span><Status value={s.status} /></div>
          <div className="text-muted">{s.activity_title ? <Link to={`/admin/activities/${s.activity_id}`} className="text-navy hover:underline">{s.activity_title}</Link> : `Accreditation${s.school_year ? ` · A.Y. ${s.school_year}` : ''}`}</div>
          <div className="font-mono text-xs text-muted">Updated {fmtDate(s.updated_at)}{s.reviewed_by ? ` · by ${s.reviewed_by}` : ''}</div>
          <a href={`/api/files/${s.file_id}`} target="_blank" rel="noreferrer" className="inline-block text-navy underline-offset-2 hover:underline">{canPreview(s.file_name) ? 'Open in a new tab' : 'Download file'}</a>
        </div>
        {can('act.files_review') && <ReviewForm s={s} onDone={() => { onChange(); go(list) }} />}
      </aside>
    </div>
  )
}

function Files({ onChange }) {
  const { can } = useAuth()
  // filters live in the URL, so "Back to files" (and the browser's Back) return to the same list
  const [params, setParams] = useSearchParams(), loc = useLocation()
  const status = params.get('status') ?? 'to_review', org = params.get('org') || '', sort = params.get('sort') || 'new', q = params.get('q') || ''
  const setParam = (k, v) => setParams((p) => { v ? p.set(k, v) : p.delete(k); return p }, { replace: true })
  const setStatus = (v) => setParam('status', v === 'to_review' ? '' : v || 'all'), setOrg = (v) => setParam('org', v), setSort = (v) => setParam('sort', v === 'new' ? '' : v), setQ = (v) => setParam('q', v)
  const back = { back: loc.pathname + loc.search }
  const { data, reload } = useApi(`/admin/submissions${status !== 'all' ? `?status=${status}` : ''}`)
  const [picked, setPicked] = useState([])
  const { busy, error, run } = useAction()
  const orgs = [...new Set((data || []).map((s) => s.org_name))].sort()
  const rows = (data || [])
    .filter((s) => !org || s.org_name.toLowerCase().includes(org.toLowerCase()))
    .filter((s) => !q || `${s.org_name} ${s.requirement_name} ${s.activity_title} ${s.member_name}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => (sort === 'new' ? 0 : (sort === 'az' ? 1 : -1) * a.org_name.localeCompare(b.org_name))) // stable: newest first within an org
  const review = can('act.files_review')
  const toggle = (id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))
  const bulk = (st) => run(async () => {
    for (const id of picked) await api(`/admin/submissions/${id}`, { method: 'PUT', body: { status: st } })
    setPicked([]); reload(); onChange()
  })
  return (
    <div className="space-y-4">
      <PageHead title="Organization files" sub="All requirements submitted by organizations." />
      <div className="flex flex-wrap items-center gap-2">
        <Segmented value={status === 'all' ? '' : status} onChange={(v) => { setStatus(v); setPicked([]) }} options={[['to_review', 'To Review'], ['to_revise', 'To Revise'], ['approved', 'Approved'], ['', 'All']]} />
        {/* type to search an organization; the list suggests the ones with files here */}
        <div className="ml-auto flex flex-wrap gap-2 [&>*]:w-56">
          <Combobox items={orgs} value={org} onChange={(v) => { setOrg(v); setPicked([]) }} placeholder="Search organization" aria-label="Search organization" />
          <div><Select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort">
            <option value="new">Newest first</option><option value="az">Organization A–Z</option><option value="za">Organization Z–A</option>
          </Select></div>
          <Input type="search" placeholder="Filter requirements" aria-label="Filter requirements" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>
      <ErrorText>{error}</ErrorText>
      {!data ? <Loading /> : rows.length ? (
        <Table head={[review && <input type="checkbox" aria-label="Select all" checked={picked.length === rows.length} onChange={(e) => setPicked(e.target.checked ? rows.map((s) => s.id) : [])} />, 'Organization', 'Requirement', 'For', 'File', 'Status', 'Updated', ''].filter((h) => h !== false)}>
          {rows.map((s) => (
            <tr key={s.id} className={cx(picked.includes(s.id) && 'bg-canvas')}>
              {review && <Td><input type="checkbox" aria-label={`Select ${s.requirement_name}`} checked={picked.includes(s.id)} onChange={() => toggle(s.id)} /></Td>}
              <Td><span className="flex items-center gap-2 font-medium"><Avatar name={s.org_name} />{s.org_name}</span></Td>
              <Td>{s.requirement_name}{s.remarks && <div className="text-xs text-rose-600">{s.remarks}</div>}</Td>
              <Td className="text-muted">{s.activity_title ? <Link to={`/admin/activities/${s.activity_id}`} className="text-navy hover:underline">{s.activity_title}</Link> : `Accreditation${s.school_year ? ` · A.Y. ${s.school_year}` : ''}`}{s.member_name && ` · ${s.member_name}`}</Td>
              <Td><Link to={`/admin/files/${s.id}`} state={back} className="inline-flex max-w-56 items-center gap-1 truncate text-sm text-navy underline-offset-2 hover:underline"><FileText className="size-4 shrink-0" /><span className="truncate">{s.file_name}</span></Link></Td>
              <Td><Status value={s.status} /></Td>
              <Td className="font-mono text-xs text-muted">{fmtDate(s.updated_at)}</Td>
              <Td><Link to={`/admin/files/${s.id}`} state={back} className="inline-block rounded-lg px-3 py-1.5 text-xs font-medium text-navy hover:bg-surface-2">{review ? 'Review' : 'View'}</Link></Td>
            </tr>
          ))}
        </Table>
      ) : <Empty>Nothing here.</Empty>}
      {/* Floating bulk-action bar (dashboard inspo) */}
      <AnimatePresence>
        {picked.length > 0 && (
          <motion.div initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 40, opacity: 0 }}
            className="fixed bottom-6 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1 rounded-xl border border-line bg-surface-2 p-1.5 text-sm text-text shadow-2xl shadow-black/50 lg:ml-32">
            <button aria-label="Clear selection" onClick={() => setPicked([])} className="rounded-lg p-2 hover:bg-white"><X className="size-4" /></button>
            <span className="px-3 text-muted">Selected: {picked.length}</span>
            <button disabled={busy} onClick={() => bulk('approved')} className="flex items-center gap-1.5 rounded-lg px-3 py-2 hover:bg-white"><Check className="size-4 text-emerald-400" />Approve</button>
            <button disabled={busy} onClick={() => bulk('to_revise')} className="flex items-center gap-1.5 rounded-lg px-3 py-2 hover:bg-white"><RotateCcw className="size-4 text-rose-400" />To Revise</button>
            <button disabled={busy} onClick={() => bulk('to_review')} className="flex items-center gap-1.5 rounded-lg px-3 py-2 hover:bg-white"><Clock className="size-4 text-amber-400" />To Review</button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

// ---------- Activities ----------
function Activities() {
  const { data } = useApi('/admin/activities')
  const [filter, setFilter] = useState('mine')
  if (!data) return <Loading />
  const rows = data.list.filter((a) => filter === 'all' || (filter === 'mine' ? a.can_act : a.status === filter))
  return (
    <div className="space-y-4">
      <PageHead title="Activity requests" sub="Confirm or reject requests at your routing step." />
      <Segmented value={filter} onChange={setFilter} options={[['mine', 'At my step'], ['pending', 'In routing'], ['to_revise', 'To Revise'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['all', 'All']]
        .map(([v, l]) => [v, l, data.list.filter((a) => v === 'all' || (v === 'mine' ? a.can_act : a.status === v)).length])} />
      {rows.length ? <ActivityTable rows={rows} steps={data.steps} /> : <Empty>No activities in this view.</Empty>}
    </div>
  )
}

function ActivityPage() {
  const { id } = useParams()
  const { can } = useAuth()
  return <ActivityDetail key={id} id={id} admin canReview={can('act.files_review')} canRoute={can('act.activities_route')} canVenue={can('act.settings_edit')}
    back={<Link to="/admin/activities" className="mb-2 inline-flex items-center gap-1 text-sm text-muted hover:text-navy"><ArrowLeft className="size-4" />Back</Link>} />
}

// ---------- Organizations ----------
function Orgs() {
  const { can } = useAuth()
  const { data, reload } = useApi('/admin/orgs')
  const [adding, setAdding] = useState(false)
  const [creds, setCreds] = useState(null)
  const [view, setView] = useState(null)
  const [q, setQ] = useState(''), [status, setStatus] = useState('')
  const { error, run } = useAction()
  if (!data) return <Loading />
  // shortcut: filters in the browser; fine for a campus's org count, move to the server past a few hundred
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  const shown = data.filter((o) => (!status || o.status === status) && words.every((w) => [o.name, o.acronym, o.org_type, o.leader, o.leader_username].join(' ').toLowerCase().includes(w)))
  const count = (s) => data.filter((o) => !s || o.status === s).length
  return (
    <div className="space-y-4">
      <PageHead title="Organizations" sub="OSA issues every organization account after the hard-copy requirements are received.">
        {can('act.orgs_manage') && <Button kind="gold" onClick={() => setAdding(true)}><Plus className="size-4" />Create organization account</Button>}
      </PageHead>
      <div className="flex flex-wrap items-center gap-3">
        <label className="relative block w-full max-w-sm">
          <Search className="absolute left-3 top-2.5 size-4 text-muted" />
          <Input placeholder="Search name, acronym, type or leader" value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" aria-label="Search organizations" />
        </label>
        <Segmented value={status} onChange={setStatus} options={[['', `All ${count('')}`], ['pending', `Pending ${count('pending')}`], ['accredited', `Accredited ${count('accredited')}`], ['inactive', `Inactive ${count('inactive')}`]]} />
      </div>
      <ErrorText>{error}</ErrorText>
      {!shown.length ? <Empty>No organizations match{q && ` "${q}"`}.</Empty> : (
      <Table head={['Organization', 'Leader', 'Organization members', 'Status', '']}>
        {shown.map((o) => (
          <tr key={o.id}>
            <Td><button className="text-left font-medium text-navy hover:underline" onClick={() => setView(o)}>{o.name}</button><div className="text-xs capitalize text-muted">{o.acronym && `${o.acronym} · `}{o.org_type} · since {fmtDate(o.created_at)}</div></Td>
            <Td>{o.leader || '—'}<div className="font-mono text-[11px] text-muted">{o.leader_username}</div></Td>
            <Td>{o.members}</Td>
            <Td>{can('act.orgs_manage')
              ? <Select value={o.status} className="w-36 py-1" onChange={(e) => Promise.resolve(e.target.value !== 'inactive' || ask(`Disable ${o.name}? Its officers and members can no longer sign in, and its page leaves the public list.`)).then((ok) => ok && run(async () => { await api(`/admin/orgs/${o.id}`, { method: 'PUT', body: { status: e.target.value } }); reload() }))}>
                  <option value="pending">Pending</option><option value="accredited">Accredited</option><option value="inactive">Inactive (disabled)</option>
                </Select>
              : <Status value={o.status} />}</Td>
            <Td className="text-right">{can('act.orgs_manage') && <Button kind="ghost" className="px-3 py-1.5 text-xs" onClick={() => ask(`Create a password reset link for the ${o.name} leader? Any earlier link stops working.`).then((ok) => ok && run(async () => setCreds(await api(`/admin/orgs/${o.id}/reset-password`, { method: 'POST' }))))}><KeyRound className="size-3.5" />Reset link</Button>}</Td>
          </tr>
        ))}
      </Table>)}
      {adding && <NewOrg onClose={() => setAdding(false)} onCreated={(c) => { setAdding(false); setCreds(c); reload() }} />}
      <Credentials creds={creds} onClose={() => setCreds(null)} />
      {view && (
        <Modal open wide onClose={() => setView(null)} title={view.name}>
          <OrgMembers id={view.id} />
        </Modal>
      )}
    </div>
  )
}

function OrgMembers({ id }) {
  const { data } = useApi(`/admin/orgs/${id}/members`)
  if (!data) return <Loading />
  return (
    <div className="space-y-5">
      <Table head={['Name', 'Position', 'Role', 'Personal Data Sheet']}>
        {data.map((m) => <tr key={m.id}><Td>{m.full_name}</Td><Td>{m.position}</Td><Td>{m.role_name}</Td><Td>{'pds_file_id' in m ? <FileLink id={m.pds_file_id} name="PDS.pdf" /> : <span className="text-xs text-muted">Restricted</span>}</Td></tr>)}
      </Table>
    </div>
  )
}

function NewOrg({ onClose, onCreated }) {
  const [f, setF] = useState({ name: '', acronym: '', org_type: 'academic', adviser: '', leader_name: '', leader_title: 'President', leader_student_id: '', leader_email: '', leader_username: '' })
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  const { busy, error, run } = useAction()
  return (
    <Modal open onClose={onClose} title="Create organization account" wide>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); run(async () => onCreated(await api('/admin/orgs', { method: 'POST', body: f }))) }}>
        <div className="grid gap-3 sm:grid-cols-[1fr_120px_160px]">
          <Field label="Organization name"><Input value={f.name} onChange={set('name')} required /></Field>
          <Field label="Acronym"><Input value={f.acronym} onChange={set('acronym')} /></Field>
          <Field label="Type"><Select value={f.org_type} onChange={set('org_type')}>{['academic', 'cultural', 'sports', 'civic', 'religious'].map((t) => <option key={t} className="capitalize">{t}</option>)}</Select></Field>
        </div>
        <Field label="Adviser"><Input value={f.adviser} onChange={set('adviser')} /></Field>
        <h4 className="pt-2 text-sm font-bold text-navy">Student leader (the person who submitted the hard copies)</h4>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Full name"><Input value={f.leader_name} onChange={set('leader_name')} required /></Field>
          <Field label="Top role title" hint="Their custom title, e.g. President or Chairman"><Input value={f.leader_title} onChange={set('leader_title')} /></Field>
          <Field label="Student ID"><Input value={f.leader_student_id} onChange={set('leader_student_id')} /></Field>
          <Field label="Email" hint="Used for the email draft with their setup link"><Input type="email" value={f.leader_email} onChange={set('leader_email')} /></Field>
          <Field label="Username"><Input value={f.leader_username} placeholder={f.leader_student_id} onChange={set('leader_username')} onFocus={() => !f.leader_username && setF({ ...f, leader_username: f.leader_student_id })} required /></Field>
        </div>
        <ErrorText>{error}</ErrorText>
        <Button kind="gold" busy={busy}>Create account</Button>
      </form>
    </Modal>
  )
}

// ---------- Staff ----------
function Staff() {
  const { can, user } = useAuth()
  const [tab, setTab] = useState('staff')
  const { data, reload } = useApi('/admin/staff')
  const { data: roles } = useApi('/admin/roles')
  const [adding, setAdding] = useState(false)
  const [creds, setCreds] = useState(null)
  const [q, setQ] = useState('')
  const { error, run } = useAction()
  if (!data) return <Loading />
  const below = (a) => user.is_system || a.rank_no > user.rank_no
  // One section per role (highest rank first), people sorted by name, filtered by the search box
  const needle = q.trim().toLowerCase()
  const groups = Object.entries(data
    .filter((a) => !needle || `${a.display_name} ${a.username} ${a.email || ''}`.toLowerCase().includes(needle))
    .sort((a, b) => a.rank_no - b.rank_no || a.display_name.localeCompare(b.display_name))
    .reduce((m, a) => ({ ...m, [a.role_name]: [...(m[a.role_name] || []), a] }), {}))
  return (
    <div className="space-y-4">
      <PageHead title="Staff & roles" sub="Admin accounts and Discord-style roles.">
        {tab === 'staff' && can('act.staff_manage') && <Button kind="gold" onClick={() => setAdding(true)}><Plus className="size-4" />New admin account</Button>}
      </PageHead>
      <Tabs value={tab} onChange={setTab} tabs={[['staff', 'Staff'], ['roles', 'Roles & permissions']]} />
      <ErrorText>{error}</ErrorText>
      {tab === 'roles' ? <RolesPanel base="/admin" cat={ADMIN_PERMS} /> : (
        <div className="space-y-6">
          <label className="relative block max-w-sm">
            <Search className="absolute left-3 top-2.5 size-4 text-muted" />
            <Input placeholder="Search name, username or email" value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" aria-label="Search staff" />
          </label>
          {groups.map(([role, people]) => (
            <section key={role} aria-label={role}>
              <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold text-navy">{role}<span className="rounded-md bg-surface-2 px-1.5 font-mono text-[11px] text-muted">{people.length}</span></h2>
              <Table head={['Name', 'Username', 'Role', 'Since', 'Status', '']}>
                {people.map((a) => (
                  <tr key={a.id} className={cx(!a.is_active && 'opacity-50')}>
                    <Td className="font-medium">{a.display_name}<div className="text-xs text-muted">{a.email}</div></Td>
                    <Td className="font-mono text-xs">{a.username}</Td>
                    <Td>{can('act.roles_assign') ? <RolePicker base="/admin" person={a} path={`/admin/staff/${a.id}/role`} onDone={reload} /> : a.role_name}</Td>
                    <Td className="font-mono text-xs text-muted">{fmtDate(a.created_at)}</Td>
                    <Td>{can('act.staff_manage') && !a.is_system && a.id !== user.id && below(a)
                      ? <Button kind={a.is_active ? 'danger' : 'ghost'} className="px-3 py-1.5 text-xs" onClick={() => Promise.resolve(!a.is_active || ask(`Disable ${a.display_name}'s account? They are signed out and cannot sign in until enabled again.`)).then((ok) => ok && run(async () => { await api(`/admin/staff/${a.id}/active`, { method: 'PUT', body: { active: !a.is_active } }); reload() }))}>{a.is_active ? 'Disable' : 'Enable'}</Button>
                      : <Status value={a.is_active ? 'approved' : 'inactive'} label={a.is_active ? 'Active' : 'Disabled'} />}</Td>
                    <Td className="text-right">{can('act.staff_manage') && a.is_active && a.id !== user.id && (user.is_system || (!a.is_system && below(a))) && (
                      <Button kind="ghost" className="px-3 py-1.5 text-xs" onClick={() => ask(`Create a password reset link for ${a.display_name}? Any earlier link stops working.`).then((ok) => ok && run(async () => setCreds(await api(`/admin/staff/${a.id}/reset`, { method: 'POST' }))))}><KeyRound className="size-3.5" />Reset link</Button>)}</Td>
                  </tr>
                ))}
              </Table>
            </section>
          ))}
          {!groups.length && <Empty>No staff match "{q}".</Empty>}
        </div>
      )}
      {adding && roles && <NewStaff roles={roles.filter((r) => !r.is_system && (user.is_system || r.rank_no > user.rank_no))} onClose={() => setAdding(false)} onCreated={(c) => { setAdding(false); setCreds(c); reload() }} />}
      <Credentials creds={creds} onClose={() => setCreds(null)} who={creds?.purpose === 'reset' ? 'this staff member' : 'the new admin'} />
    </div>
  )
}

function NewStaff({ roles, onClose, onCreated }) {
  const [f, setF] = useState({ display_name: '', username: '', email: '', role_id: roles[0]?.id || '' })
  const { busy, error, run } = useAction()
  return (
    <Modal open onClose={onClose} title="New admin account">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(async () => onCreated(await api('/admin/staff', { method: 'POST', body: f }))) }}>
        <Field label="Name"><Input value={f.display_name} onChange={(e) => setF({ ...f, display_name: e.target.value })} required /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Username"><Input value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} required /></Field>
          <Field label="Email"><Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        </div>
        <Field label="Role"><Select value={f.role_id} onChange={(e) => setF({ ...f, role_id: e.target.value })}>{roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select></Field>
        <ErrorText>{error}</ErrorText>
        <Button kind="gold" busy={busy}>Create account</Button>
      </form>
    </Modal>
  )
}

// ---------- Announcements ----------
function Announcements() {
  const { can } = useAuth()
  const { data, reload } = useApi('/admin/announcements')
  const [editing, setEditing] = useState(null)
  const { error, run } = useAction()
  if (!data) return <Loading />
  const post = can('act.announcements_post')
  return (
    <div className="space-y-6">
      <PageHead title="Notices to organizations" sub="Shown as a banner on the chosen organizations' dashboards, with a notification. Public news goes in the feed." >
        {post && <Link to="/feed?org=osa" className="inline-flex items-center gap-2 rounded-lg border border-line bg-white px-4 py-2 text-sm font-semibold hover:border-muted"><Newspaper className="size-4" />Post in the feed</Link>}
      </PageHead>
      {post && <Card className="p-5 sm:p-6"><AnnouncementComposer key={editing?.id || 'new'} path="/admin/announcements" editing={editing} onDone={() => { setEditing(null); reload() }} onCancel={editing ? () => setEditing(null) : null} /></Card>}
      <ErrorText>{error}</ErrorText>
      <AnnouncementList items={data}
        onEdit={post ? (a) => { setEditing(a); scrollTo({ top: 0, behavior: 'smooth' }) } : null}
        onDelete={post ? (a) => ask(`Delete "${a.title}"? This is logged.`).then((ok) => ok && run(async () => { await api(`/admin/announcements/${a.id}`, { method: 'DELETE' }); reload() })) : null} />
    </div>
  )
}

// ---------- Settings: venues, templates, routing ----------
function SettingsPage() {
  // the tab lives in the URL (?tab=checklists) so the help editor can link straight to it
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') || 'venues', setTab = (t) => setParams({ tab: t }, { replace: true })
  return (
    <div className="space-y-4">
      <PageHead title="Settings" sub="Venues used by the venue search, requirement checklists, template papers and the approval routing." />
      <Tabs value={tab} onChange={setTab} tabs={[['venues', 'Venues'], ['checklists', 'Checklists'], ['templates', 'Template papers'], ['routing', 'Routing procedure']]} />
      {tab === 'venues' && <Venues />}
      {tab === 'checklists' && <Checklists />}
      {tab === 'templates' && <Templates />}
      {tab === 'routing' && <Routing />}
    </div>
  )
}

function Venues() {
  const { can } = useAuth()
  const edit = can('act.settings_edit')
  const { data, reload } = useApi('/admin/venues')
  const [name, setName] = useState(''), [osa, setOsa] = useState(true)
  const { busy, error, run } = useAction()
  if (!data) return <Loading />
  const put = (v, patch) => run(async () => { await api(`/admin/venues/${v.id}`, { method: 'PUT', body: patch }); reload() })
  return (
    <div className="space-y-4">
      {edit && (
        <Card className="flex flex-wrap items-end gap-3 p-4">
          <Field label="New venue" className="min-w-64 flex-1"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Exact venue name" /></Field>
          <label className="flex items-center gap-2 pb-2 text-sm"><input type="checkbox" checked={osa} onChange={(e) => setOsa(e.target.checked)} />Held by OSA</label>
          <Button busy={busy} onClick={() => run(async () => { await api('/admin/venues', { method: 'POST', body: { name, held_by_osa: osa } }); setName(''); reload() })}>Add venue</Button>
          <a className="pb-2 text-xs text-navy underline" target="_blank" rel="noreferrer" href="https://script.google.com/macros/s/AKfycbxTNJg8_kF1_QKQpTNtn2Ty9xcyB1uMbj2V87DWr4RgNRbKG7upTNS28gLaXXB9eN-TIw/exec?page=calendar">Open Venue Tracker</a>
        </Card>
      )}
      <ErrorText>{error}</ErrorText>
      <Table head={['Venue', 'Held by', 'In search', '']}>
        {data.map((v) => (
          <tr key={v.id} className={cx(!v.is_active && 'opacity-50')}>
            <Td className="font-medium">{v.name}</Td>
            <Td>{v.held_by_osa ? 'OSA (Venue Tracker)' : 'Other office'}</Td>
            <Td>{v.is_active ? 'Yes' : 'Hidden'}</Td>
            <Td className="whitespace-nowrap text-right">{edit && <>
              <Button kind="ghost" className="px-3 py-1.5 text-xs" onClick={() => put(v, { held_by_osa: !v.held_by_osa })}>{v.held_by_osa ? 'Mark other office' : 'Mark OSA'}</Button>{' '}
              <Button kind="ghost" className="px-3 py-1.5 text-xs" onClick={() => put(v, { is_active: !v.is_active })}>{v.is_active ? 'Hide' : 'Show'}</Button>
            </>}</Td>
          </tr>
        ))}
      </Table>
    </div>
  )
}

export const CHECKLISTS = [['accreditation_new', 'New organization'], ['accreditation_renew', 'Re-accreditation'], ['activity_in', 'In-campus activity'], ['activity_out_org', 'Off-campus activity'], ['activity_out_individual', 'Off-campus, individual']]

// The documents each checklist asks for. Orgs see these on Requirements and Activities; the help center shows the new-organization list.
function Checklists() {
  const { can } = useAuth()
  const edit = can('act.settings_edit')
  const { data: lookups, reload } = useApi('/lookups')
  const [cat, setCat] = useState('accreditation_new')
  const [name, setName] = useState('')
  const { busy, error, run } = useAction()
  if (!lookups) return <Loading />
  const rows = lookups.requirements.filter((r) => r.category === cat)
  const put = (r, body) => run(async () => { await api(`/admin/requirements/${r.id}`, { method: 'PUT', body }); reload() })
  return (
    <div className="space-y-4">
      <Segmented value={cat} onChange={setCat} options={CHECKLISTS.map(([v, l]) => [v, l, lookups.requirements.filter((r) => r.category === v).length])} />
      {edit && (
        <Card className="flex flex-wrap items-end gap-3 p-4">
          <div className="min-w-64 flex-1"><Field label={`Add to the ${CHECKLISTS.find(([v]) => v === cat)[1].toLowerCase()} checklist`}><Input value={name} onChange={(e) => setName(e.target.value)} maxLength={160} placeholder="e.g. Constitution and By-Laws (CBL)" /></Field></div>
          <Button busy={busy} onClick={() => run(async () => { await api('/admin/requirements', { method: 'POST', body: { name, category: cat } }); setName(''); reload() })}>Add requirement</Button>
        </Card>
      )}
      <ErrorText>{error}</ErrorText>
      <Table head={['#', 'Requirement', '']}>
        {rows.map((r, i) => (
          <tr key={r.id}>
            <Td className="w-10 text-muted">{i + 1}</Td>
            <Td className="font-medium">{edit ? <InlineEdit value={r.name} onSave={(n) => put(r, { name: n })} /> : r.name}</Td>
            <Td className="whitespace-nowrap text-right">{edit && <>
              <button aria-label="Move up" disabled={i === 0} className="rounded p-1.5 text-muted hover:bg-canvas disabled:opacity-30" onClick={() => put(r, { move: -1 })}><ArrowUp className="size-4" /></button>
              <button aria-label="Move down" disabled={i === rows.length - 1} className="rounded p-1.5 text-muted hover:bg-canvas disabled:opacity-30" onClick={() => put(r, { move: 1 })}><ArrowDown className="size-4" /></button>
              <button aria-label="Remove requirement" className="rounded p-1.5 text-rose-600 hover:bg-rose-50" onClick={() => ask(`Remove "${r.name}" from this checklist? Files already submitted for it stay on record.`).then((ok) => ok && run(async () => { await api(`/admin/requirements/${r.id}`, { method: 'DELETE' }); reload() }))}><Trash2 className="size-4" /></button>
            </>}</Td>
          </tr>
        ))}
      </Table>
    </div>
  )
}

function Templates() {
  const { can } = useAuth()
  const edit = can('act.settings_edit')
  const { data: lookups, reload } = useApi('/lookups')
  const [f, setF] = useState({ title: '', url: '', description: '' })
  const { busy, error, run } = useAction()
  if (!lookups) return <Loading />
  return (
    <div className="space-y-4">
      {edit && (
        <Card className="grid gap-3 p-4 sm:grid-cols-[1fr_1.5fr_auto] sm:items-end">
          <Field label="Title"><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
          <Field label="Link (Google Docs or Drive)"><Input value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} placeholder="https://" /></Field>
          <Button busy={busy} onClick={() => run(async () => { await api('/admin/templates', { method: 'POST', body: f }); setF({ title: '', url: '', description: '' }); reload() })}>Add template</Button>
        </Card>
      )}
      <ErrorText>{error}</ErrorText>
      <Table head={['Template', 'Link', '']}>
        {lookups.templates.map((t) => (
          <tr key={t.id}>
            <Td className="font-medium">{edit ? <InlineEdit value={t.title} onSave={(title) => run(async () => { await api(`/admin/templates/${t.id}`, { method: 'PUT', body: { title, url: t.url } }); reload() })} /> : t.title}</Td>
            <Td className="max-w-md">{edit ? <InlineEdit value={t.url} onSave={(url) => run(async () => { await api(`/admin/templates/${t.id}`, { method: 'PUT', body: { title: t.title, url } }); reload() })} /> : <a className="truncate text-navy underline" href={t.url} target="_blank" rel="noreferrer">{t.url}</a>}</Td>
            <Td className="text-right">{edit && <button aria-label="Remove template" className="rounded p-1.5 text-rose-600 hover:bg-rose-50" onClick={() => ask(`Remove "${t.title}"?`).then((ok) => ok && run(async () => { await api(`/admin/templates/${t.id}`, { method: 'DELETE' }); reload() }))}><Trash2 className="size-4" /></button>}</Td>
          </tr>
        ))}
      </Table>
    </div>
  )
}

function InlineEdit({ value, onSave }) {
  const [v, setV] = useState(value)
  return <input className="w-full truncate rounded border border-transparent px-1 py-0.5 hover:border-line focus:border-navy" value={v} onChange={(e) => setV(e.target.value)} onBlur={() => v !== value && onSave(v)} />
}

function Routing() {
  const { can } = useAuth()
  const edit = can('act.settings_edit')
  const { data: lookups, reload } = useApi('/lookups')
  const { data: roles } = useApi(can('view.staff') ? '/admin/roles' : null)
  const [steps, setSteps] = useState(null)
  const { busy, error, run } = useAction()
  if (!lookups) return <Loading />
  const list = steps || lookups.steps.map((s) => ({ name: s.name, admin_role_id: s.admin_role_id || '', publishes: !!s.publishes, role_name: s.role_name }))
  const set = (i, patch) => setSteps(list.map((s, j) => (j === i ? { ...s, ...patch } : patch.publishes ? { ...s, publishes: false } : s)))
  const move = (i, d) => { const x = [...list]; [x[i], x[i + d]] = [x[i + d], x[i]]; setSteps(x) }
  return (
    <div className="max-w-3xl space-y-3">
      <p className="text-sm text-muted">Activities pass these steps in order. The organization is notified at each step. Mark one step as the final OSA approval: events appear on the landing page after it.</p>
      {list.map((s, i) => (
        <Card key={i} className="flex flex-wrap items-center gap-3 p-3">
          <span className="flex size-8 items-center justify-center rounded-full bg-navy font-bold text-gold">{i + 1}</span>
          {edit ? <>
            <Input className="min-w-48 flex-1" value={s.name} onChange={(e) => set(i, { name: e.target.value })} />
            <Select className="w-44" value={s.admin_role_id} onChange={(e) => set(i, { admin_role_id: e.target.value })}>
              <option value="">Any role with routing</option>
              {(roles || []).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </Select>
            <label className="flex items-center gap-1 text-xs"><input type="radio" name="pub" checked={s.publishes} onChange={() => set(i, { publishes: true })} />Final OSA approval</label>
            <div className="flex">
              <button aria-label="Move up" disabled={!i} className="p-1 disabled:opacity-30" onClick={() => move(i, -1)}><ArrowUp className="size-4" /></button>
              <button aria-label="Move down" disabled={i === list.length - 1} className="p-1 disabled:opacity-30" onClick={() => move(i, 1)}><ArrowDown className="size-4" /></button>
              <button aria-label="Remove step" disabled={list.length === 1} className="p-1 text-rose-600 disabled:opacity-30" onClick={() => setSteps(list.filter((_, j) => j !== i))}><Trash2 className="size-4" /></button>
            </div>
          </> : <span className="flex-1">{s.name} <span className="text-xs text-muted">· {s.role_name || 'any role'}{s.publishes && ' · final OSA approval'}</span></span>}
        </Card>
      ))}
      <ErrorText>{error}</ErrorText>
      {edit && (
        <div className="flex gap-2">
          <Button kind="ghost" onClick={() => setSteps([...list, { name: 'New step', admin_role_id: '', publishes: false }])}><Plus className="size-4" />Add step</Button>
          {steps && <Button busy={busy} onClick={() => run(async () => { await api('/admin/routing', { method: 'PUT', body: { steps: list } }); setSteps(null); reload() })}>Save routing</Button>}
        </div>
      )}
    </div>
  )
}
