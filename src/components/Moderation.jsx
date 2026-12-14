import { useState } from 'react'
import { motion } from 'motion/react'
import { ShieldAlert, Flag, Bot, Check, Trash2, AlertTriangle, Ban, ArrowUpCircle, Undo2, Plus, Pencil } from 'lucide-react'
import { api, fmtDate, useApi, useAuth, usePaged } from '../lib.js'
import { Button, Card, Field, Input, Select, Textarea, Modal, ErrorText, Empty, Loading, Table, Td, Tabs, useAction, listItem, cx, chip } from '../ui.jsx'
import { OrgBadge, relTime, PostFeed, Media } from '../Posts.jsx'

export const REASONS = [['spam', 'Spam'], ['harassment', 'Harassment'], ['inappropriate', 'Inappropriate'], ['misinformation', 'Misinformation'], ['impersonation', 'Impersonation'], ['other', 'Other']]
// Grounds for hiding or removing a post, from the USTP Student Handbook 2021 (Title 4 Ch. 5 offenses; Title 5 Ch. 2 activity rules).
// Picking one fills the reason the organization sees, citation included, so every removal names the rule it breaks.
export const HANDBOOK_GROUNDS = [
  ['Defamation', 'Defamatory, slanderous or libelous statements against a student, faculty member or school official (Student Handbook 2021, Grave Offense 14).'],
  ['Harassment or cyberbullying', 'Verbal abuse, threats, harassing statements or cyberbullying (Student Handbook 2021, Less Grave Offense 1).'],
  ['Private data', "Exposes another person's private or confidential data (Student Handbook 2021, Grave Offense 12)."],
  ['Indecent content', 'Indecent, scandalous or lewd content that offends public morals and decency (Student Handbook 2021, Less Grave Offense 3).'],
  ['Altered documents', 'Uses forged, altered or unauthorized University documents (Student Handbook 2021, Grave Offense 10).'],
  ['Unapproved announcement', 'Announces an activity that is not registered with or approved by OSA (Student Handbook 2021, Title 5 Ch. 2 Art. 6).'],
  ['Unapproved fund-raising', 'Asks for money or runs a fund-raiser without OSA approval (Student Handbook 2021, Title 5 Ch. 2 Art. 10).'],
]
export function ReasonField({ value, onChange, required, max = 500, label = 'Reason the organization sees' }) {
  return (
    <Field label={label} hint="Pick the Student Handbook rule it breaks, then add details if needed.">
      <div className="mb-2 flex flex-wrap gap-1.5">
        {HANDBOOK_GROUNDS.map(([k, text]) => (
          <button key={k} type="button" aria-pressed={value === text} onClick={() => onChange(text)}
            className={cx('rounded-full border px-2.5 py-1 text-xs', value === text ? 'border-navy bg-navy text-white' : 'border-line text-muted hover:border-navy hover:text-navy')}>{k}</button>
        ))}
      </div>
      <Textarea rows={3} value={value} onChange={(e) => onChange(e.target.value)} required={required} maxLength={max}
        placeholder="e.g. Harassing statements against a student in the comments (Student Handbook 2021, Less Grave Offense 1)." />
    </Field>
  )
}
const SEV = { high: 'bg-rose-100 text-rose-700', medium: 'bg-amber-100 text-amber-800', low: 'bg-canvas text-muted' }
const KINDS = [['words', 'Banned words / patterns'], ['links', 'Too many links'], ['external_links', 'External links'], ['repeat', 'Repeated post'], ['new_account', 'New account'], ['rate', 'Posting too fast']]
const ACTION_LABEL = { approve: 'Approved', remove: 'Removed', warn: 'Warning', restrict: 'Posting restricted', escalate: 'Escalated', false_positive: 'False positive', auto_hide: 'Hidden after reports', appeal: 'Appealed', appeal_upheld: 'Appeal: removal kept', appeal_overturned: 'Appeal: post restored' }
const Pill = ({ className, children }) => <span className={cx('rounded px-1.5 py-0.5 font-mono text-[11px]', className)}>{children}</span>

