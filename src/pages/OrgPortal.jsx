import { useState } from 'react'
import { Routes, Route, Link, useNavigate, useParams, Navigate } from 'react-router-dom'
import { motion, AnimatePresence } from 'motion/react'
import { LayoutDashboard, FolderCheck, CalendarDays, Users, History, BookOpen, Globe, Bell, Plus, ArrowLeft, KeyRound, Trash2, Pencil, ExternalLink, Clock, RotateCcw, Check, CalendarRange, Facebook, Instagram, Music2, Youtube, Twitter, Linkedin, Newspaper, Flag, Heart } from 'lucide-react'
import { api, fmtDate, useApi, useAuth, media, socialsOf, ask } from '../lib.js'
import { ORG_PERMS, SOCIALS } from '../../shared/perms.js'
import { fileProblem, IMAGE_KINDS } from '../../shared/files.js'
import Shell from '../Shell.jsx'
import EditableText from '../EditableText.jsx'
import { Button, Card, Status, PageHead, Empty, Loading, Table, Td, FileLink, Modal, Field, Input, Select, ErrorText, Credentials, useAction, listItem, cx, Tabs } from '../ui.jsx'
import { ActivityForm, ActivityDetail, UploadButton, activityStatus } from '../Activity.jsx'
import { Notices } from '../components/Announcements.jsx'
import { OrgModeration } from '../components/Moderation.jsx'
import { useYear, YearPicker, ClosedYear, withYear } from '../components/SchoolYear.jsx'
import { ChangeLog, RolesPanel, RolePicker, Stat, Stats, Gauge, StatusBreakdown, Panel, MonthChart, perMonth } from '../shared.jsx'

export default function OrgPortal() {
  const { can, user } = useAuth()
  const ov = useApi('/org/overview')
  const terms = useApi('/org/terms')
  const unread = ov.data?.notifications.filter((n) => !n.read_at).length
  const nav = [
    { to: '/org', label: 'Overview', icon: LayoutDashboard, end: true },
    can('view.files') && { to: '/org/files', label: 'Requirements', icon: FolderCheck, group: 'Work' },
    can('view.activities') && { to: '/org/activities', label: 'Activities', icon: CalendarDays, group: 'Work' },
    can('view.members') && { to: '/org/members', label: 'Organization members', icon: Users, group: 'Organization' },
    user.is_system && { to: '/org/profile', label: 'Public profile', icon: Globe, group: 'Organization' }, // head of org only
    can('view.posts') && { to: '/org/moderation', label: 'Moderation', icon: Flag, group: 'Organization' },
    can('view.logs') && { to: '/org/logs', label: 'Change log', icon: History, group: 'Organization' },
    { to: '/org/guide', label: 'Process guide', icon: BookOpen, group: 'Help' },
  ].filter(Boolean)
  const gate = (perm, el) => (can(perm) ? el : <Navigate to="/org" replace />)

  return (
    <Shell nav={nav} subtitle="Organization portal" workspace={<OrgYear terms={terms} />} topRight={<Notifications ov={ov} unread={unread} />}>
      <Routes>
        <Route index element={<Overview ov={ov} terms={terms} />} />
        <Route path="files" element={gate('view.files', <Files terms={terms} />)} />
        <Route path="activities" element={gate('view.activities', <Activities terms={terms} />)} />
        <Route path="activities/new" element={gate('act.activities_manage', <NewActivity />)} />
        <Route path="activities/:id" element={gate('view.activities', <ActivityPage />)} />
        <Route path="members" element={gate('view.members', <Members />)} />
        <Route path="logs" element={gate('view.logs', <><PageHead title="Change log" sub="Your organization's members, profile, posts, announcements and events, plus OSA decisions that affect it." /><ChangeLog path="/org/logs" /></>)} />
        <Route path="guide" element={<Guide />} />
        <Route path="moderation" element={gate('view.posts', <OrgModeration />)} />
        {/* posting lives on the Feed now; old links (notifications) land on the org's posts there */}
        <Route path="posts" element={<Navigate to={`/feed?org=${user.org_id}${location.hash}`} replace />} />
        <Route path="profile" element={user.is_system ? <><PageHead title="Public profile" sub="Your organization's public page: logo, header, intro and links." /><Profile /></> : <Navigate to="/org" replace />} />
      </Routes>
    </Shell>
  )
}

// The sidebar's school year switch: every dashboard page shows the year picked here
function OrgYear({ terms }) {
  const years = orgYears(terms.data)
  const [year, setYear] = useYear(years)
  return <YearPicker years={years} value={year} onChange={setYear} className="w-full py-1.5 text-xs" />
}