// ---------- OSA: queue, rules, appeals ----------
export function ModerationPage() {
  const [tab, setTab] = useState('queue')
  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-display text-2xl font-semibold text-navy">Moderation</h1>
        <p className="text-sm text-muted">Posts flagged by automatic rules or reported by users. Every decision is written to the admin log. To browse all posts, use the feed.</p>
      </div>
      <Tabs value={tab} onChange={setTab} tabs={[['queue', 'Queue'], ['hidden', 'Hidden posts'], ['rules', 'Rules'], ['appeals', 'Appeals']]} />
      {tab === 'queue' ? <Queue /> : tab === 'hidden' ? <div className="max-w-2xl"><PostFeed query="hidden=1" empty="No hidden posts." /></div> : tab === 'rules' ? <Rules /> : <Appeals />}
    </div>
  )
}

function Queue() {
  const { can } = useAuth()
  const [f, setF] = useState({ status: 'open', source: '', reason: '', severity: '', org: '', from: '', to: '' })
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString()
  // shortcut: after an action the queue reloads from the top, dropping pages scrolled past; fine at OSA's queue size
  const { items, more, end, reload } = usePaged(`/admin/moderation/queue?${qs}`)
  const orgs = useApi('/admin/orgs')
  const [acting, setActing] = useState(null) // { post, action }
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex gap-1">{[['open', 'Open'], ['resolved', 'Resolved']].map(([v, l]) => <button key={v} className={chip(f.status === v)} onClick={() => set('status')({ target: { value: v } })}>{l}</button>)}</div>
        <Field label="Source" className="w-36"><Select value={f.source} onChange={set('source')}><option value="">All</option><option value="auto">Automatic</option><option value="report">User report</option></Select></Field>
        <Field label="Reason" className="w-40"><Select value={f.reason} onChange={set('reason')}><option value="">All</option><option value="rule">Rule</option>{REASONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
        <Field label="Severity" className="w-32"><Select value={f.severity} onChange={set('severity')}><option value="">All</option><option>high</option><option>medium</option><option>low</option></Select></Field>
        <Field label="Organization" className="w-48"><Select value={f.org} onChange={set('org')}><option value="">All</option>{orgs.data?.map((o) => <option key={o.id} value={o.id}>{o.acronym || o.name}</option>)}</Select></Field>
        <Field label="From" className="w-40"><Input type="date" value={f.from} onChange={set('from')} /></Field>
        <Field label="To" className="w-40"><Input type="date" min={f.from} value={f.to} onChange={set('to')} /></Field>
      </div>
      {!items ? <Loading /> : !items.length ? <Empty>{f.status === 'open' ? 'Nothing waiting for review.' : 'No resolved items match.'}</Empty> : (
        <div className="space-y-3">
          {items.map((p, i) => (
            <motion.div key={p.id} {...listItem(i % 20)}>
              <QueueItem p={p} canAct={can('act.posts_moderate') && f.status === 'open'} onAct={(action) => setActing({ post: p, action })} />
            </motion.div>
          ))}
          {more && <div ref={end}><Loading rows={1} /></div>}
        </div>
      )}
      {acting && <ActionModal {...acting} onClose={() => setActing(null)} onDone={() => { setActing(null); reload() }} />}
    </div>
  )
}