function Notifications({ ov, unread }) {
  const [open, setOpen] = useState(false)
  const toggle = async () => {
    setOpen(!open)
    if (!open && unread) { await api('/org/notifications/read', { method: 'POST' }); ov.reload() }
  }
  return (
    <div className="relative">
      <button onClick={toggle} className="relative rounded-md p-2 hover:bg-canvas" aria-label={`Notifications${unread ? `, ${unread} new` : ''}`}>
        <Bell className="size-5 text-navy" />
        {!!unread && <span className="absolute right-1 top-1 size-2 rounded-full bg-rose-500" />}
      </button>
      {open && (
        <motion.div initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} className="absolute right-0 z-30 mt-2 w-80 rounded-lg border border-line bg-white shadow-lg">
          <div className="border-b border-line px-4 py-2 text-sm font-bold text-navy">Notifications</div>
          <ul className="max-h-96 divide-y divide-line overflow-auto text-sm">
            {ov.data?.notifications.map((n) => (
              <li key={n.id} className={cx('px-4 py-2.5', !n.read_at && 'bg-amber-50/60')}>
                {n.link ? <Link to={n.link} onClick={() => setOpen(false)} className="hover:underline">{n.message}</Link> : n.message}
                <div className="font-mono text-[11px] text-muted">{fmtDate(n.created_at, true)}</div>
              </li>
            ))}
            {!ov.data?.notifications.length && <li className="px-4 py-6 text-center text-muted">Nothing yet.</li>}
          </ul>
        </motion.div>
      )}
    </div>
  )
}

const count = (rows, status) => rows?.find((r) => r.status === status)?.n || 0

// Years the org can look at: ones it has a record for, plus the current one
const orgYears = (d) => d ? d.years.filter((y) => y.is_current || d.terms.some((t) => t.school_year === y.id)) : []
const inYear = (sy) => (a) => !sy || (a.start_date >= sy.starts_on && a.start_date <= sy.ends_on)
const TRACK = { new: 'Accreditation (new organization)', renew: 'Re-accreditation (old organization)' }

const greet = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening' }

function Overview({ ov, terms }) {
  const { can, user } = useAuth()
  const go = useNavigate()
  const acts = useApi(can('view.activities') ? '/org/activities' : null)
  const years = orgYears(terms.data)
  const [year, , current] = useYear(years)
  const yov = useApi(terms.data ? `/org/overview${year ? `?year=${year}` : ''}` : null)
  const { busy, error, run } = useAction()
  if (!ov.data || !terms.data || !yov.data) return <Loading />
  const { org, announcements, missingPds } = ov.data
  const { files, activities } = yov.data
  const sy = years.find((y) => y.id === year)
  const term = terms.data.terms.find((t) => t.school_year === year)
  // re-accreditation OSA opened that this org hasn't started yet; only orgs accredited before may start it
  const renew = terms.data.years.find((y) => y.renewal_open && !terms.data.terms.some((t) => t.school_year === y.id))
  const canRenew = renew && terms.data.terms.some((t) => t.status === 'accredited' && t.school_year < renew.id)
  const start = () => run(async () => { await api('/org/terms', { method: 'POST', body: { school_year: renew.id } }); await terms.reload(); go(`/org/files?year=${renew.id}`) })
  const list = (acts.data?.list || []).filter(inYear(sy))
  const at = (to) => withYear(to, year, current)
  const upcoming = (acts.data?.list || []).filter((a) => a.status !== 'rejected' && a.start_date >= new Date().toISOString().slice(0, 10)).sort((x, y) => x.start_date.localeCompare(y.start_date)).slice(0, 4)
  return (
    <div className="space-y-6">
      <PageHead title={`${greet()}, ${user.name.split(' ')[0]}`} sub={`${org.name} · here's how your organization is doing.`}>
        <Link to="/org/guide" className="inline-flex items-center gap-2 rounded-lg border border-line bg-white px-4 py-2 text-sm font-semibold hover:border-muted"><BookOpen className="size-4" />Process guide</Link>
        {can('act.activities_manage') && <Link to="/org/activities/new" className="inline-flex items-center gap-2 rounded-lg bg-gold px-4 py-2 text-sm font-semibold text-ink hover:bg-[#e9a40f]"><Plus className="size-4" />New activity request</Link>}
      </PageHead>

      <Notices items={announcements} onDismiss={ov.reload} />
      {canRenew && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-gold/60 bg-gold/10 px-4 py-3 text-sm">
          <CalendarRange className="size-5 text-gold" />
          <span className="min-w-0 flex-1"><b className="text-navy">Re-accreditation for A.Y. {renew.id} is open.</b> Start it to get next year's checklist and submit your files.</span>
          {can('act.files_submit') ? <Button kind="gold" busy={busy} onClick={start}>Start re-accreditation</Button> : <span className="text-muted">Your president or secretary can start it.</span>}
          {error && <span className="w-full text-rose-600">{error}</span>}
        </div>
      )}
      {sy && !sy.is_current && !sy.renewal_open && <ClosedYear year={year} />}

      {missingPds > 0 && <div className="flex flex-wrap items-center gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"><Users className="size-4" /><span className="flex-1">{missingPds} member{missingPds > 1 ? 's are' : ' is'} missing a Personal Data Sheet.</span><Link className="font-semibold underline" to="/org/members">Upload in Members</Link></div>}

      <Stats>
        {can('view.files') && <Stat label="Files to review" value={count(files, 'to_review')} tone="gold" icon={Clock} to={at('/org/files')} sub="Waiting for OSA" />}
        {can('view.files') && <Stat label="Files to revise" value={count(files, 'to_revise')} tone="rose" icon={RotateCcw} to={at('/org/files')} sub="Fix and upload again" />}
        {can('view.activities') && <Stat label="In routing" value={count(activities, 'pending')} tone="gold" icon={CalendarDays} to={at('/org/activities')} sub="Activity requests moving through OSA" />}
        {can('view.activities') && <Stat label="Approved activities" value={count(activities, 'approved')} tone="green" icon={Check} to={at('/org/activities')} sub="Ready to run" />}
      </Stats>

      <div className="grid gap-6 xl:grid-cols-[1fr_320px]">
        {can('view.activities') ? (
          <Panel title="Your activities" sub={`Requests by event month, A.Y. ${year}. Hover a month for numbers.`}>
            <MonthChart year={year} series={[
              { name: 'Requested', color: 'var(--color-navy)', values: perMonth(list, year) },
              { name: 'Approved', color: '#fcb316', values: perMonth(list, year, (a) => a.status === 'approved') },
            ]} />
          </Panel>
        ) : <span />}
        <Panel title="Accreditation" sub={term ? `A.Y. ${year} · ${TRACK[term.track]}` : `A.Y. ${year}`} action={term && <Status value={term.status} />}>
          {!term ? <p className="text-sm text-muted">No accreditation record for this school year.</p>
            : can('view.files') ? <>
              <Gauge value={term.approved} total={term.required} label={`${term.approved} of ${term.required} requirements approved`} />
              <div className="mt-6"><StatusBreakdown rows={files} /></div>
              <Link to={at('/org/files')} className="mt-4 inline-block text-sm font-semibold text-navy hover:underline">Open checklist</Link>
            </> : <p className="text-sm text-muted">Your role cannot see requirement files.</p>}
        </Panel>
      </div>

      <Panel title="Followers" sub="Total followers at the end of each week, last 12 weeks" action={<span className="flex items-center gap-1 font-display text-2xl font-semibold text-navy"><Heart className="size-5 text-gold" />{ov.data.followers.total}</span>}>
        <FollowerGrowth weeks={ov.data.followers.weekly} />
      </Panel>

      <div className="grid gap-6 lg:grid-cols-2">
        {can('view.activities') && (
          <Panel title="Coming up" sub="Your next activities and where they stand" action={<Link to="/org/activities" className="text-sm text-muted hover:text-text">View all</Link>}>
            {upcoming.length ? (
              <ul className="divide-y divide-line">
                {upcoming.map((a) => (
                  <li key={a.id}><Link to={`/org/activities/${a.id}`} className="flex items-center gap-4 py-3 hover:text-gold">
                    <span className="flex w-12 shrink-0 flex-col items-center rounded-lg border border-line bg-canvas py-1.5 leading-none">
                      <span className="font-display text-lg font-semibold">{a.start_date.slice(8, 10)}</span>
                      <span className="mt-0.5 text-[10px] uppercase text-gold">{new Date(a.start_date + 'T00:00').toLocaleString('en-US', { month: 'short' })}</span>
                    </span>
                    <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{a.title}</span><span className="block truncate text-xs text-muted">{a.venue_name}</span></span>
                    <Status value={a.status} />
                  </Link></li>
                ))}
              </ul>
            ) : <p className="py-6 text-center text-sm text-muted">No activities coming up.</p>}
          </Panel>
        )}
      </div>
    </div>
  )
}