function QueueItem({ p, canAct, onAct }) {
  const h = p.history
  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-start gap-3">
        <OrgBadge logo={p.logo_file} name={p.acronym || p.org_name} size="size-9" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <b className="text-navy">{p.org_name}</b><span className="text-muted">· {p.author_name} · {relTime(p.created_at)}</span>
            {p.held ? <Pill className="bg-amber-100 text-amber-800">Hidden until reviewed</Pill> : p.hidden_reason ? <Pill className="bg-rose-100 text-rose-700">Removed</Pill> : <Pill className="bg-canvas text-muted">Visible</Pill>}
            {p.escalated && <Pill className="bg-navy text-white">Escalated</Pill>}
          </div>
          <p className="mt-2 line-clamp-4 whitespace-pre-line text-sm text-text">{p.body || <i className="text-muted">Photo post</i>}</p>
          {p.photos.length > 0 && <div className="mt-2 flex gap-2">{p.photos.slice(0, 4).map((s) => <Media key={s} src={`/api/posts/photo/${s}?w=480`} alt="Post photo" className="size-16 rounded object-cover" />)}</div>}
        </div>
      </div>
      <div className="mt-4 grid gap-3 border-t border-line pt-3 text-sm md:grid-cols-3">
        <div>
          <h4 className="mb-1 flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-muted"><Bot className="size-3.5" />Rules fired</h4>
          {p.rules.length ? p.rules.map((r) => <div key={r.id} className="flex items-start gap-1.5 py-0.5"><Pill className={SEV[r.severity]}>{r.severity}</Pill><span className="min-w-0">{r.note || r.rule_name}</span></div>) : <span className="text-muted">None</span>}
        </div>
        <div>
          <h4 className="mb-1 flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-muted"><Flag className="size-3.5" />Reports ({p.reports.count})</h4>
          {p.reports.count ? <>
            <div className="flex flex-wrap gap-1.5">{p.reports.reasons.map(([r, n]) => <Pill key={r} className="bg-canvas text-text">{r} × {n}</Pill>)}</div>
            {p.reports.notes.map((n, i) => <p key={i} className="mt-1 text-xs text-muted">"{n}"</p>)}
          </> : <span className="text-muted">None</span>}
        </div>
        <div>
          <h4 className="mb-1 flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-muted"><ShieldAlert className="size-3.5" />Organization history</h4>
          <span className="text-muted">{h.flags} flagged · {h.removals} removed · {h.warnings} warned · {h.restrictions} restricted</span>
        </div>
      </div>
      {canAct && (
        <div className="mt-4 flex flex-wrap gap-2">
          <Button className="px-3 py-1.5 text-xs" onClick={() => onAct('approve')}><Check className="size-3.5" />Approve</Button>
          <Button kind="danger" className="px-3 py-1.5 text-xs" onClick={() => onAct('remove')}><Trash2 className="size-3.5" />Remove</Button>
          <Button kind="ghost" className="px-3 py-1.5 text-xs" onClick={() => onAct('warn')}><AlertTriangle className="size-3.5" />Warn org</Button>
          <Button kind="ghost" className="px-3 py-1.5 text-xs" onClick={() => onAct('restrict')}><Ban className="size-3.5" />Restrict posting</Button>
          {!p.escalated && <Button kind="ghost" className="px-3 py-1.5 text-xs" onClick={() => onAct('escalate')}><ArrowUpCircle className="size-3.5" />Escalate</Button>}
          {p.rules.length > 0 && <Button kind="ghost" className="px-3 py-1.5 text-xs" onClick={() => onAct('false_positive')}><Undo2 className="size-3.5" />False positive</Button>}
        </div>
      )}
    </Card>
  )
}

const ACTION_COPY = {
  approve: ['Approve post', 'Clears every open flag. A hidden post becomes visible again.'],
  remove: ['Remove post', 'The organization sees your reason and can appeal once.'],
  warn: ['Warn the organization', 'The organization is notified with your message. The post stays as it is.'],
  restrict: ['Restrict posting', 'The organization cannot post until the restriction ends.'],
  escalate: ['Escalate', 'Keeps the item open and marks it for a senior moderator.'],
  false_positive: ['Mark as false positive', 'Clears the automatic flags and counts a false positive against each rule, so you can tune it.'],
}
function ActionModal({ post, action, onClose, onDone }) {
  const [reason, setReason] = useState(''), [days, setDays] = useState(3)
  const { busy, error, run } = useAction()
  const needsReason = ['remove', 'warn', 'restrict'].includes(action)
  const [title, sub] = ACTION_COPY[action]
  return (
    <Modal open onClose={onClose} title={title}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(async () => { await api(`/admin/moderation/posts/${post.id}/${action}`, { method: 'POST', body: { reason, days } }); onDone() }) }}>
        <p className="text-sm text-muted">{sub}</p>
        {action === 'restrict' && <Field label="Days"><Input type="number" min="1" max="90" value={days} onChange={(e) => setDays(e.target.value)} className="w-24" /></Field>}
        {needsReason && <ReasonField value={reason} onChange={setReason} required />}
        {action === 'escalate' && <Field label="Note (optional)"><Textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} /></Field>}
        <ErrorText>{error}</ErrorText>
        <Button kind={action === 'remove' ? 'danger' : 'navy'} busy={busy}>{title}</Button>
      </form>
    </Modal>
  )
}