// ---------- Requirements ----------
// One checklist per school year: the term's track decides which (new organization or re-accreditation)
function Files({ terms }) {
  const { can } = useAuth()
  const years = orgYears(terms.data)
  const [year] = useYear(years)
  const { data: subs, reload } = useApi(terms.data ? `/org/submissions${year ? `?year=${year}` : ''}` : null)
  const { data: lookups } = useApi('/lookups')
  if (!terms.data || !subs || !lookups) return <Loading />
  const sy = years.find((y) => y.id === year)
  const open = !!sy && (!!sy.is_current || !!sy.renewal_open)
  const term = terms.data.terms.find((t) => t.school_year === year)
  const list = term ? lookups.requirements.filter((r) => r.category === `accreditation_${term.track}`) : []
  const latest = (name) => subs.find((s) => s.requirement_name === name && s.term_id === term.id)
  const done = () => { reload(); terms.reload() }
  return (
    <div className="space-y-6">
      <PageHead title="Requirements" sub={term ? `${TRACK[term.track]} checklist for A.Y. ${year}.` : `A.Y. ${year}`} />
      {term && (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl border border-line bg-white px-4 py-3 text-sm">
          <span className="flex items-center gap-2 text-muted">Accreditation <Status value={term.status} /></span>
          <span className="text-muted"><b className="text-text">{term.approved}</b> of {term.required} approved</span>
          <span className="text-muted"><b className="text-text">{term.submitted}</b> submitted</span>
        </div>
      )}
      {sy && !open && <ClosedYear year={year} />}
      {!term ? <Empty>Your organization has no accreditation record for A.Y. {year}.</Empty> : (
      <Table head={['Requirement', 'File', 'Status', '']}>
        {list.map((r) => {
          const s = latest(r.name)
          return (
            <tr key={r.name}>
              <Td className="font-medium">{r.name}{s?.remarks && <div className="mt-1 text-xs font-normal text-rose-600">Remarks: {s.remarks}</div>}</Td>
              <Td>{s ? <><FileLink id={s.file_id} name={s.file_name} /><div className="font-mono text-[11px] text-muted">{fmtDate(s.updated_at)}</div></> : <span className="text-muted">—</span>}</Td>
              <Td>{s ? <Status value={s.status} /> : <Status value="draft" label="Not submitted" />}</Td>
              <Td className="text-right">{open && can('act.files_submit') && s?.status !== 'approved' &&
                <UploadButton label={s ? 'Replace' : 'Upload'} path={s ? `/org/submissions/${s.id}/file` : '/org/submissions'} extra={s ? {} : { requirement_name: r.name, term_id: term.id }} onDone={done} />}</Td>
            </tr>
          )
        })}
      </Table>)}
      <section>
        <h2 className="mb-3 text-lg font-bold text-navy">All files for A.Y. {year}</h2>
        {subs.length ? (
          <Table head={['Requirement', 'For', 'File', 'Status', 'Updated']}>
            {subs.map((s) => (
              <tr key={s.id}>
                <Td>{s.requirement_name}</Td>
                <Td className="text-muted">{s.activity_title ? <Link className="text-navy hover:underline" to={`/org/activities/${s.activity_id}`}>{s.activity_title}</Link> : 'Accreditation'}{s.member_name && ` · ${s.member_name}`}</Td>
                <Td><FileLink id={s.file_id} name={s.file_name} /></Td>
                <Td><Status value={s.status} /></Td>
                <Td className="font-mono text-xs text-muted">{fmtDate(s.updated_at)}</Td>
              </tr>
            ))}
          </Table>
        ) : <Empty>No files yet.</Empty>}
      </section>
    </div>
  )
}

// ---------- Activities ----------
function Activities({ terms }) {
  const { can } = useAuth()
  const { data } = useApi('/org/activities')
  const go = useNavigate()
  const years = orgYears(terms.data)
  const [year] = useYear(years)
  if (!data || !terms.data) return <Loading />
  const rows = data.list.filter(inYear(years.find((y) => y.id === year)))
  return (
    <div>
      <PageHead title="Activities" sub={`Activity requests for A.Y. ${year}. Follow each approval step.`}>
        {can('act.activities_manage') && <Button kind="gold" onClick={() => go('/org/activities/new')}><Plus className="size-4" />New activity</Button>}
      </PageHead>
      {rows.length ? (
        <Table head={['Activity', 'Date', 'Venue', 'Status']}>
          {rows.map((a) => (
            <tr key={a.id} className="cursor-pointer hover:bg-canvas" onClick={() => go(`/org/activities/${a.id}`)}>
              <Td><Link to={`/org/activities/${a.id}`} className="font-medium text-navy hover:underline">{a.title}</Link></Td>
              <Td className="whitespace-nowrap">{fmtDate(a.start_date)}</Td>
              <Td>{a.venue_name}{!!a.venue_unlisted && <span className="ml-1 text-[11px] text-amber-600">(unlisted)</span>}</Td>
              <Td>{activityStatus(a, data.steps)}</Td>
            </tr>
          ))}
        </Table>
      ) : <Empty>No activity requests in A.Y. {year}.</Empty>}
    </div>
  )
}

function NewActivity() {
  const go = useNavigate()
  return (
    <div className="max-w-3xl">
      <BackLink to="/org/activities" />
      <PageHead title="New activity request" sub="Every activity needs documents. You will upload them on the next page." />
      <Card className="p-6"><ActivityForm onSaved={(id) => go(`/org/activities/${id}`)} onCancel={() => go('/org/activities')} /></Card>
    </div>
  )
}

function ActivityPage() {
  const { id } = useParams()
  const { can } = useAuth()
  return <ActivityDetail key={id} id={id} canEdit={can('act.activities_manage')} canSubmit={can('act.files_submit')} back={<BackLink to="/org/activities" />} />
}

const BackLink = ({ to }) => <Link to={to} className="mb-2 inline-flex items-center gap-1 text-sm text-muted hover:text-navy"><ArrowLeft className="size-4" />Back</Link>

// ---------- Members ----------
function Members() {
  const [tab, setTab] = useState('list')
  const tabs = [['list', 'Organization members'], ['roles', 'Roles & permissions']]
  return (
    <div>
      <PageHead title="Organization members" sub="Every organization member needs a Personal Data Sheet (PDF)." />
      <Tabs className="mb-6" value={tab} onChange={setTab} tabs={tabs} />
      {tab === 'list' && <MemberList />}
      {tab === 'roles' && <RolesPanel base="/org" cat={ORG_PERMS} />}
    </div>
  )
}

function MemberList() {
  const { can, user } = useAuth()
  const { data, reload } = useApi('/org/members')
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState(null)
  const [creds, setCreds] = useState(null)
  const { error, run } = useAction()
  if (!data) return <Loading />
  const below = (m) => user.is_system || m.rank_no > user.rank_no
  return (
    <div className="space-y-3">
      <div className="flex justify-end">{can('act.members_manage') && <Button kind="gold" onClick={() => setAdding(true)}><Plus className="size-4" />Add organization member</Button>}</div>
      <ErrorText>{error}</ErrorText>
      <Table head={['Name', 'Position', 'Role', 'Personal Data Sheet', 'Sign-in', '']}>
        {data.map((m) => (
          <tr key={m.id}>
            <Td><div className="font-medium">{m.full_name}</div><div className="font-mono text-[11px] text-muted">{m.student_id || '—'}{m.email && ` · ${m.email}`}</div></Td>
            <Td>{m.position}</Td>
            <Td>{can('act.roles_assign') ? <RolePicker base="/org" person={m} path={`/org/members/${m.id}/role`} onDone={reload} /> : m.role_name}</Td>
            <Td>
              <div className="flex flex-wrap items-center gap-2">
                <FileLink id={m.pds_file_id} name="PDS.pdf" />
                {can('act.members_manage') && <UploadButton label={m.pds_file_id ? 'Replace' : 'Upload'} path={`/org/members/${m.id}/pds`} field="pds" kinds={['pdf']} onDone={reload} />}
              </div>
            </Td>
            <Td className="text-xs">{m.has_login ? <span className="font-mono">{m.username}</span> : <span className="text-muted">No login</span>}</Td>
            <Td className="whitespace-nowrap text-right">
              {can('act.members_manage') && (below(m) || m.id === user.id) && (
                <button title="Send a setup or reset link" aria-label="Send a setup or reset link" className="rounded p-1.5 text-muted hover:bg-canvas"
                  onClick={() => { const username = prompt('Username for this organization member', m.username || m.student_id || ''); username && run(async () => setCreds(await api(`/org/members/${m.id}/login`, { method: 'POST', body: { username } }))) }}><KeyRound className="size-4" /></button>
              )}
              {(can('act.members_manage') || can('act.profile_edit')) && <button aria-label="Edit" className="rounded p-1.5 text-muted hover:bg-canvas" onClick={() => setEditing(m)}><Pencil className="size-4" /></button>}
              {can('act.members_manage') && !m.is_system && below(m) && (
                <button aria-label="Remove" className="rounded p-1.5 text-rose-600 hover:bg-rose-50"
                  onClick={() => ask(`Remove ${m.full_name} from the organization?`).then((ok) => ok && run(async () => { await api(`/org/members/${m.id}`, { method: 'DELETE' }); reload() }))}><Trash2 className="size-4" /></button>
              )}
            </Td>
          </tr>
        ))}
      </Table>
      {adding && <MemberModal members={data} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); reload() }} />}
      {editing && <MemberModal member={editing} members={data} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload() }} />}
      <Credentials creds={creds} onClose={() => setCreds(null)} who="this organization member" />
    </div>
  )
}