function Rules() {
  const { can } = useAuth()
  const { data, reload } = useApi('/admin/moderation/rules')
  const [edit, setEdit] = useState(null), [threshold, setThreshold] = useState(null)
  const { error, run } = useAction()
  if (!data) return <Loading />
  const canEdit = can('act.posts_moderate')
  return (
    <div className="space-y-4">
      <ErrorText>{error}</ErrorText>
      <Card className="flex flex-wrap items-end gap-3 p-4">
        <Field label="Auto-hide a post after this many open reports" className="w-72"><Input type="number" min="1" max="100" value={threshold ?? data.threshold} disabled={!canEdit} onChange={(e) => setThreshold(e.target.value)} /></Field>
        {canEdit && threshold != null && <Button onClick={() => run(async () => { await api('/admin/moderation/threshold', { method: 'PUT', body: { threshold } }); setThreshold(null); reload() })}>Save</Button>}
      </Card>
      <div className="flex justify-between">
        <p className="text-sm text-muted"><b>Flag</b> keeps the post visible and adds it to the queue. <b>Hold</b> hides it until someone reviews it.</p>
        {canEdit && <Button kind="gold" onClick={() => setEdit({})}><Plus className="size-4" />New rule</Button>}
      </div>
      <Table head={['Rule', 'Type', 'Severity', 'Action', 'False positives', 'On', '']}>
        {data.rules.map((r) => (
          <tr key={r.id} className={cx(!r.enabled && 'opacity-60')}>
            <Td className="font-medium">{r.name}</Td>
            <Td className="text-muted">{KINDS.find(([k]) => k === r.kind)?.[1]}</Td>
            <Td><Pill className={SEV[r.severity]}>{r.severity}</Pill></Td>
            <Td className="capitalize">{r.action}</Td>
            <Td className="font-mono text-xs">{r.false_positives}</Td>
            <Td><input type="checkbox" aria-label={`Turn ${r.name} ${r.enabled ? 'off' : 'on'}`} checked={!!r.enabled} disabled={!canEdit} onChange={() => run(async () => { await api(`/admin/moderation/rules/${r.id}`, { method: 'PUT', body: { enabled: !r.enabled } }); reload() })} /></Td>
            <Td>{canEdit && <button aria-label={`Edit ${r.name}`} onClick={() => setEdit(r)} className="rounded p-1 text-muted hover:text-text"><Pencil className="size-4" /></button>}</Td>
          </tr>
        ))}
      </Table>
      {edit && <RuleEditor rule={edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); reload() }} />}
    </div>
  )
}