function MemberModal({ member, members, onClose, onSaved }) {
  const { can } = useAuth()
  const [f, setF] = useState({ full_name: member?.full_name || '', student_id: member?.student_id || '', email: member?.email || '', position: member?.position || '', parent_id: member?.parent_id || '' })
  const [pds, setPds] = useState(null)
  const { busy, error, run } = useAction()
  const details = can('act.members_manage'), chart = details || can('act.profile_edit')
  const save = (e) => {
    e.preventDefault()
    run(async () => {
      if (member) {
        const body = { ...(details ? { full_name: f.full_name, student_id: f.student_id, email: f.email } : {}), ...(chart ? { position: f.position, parent_id: f.parent_id } : {}) }
        await api(`/org/members/${member.id}`, { method: 'PUT', body })
      } else {
        const form = new FormData()
        Object.entries(f).forEach(([k, v]) => form.append(k, v))
        if (pds) form.append('pds', pds)
        const { id } = await api('/org/members', { method: 'POST', form })
        if (f.parent_id) await api(`/org/members/${id}`, { method: 'PUT', body: { position: f.position, parent_id: f.parent_id } })
      }
      onSaved()
    })
  }
  return (
    <Modal open onClose={onClose} title={member ? `Edit ${member.full_name}` : 'Add organization member'}>
      <form onSubmit={save} className="space-y-3">
        <Field label="Full name"><Input value={f.full_name} disabled={!details} onChange={(e) => setF({ ...f, full_name: e.target.value })} required /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Student ID"><Input value={f.student_id} disabled={!details} onChange={(e) => setF({ ...f, student_id: e.target.value })} /></Field>
          <Field label="Email"><Input type="email" value={f.email} disabled={!details} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        </div>
        <div className="grid gap-3">
          <Field label="Position"><Input value={f.position} disabled={!chart} placeholder="e.g. Vice President" onChange={(e) => setF({ ...f, position: e.target.value })} /></Field>
        </div>
        {!member && <Field label="Personal Data Sheet (PDF, required)"><input type="file" accept=".pdf" required onChange={(e) => { const f = e.target.files[0], p = f && fileProblem(f, ['pdf']); e.target.setCustomValidity(p || ''); e.target.reportValidity(); setPds(p ? null : f) }} className="text-sm" /></Field>}
        <ErrorText>{error}</ErrorText>
        <Button busy={busy}>{member ? 'Save changes' : 'Add organization member'}</Button>
      </form>
    </Modal>
  )
}

// Public profile editor: laid out like the public page (/orgs/:id); every text is click-to-edit and saves on its own.
const SOCIAL_ICON = { facebook: Facebook, instagram: Instagram, tiktok: Music2, youtube: Youtube, x: Twitter, linkedin: Linkedin, website: Globe }
function Profile({ editable = true }) {
  const { data, reload } = useApi('/org/overview')
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(0)
  if (!data) return <Loading />
  const o = data.org
  const current = { acronym: o.acronym || '', adviser: o.adviser || '', description: o.description || '', mission: o.mission || '', how_to_join: o.how_to_join || '', contact: o.contact || '', socials: socialsOf(o.socials) }
  // Saves one field; on a server error the text reverts and the message shows
  const save = (patch) => async (val) => {
    setError('')
    try { await api('/org/profile', { method: 'PUT', body: { ...current, ...patch(val) } }); setSaved(Date.now()); reload() }
    catch (e) { setError(e.message); throw e }
  }
  const field = (k) => save((v) => ({ [k]: v }))
  const T = (k, props) => <EditableText value={current[k]} onSave={field(k)} disabled={!editable} {...props} />
  const Overlay = ({ kind, label }) => editable && (
    <div className="absolute inset-0 flex items-center justify-center bg-black/55 opacity-0 transition-opacity focus-within:opacity-100 group-hover/img:opacity-100">
      <UploadButton label={label} path={`/org/profile/${kind}`} field="image" kinds={IMAGE_KINDS} onDone={reload} />
    </div>
  )
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-white px-4 py-3 text-sm text-muted">
        <Pencil className="size-4 text-gold" />
        <span className="flex-1">Click any text to edit it. <b className="font-medium text-text">Enter</b> or clicking away saves, <b className="font-medium text-text">Esc</b> cancels. Hover the header or logo to change the image.</span>
        <AnimatePresence>{saved > 0 && <motion.span key={saved} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="flex items-center gap-1 text-emerald-600"><Check className="size-4" />Saved</motion.span>}</AnimatePresence>
        {o.status === 'accredited' && <Link to={`/orgs/${o.id}`} target="_blank" className="inline-flex items-center gap-1 font-semibold text-text hover:underline">View public page<ExternalLink className="size-3.5" /></Link>}
      </div>
      <ErrorText>{error}</ErrorText>

      {/* header card, same format as the public page */}
      <Card className="overflow-hidden">
        <div className="group/img relative">
          {o.banner_file ? <img src={media(o.banner_file)} alt="Header image" className="aspect-[2048/758] max-h-[360px] w-full object-cover" /> : <div className="flex h-40 items-center justify-center bg-navy/10 text-sm text-muted sm:h-52">No header image yet (about 2048 × 760)</div>}
          <Overlay kind="banner" label={o.banner_file ? 'Change header' : 'Upload header'} />
        </div>
        <div className="px-5 pb-6 sm:px-8">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="group/img relative -mt-14 size-28 overflow-hidden rounded-xl border-4 border-white bg-white sm:-mt-20 sm:size-36">
              {o.logo_file ? <img src={media(o.logo_file)} alt="Logo" className="size-full object-cover" /> : <span className="flex size-full items-center justify-center bg-gold font-display text-3xl font-bold text-ink">{(o.acronym || o.name).slice(0, 4)}</span>}
              <Overlay kind="logo" label="Logo" />
            </div>
            <Status value={o.status} />
          </div>
          <h1 className="mt-3 font-display text-3xl font-semibold tracking-tight text-navy sm:text-4xl" title="The name is set by OSA">{o.name}</h1>
          <p className="mt-1 flex flex-wrap items-center text-sm text-muted">
            <span>@</span>{T('acronym', { label: 'acronym', placeholder: 'acronym', maxLength: 20 })}
            <span className="ml-1">· <span className="capitalize">{o.org_type}</span> organization · USTP Cagayan de Oro</span>
          </p>
          <div className="mt-3 max-w-2xl text-text/80">{T('description', { label: 'short intro', placeholder: 'Add a short intro: who you are in one or two sentences', multiline: true, allowEmpty: true, maxLength: 500 })}</div>
          {SOCIALS.some(([k]) => current.socials[k]) && (
            <div className="mt-4 flex flex-wrap gap-2">
              {SOCIALS.filter(([k]) => current.socials[k]).map(([k, l]) => { const Icon = SOCIAL_ICON[k]; return <span key={k} title={l} className="flex size-9 items-center justify-center rounded-full border border-line text-navy"><Icon className="size-4" /></span> })}
            </div>
          )}
        </div>
      </Card>

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <Card className="h-fit p-6">
          <h2 className="mb-4 font-mono text-xs uppercase tracking-[0.2em] text-muted">What we do</h2>
          <div className="text-text/80">{T('mission', { label: 'what we do', placeholder: 'Add your mission and programs', multiline: true, allowEmpty: true, maxLength: 2000 })}</div>
          <p className="mt-6 text-xs text-muted">Upcoming events and accomplishments are added from your approved activities.</p>
        </Card>
        <aside className="space-y-6">
          <div className="rounded-2xl bg-gold p-6 text-ink [&_[role=button]:hover]:bg-black/10 [&_[role=button]:hover]:ring-black/20">
            <h2 className="font-display text-xl font-bold">How to join</h2>
            <div className="mt-2 text-sm">{T('how_to_join', { label: 'how to join', placeholder: 'Tell students how to become a member', multiline: true, allowEmpty: true, maxLength: 1000 })}</div>
            <div className="mt-4 text-sm font-semibold">{T('contact', { label: 'contact', placeholder: 'Add an email or page link', allowEmpty: true, maxLength: 200 })}</div>
          </div>
          <Card className="p-6">
            <h2 className="mb-4 font-mono text-xs uppercase tracking-[0.2em] text-muted">Officers</h2>
            <p className="text-sm"><span className="text-muted">Adviser: </span>{T('adviser', { label: 'adviser', placeholder: 'Add adviser', allowEmpty: true, maxLength: 120 })}</p>
            <p className="mt-3 text-xs text-muted">Officers come from your member list.</p>
          </Card>
          <Card className="p-6">
            <h2 className="mb-1 font-mono text-xs uppercase tracking-[0.2em] text-muted">Links</h2>
            <p className="mb-4 text-xs text-muted">Full links starting with https://. Clear one to hide it.</p>
            <ul className="space-y-3">
              {SOCIALS.map(([k, l]) => { const Icon = SOCIAL_ICON[k]; return (
                <li key={k} className="flex items-center gap-3 text-sm">
                  <Icon className={cx('size-4 shrink-0', current.socials[k] ? 'text-gold' : 'text-muted')} />
                  <span className="min-w-0 flex-1"><EditableText value={current.socials[k] || ''} label={`${l} link`} placeholder={`Add ${l}`} allowEmpty maxLength={300} disabled={!editable}
                    onSave={save((v) => ({ socials: { ...current.socials, [k]: v } }))} /></span>
                </li>
              ) })}
            </ul>
          </Card>
        </aside>
      </div>
    </div>
  )
}