const CONFIG_HINT = { words: '{"words": ["word"], "patterns": ["regex"]}', links: '{"max": 3}', external_links: '{"allow": ["ustp.edu.ph"]}', repeat: '{"hours": 24}', new_account: '{"days": 3}', rate: '{"minutes": 10, "max": 5}' }
function RuleEditor({ rule, onClose, onDone }) {
  const [f, setF] = useState({ name: rule.name || '', kind: rule.kind || 'words', severity: rule.severity || 'medium', action: rule.action || 'flag', enabled: rule.enabled ?? true, config: rule.config || CONFIG_HINT.words })
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value, ...(k === 'kind' && !rule.id ? { config: CONFIG_HINT[e.target.value] } : {}) })
  const { busy, error, run } = useAction()
  return (
    <Modal open onClose={onClose} title={rule.id ? `Edit "${rule.name}"` : 'New rule'}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(async () => { await api(rule.id ? `/admin/moderation/rules/${rule.id}` : '/admin/moderation/rules', { method: rule.id ? 'PUT' : 'POST', body: f }); onDone() }) }}>
        <Field label="Name"><Input value={f.name} onChange={set('name')} required maxLength={80} /></Field>
        <div className="grid grid-cols-3 gap-2">
          <Field label="Type"><Select value={f.kind} onChange={set('kind')}>{KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
          <Field label="Severity"><Select value={f.severity} onChange={set('severity')}><option>low</option><option>medium</option><option>high</option></Select></Field>
          <Field label="Action"><Select value={f.action} onChange={set('action')}><option value="flag">Flag</option><option value="hold">Hold</option></Select></Field>
        </div>
        <Field label="Settings (JSON)" hint={`For example ${CONFIG_HINT[f.kind]}`}><Textarea rows={4} value={f.config} onChange={set('config')} className="font-mono text-xs" /></Field>
        <ErrorText>{error}</ErrorText>
        <Button kind="gold" busy={busy}>Save rule</Button>
      </form>
    </Modal>
  )
}

function Appeals() {
  const { can } = useAuth()
  const { data, reload } = useApi('/admin/moderation/appeals')
  const { error, run } = useAction()
  if (!data) return <Loading />
  if (!data.length) return <Empty>No appeals yet.</Empty>
  const decide = (a, decision) => run(async () => { await api(`/admin/moderation/appeals/${a.id}`, { method: 'POST', body: { decision } }); reload() })
  return (
    <div className="space-y-3">
      <ErrorText>{error}</ErrorText>
      {data.map((a) => (
        <Card key={a.id} className="p-4 text-sm">
          <div className="flex flex-wrap items-center gap-2"><b className="text-navy">{a.org_name}</b><span className="font-mono text-xs text-muted">{fmtDate(a.created_at, true)}</span>
            <Pill className={a.status === 'open' ? 'bg-gold/15 text-navy' : 'bg-canvas text-muted'}>{a.status === 'open' ? 'Open' : a.status === 'overturned' ? `Restored by ${a.decided_by}` : `Kept by ${a.decided_by}`}</Pill></div>
          <p className="mt-2 line-clamp-3 rounded bg-canvas p-2 text-muted">{a.post_body}</p>
          <p className="mt-2"><span className="text-muted">Removed because:</span> {a.removal_reason}</p>
          <p className="mt-1"><span className="text-muted">Appeal:</span> {a.body}</p>
          {a.status === 'open' && can('act.posts_moderate') && (
            <div className="mt-3 flex gap-2"><Button className="px-3 py-1.5 text-xs" onClick={() => decide(a, 'overturned')}>Restore post</Button><Button kind="ghost" className="px-3 py-1.5 text-xs" onClick={() => decide(a, 'upheld')}>Keep removal</Button></div>
          )}
        </Card>
      ))}
    </div>
  )
}