// Weekly follower totals as bars, with the week-end date under the first and last
function FollowerGrowth({ weeks }) {
  const max = Math.max(1, ...weeks.map((w) => w.total))
  return (
    <div>
      <div className="flex h-28 items-end gap-1.5" role="img" aria-label={`Followers over 12 weeks: ${weeks.map((w) => w.total).join(', ')}`}>
        {weeks.map((w) => (
          <div key={w.week} title={`Week ending ${fmtDate(w.week)}: ${w.total}`} className="flex flex-1 flex-col items-center justify-end gap-1">
            <span className="font-mono text-[10px] text-muted">{w.total}</span>
            <div className="w-full rounded-t bg-navy" style={{ height: `${(w.total / max) * 80}px`, minHeight: 2 }} />
          </div>
        ))}
      </div>
      <div className="mt-1 flex justify-between font-mono text-[10px] text-muted"><span>{fmtDate(weeks[0].week)}</span><span>{fmtDate(weeks.at(-1).week)}</span></div>
    </div>
  )
}

// ---------- Process guide (moved here from the public site) ----------
function Guide() {
  const { data } = useApi('/lookups')
  if (!data) return <Loading />
  const steps = [
    ['Prepare your documents', 'Download the templates below. In campus: SARF, LIB and Program Design. Outside campus: add an Excuse Letter, plus Insurance, Medical Certificate, Parents’ Consent and a Notarized Waiver for each participant.'],
    ['Create the activity request', 'Go to Activities → New activity. Pick the type, in campus or outside campus, and the venue. In campus venues must match the venue list; use “Other in-campus venue” for a room that is not listed. Outside campus: pin the exact place on the map.'],
    ['Upload the required documents', 'Open the activity and upload each document. Each file is marked To Review, To Revise or Approved.'],
    ...data.steps.map((s) => [s.name, s.publishes ? 'Final OSA approval. Once approved here, your event appears on the public landing page.' : 'Your request is reviewed at this step. You get a notification when it moves on, or if it is returned or rejected (with a reason).']),
    ['Hold the event', 'Run the activity as approved.'],
    ['File the accomplishment report', 'After the event, open the activity and file the accomplishment report with a summary and the report file.'],
  ]
  return (
    <div className="space-y-8">
      <PageHead title="From Proposal to Accomplishment Report" sub="The steps every activity goes through." />
      <ol className="relative space-y-4 border-l-2 border-gold pl-8">
        {steps.map(([t, d], i) => (
          <motion.li key={t} {...listItem(i)} className="relative">
            <span className="absolute -left-[45px] flex size-8 items-center justify-center rounded-full bg-navy font-display text-sm font-bold text-gold">{i + 1}</span>
            <Card className="p-4"><h3 className="font-bold text-navy">{t}</h3><p className="mt-1 text-sm text-text/80">{d}</p></Card>
          </motion.li>
        ))}
      </ol>
      <section>
        <h2 className="mb-3 text-lg font-bold text-navy">OSA templates</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {data.templates.map((t) => (
            <a key={t.id} href={t.url} target="_blank" rel="noreferrer" className="flex items-center justify-between rounded-lg border border-line bg-white p-4 hover:border-navy">
              <span><span className="font-semibold text-navy">{t.title}</span>{t.description && <span className="block text-xs text-muted">{t.description}</span>}</span>
              <ExternalLink className="size-4 text-muted" />
            </a>
          ))}
        </div>
      </section>
    </div>
  )
}