// ---------- Organization: read-only outcomes, one appeal per removal (head only) ----------
export function OrgModeration() {
  const { data, reload } = useApi('/org/moderation')
  const [appeal, setAppeal] = useState(null)
  if (!data) return <Loading />
  return (
    <div className="space-y-4">
      <div>
        <h1 className="font-display text-2xl font-semibold text-navy">Moderation</h1>
        <p className="text-sm text-muted">Your posts that were flagged, and what OSA decided. {data.can_appeal ? 'You can appeal each removal once.' : 'Your organization head can appeal a removal.'}</p>
      </div>
      {data.restricted_until && <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">OSA paused posting for your organization until {fmtDate(data.restricted_until, true)}.</p>}
      <h2 className="text-base font-semibold text-navy">Decisions</h2>
      {!data.actions.length ? <Empty>No moderation decisions.</Empty> : (
        <Table head={['When', 'Decision', 'Reason', '']}>
          {data.actions.map((a) => (
            <tr key={a.id}>
              <Td className="whitespace-nowrap font-mono text-xs text-muted">{fmtDate(a.created_at, true)}</Td>
              <Td>{ACTION_LABEL[a.action]}{a.restrict_until && <div className="text-xs text-muted">until {fmtDate(a.restrict_until, true)}</div>}</Td>
              <Td className="text-muted">{a.reason}</Td>
              <Td className="text-right">{a.action === 'remove' && (a.appeal_status ? <Pill className="bg-canvas text-muted">Appeal {a.appeal_status}</Pill> : data.can_appeal && <Button kind="ghost" className="px-3 py-1.5 text-xs" onClick={() => setAppeal(a)}>Appeal</Button>)}</Td>
            </tr>
          ))}
        </Table>
      )}
      <h2 className="text-base font-semibold text-navy">Flagged posts</h2>
      {!data.posts.length ? <Empty>None of your posts were flagged.</Empty> : (
        <div className="space-y-2">
          {data.posts.map((p) => (
            <Card key={p.id} className="flex items-start justify-between gap-3 p-3 text-sm">
              <p className="line-clamp-2 text-text">{p.body || <i className="text-muted">Photo post</i>}</p>
              {p.hidden_reason ? <Pill className="bg-rose-100 text-rose-700">Removed</Pill> : p.held ? <Pill className="bg-amber-100 text-amber-800">Waiting for review</Pill> : p.open_flags ? <Pill className="bg-gold/15 text-navy">Under review</Pill> : <Pill className="bg-canvas text-muted">Cleared</Pill>}
            </Card>
          ))}
        </div>
      )}
      {appeal && <AppealModal action={appeal} onClose={() => setAppeal(null)} onDone={() => { setAppeal(null); reload() }} />}
    </div>
  )
}
function AppealModal({ action, onClose, onDone }) {
  const [body, setBody] = useState(''), [done, setDone] = useState(false)
  const { busy, error, run } = useAction()
  return (
    <Modal open onClose={done ? onDone : onClose} title="Appeal this removal">
      {done ? <div className="space-y-3"><p className="text-sm">Appeal sent. OSA will review it and you'll get a notification with the decision.</p><Button onClick={onDone}>Done</Button></div> : <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(async () => { await api('/org/moderation/appeal', { method: 'POST', body: { action_id: action.id, body } }); setDone(true) }) }}>
        <p className="text-sm text-muted">Removed because: {action.reason}. You can appeal only once.</p>
        <Field label="Why should OSA restore the post?"><Textarea rows={4} value={body} onChange={(e) => setBody(e.target.value)} maxLength={500} required /></Field>
        <ErrorText>{error}</ErrorText>
        <Button kind="gold" busy={busy}>Send appeal</Button>
      </form>}
    </Modal>
  )
}

// Report button's dialog, used on every post card
export function ReportModal({ post, onClose }) {
  const [reason, setReason] = useState(''), [note, setNote] = useState(''), [done, setDone] = useState(false)
  const { busy, error, run } = useAction()
  return (
    <Modal open onClose={onClose} title="Report post">
      {done ? <div className="space-y-3"><p className="text-sm">Thanks. OSA moderators will review this post.</p><Button onClick={onClose}>Done</Button></div> : (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(async () => { await api(`/posts/${post.id}/report`, { method: 'POST', body: { reason, note } }); setDone(true) }) }}>
          <fieldset className="grid grid-cols-2 gap-2">
            <legend className="mb-2 text-sm font-medium">Why are you reporting this?</legend>
            {REASONS.map(([v, l]) => (
              <label key={v} className={cx('cursor-pointer rounded-lg border px-3 py-2 text-sm', reason === v ? 'border-navy bg-navy text-white' : 'border-line')}>
                <input type="radio" name="reason" className="sr-only" checked={reason === v} onChange={() => setReason(v)} required />{l}
              </label>
            ))}
          </fieldset>
          <Field label="Note (optional)"><Textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} /></Field>
          <ErrorText>{error}</ErrorText>
          <Button kind="danger" busy={busy} disabled={!reason}>Send report</Button>
        </form>
      )}
    </Modal>
  )
}
