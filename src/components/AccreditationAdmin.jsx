import { useState } from 'react'
import { Plus, Search, CalendarRange } from 'lucide-react'
import { api, fmtDate, useApi, useAuth, ask } from '../lib.js'
import { Button, Status, PageHead, Empty, Loading, Table, Td, Modal, Field, Input, Select, ErrorText, useAction, Avatar, Segmented, cx } from '../ui.jsx'
import { useYear, YearPicker } from './SchoolYear.jsx'

const TRACK = { new: 'New organization', renew: 'Re-accreditation' }

// OSA's accreditation desk: one school year at a time. Which year is current, whether re-accreditation for it is open,
// and every organization's record and decision for that year.
export function Accreditation() {
  const { can } = useAuth()
  const manage = can('act.orgs_manage')
  const yrs = useApi('/admin/years')
  const [year, setYear, current] = useYear(yrs.data)
  const { data, reload } = useApi(year ? `/admin/terms?year=${year}` : null)
  const [q, setQ] = useState(''), [filter, setFilter] = useState('')
  const [adding, setAdding] = useState(false)
  const { error, run } = useAction()
  if (!yrs.data) return <Loading />
  if (!yrs.data.length) return <Empty>No school years yet.</Empty>
  const y = yrs.data.find((x) => x.id === year)
  if (!data || !y) return <Loading />
  const past = year < current
  const refresh = () => { yrs.reload(); reload() }
  const setFlag = (body, message) => ask(message).then((ok) => ok && run(async () => { await api(`/admin/years/${year}`, { method: 'PUT', body }); refresh() }))
  const decide = (r, status) => Promise.resolve(!(y.is_current && status === 'inactive') || ask(`Disable ${r.org_name}? Its officers and members can no longer sign in, and its page leaves the public list.`))
    .then((ok) => ok && run(async () => { await api(`/admin/terms/${r.id}`, { method: 'PUT', body: { status } }); refresh() }))
  const addTerm = (r) => run(async () => { await api('/admin/terms', { method: 'POST', body: { org_id: r.org_id, school_year: year, track: r.last_accredited ? 'renew' : 'new' } }); refresh() })
  const key = (r) => (r.id ? r.status : 'none')
  const count = (f) => data.filter((r) => !f || key(r) === f).length
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  const rows = data.filter((r) => (!filter || key(r) === filter) && words.every((w) => `${r.org_name} ${r.acronym || ''} ${r.org_type}`.toLowerCase().includes(w)))

  return (
    <div className="space-y-4">
      <PageHead title="Accreditation" sub="Each organization's record for one school year. The current year's decision is also its standing on the portal.">
        <YearPicker years={yrs.data} value={year} onChange={setYear} />
        {manage && <Button kind="ghost" onClick={() => setAdding(true)}><Plus className="size-4" />Add school year</Button>}
      </PageHead>

      <div className="grid gap-3 rounded-xl border border-line bg-white p-4 text-sm sm:grid-cols-[1fr_auto] sm:items-center">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <CalendarRange className="size-4 text-gold" />
            <b className="text-navy">A.Y. {year}</b>
            <span className="text-muted">{fmtDate(y.starts_on)} to {fmtDate(y.ends_on)}</span>
            {y.is_current ? <span className="rounded-md bg-navy px-2 py-0.5 text-[11px] font-semibold text-white">Current</span> : past ? <span className="rounded-md bg-canvas px-2 py-0.5 text-[11px] font-semibold text-muted">Past</span> : null}
          </div>
          <p className="text-muted">
            {y.terms} organization{y.terms === 1 ? '' : 's'} on record, {y.accredited} accredited.{' '}
            {!y.is_current && !past && (y.renewal_open ? 'Re-accreditation is open: accredited organizations can start it from their Overview.' : 'Re-accreditation is closed.')}
          </p>
        </div>
        {manage && (
          <div className="flex flex-wrap gap-2">
            {!y.is_current && !past && (y.renewal_open
              ? <Button kind="ghost" onClick={() => setFlag({ renewal_open: false }, `Close re-accreditation for A.Y. ${year}? Organizations can no longer start it, and files for it lock until it becomes the current year.`)}>Close re-accreditation</Button>
              : <Button kind="gold" onClick={() => setFlag({ renewal_open: true }, `Open re-accreditation for A.Y. ${year}? Organizations accredited before get a notice and can start it from their Overview.`)}>Open re-accreditation</Button>)}
            {!y.is_current && <Button kind="ghost" onClick={() => setFlag({ is_current: true }, `Make A.Y. ${year} the current school year? Dashboards, new files and organization standing will follow it.`)}>Make current year</Button>}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <label className="relative block w-full max-w-sm">
          <Search className="absolute left-3 top-2.5 size-4 text-muted" />
          <Input placeholder="Search name, acronym or type" value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" aria-label="Search organizations" />
        </label>
        <Segmented value={filter} onChange={setFilter} options={[['', `All ${count('')}`], ['pending', `Pending ${count('pending')}`], ['accredited', `Accredited ${count('accredited')}`], ['inactive', `Inactive ${count('inactive')}`], ['none', `No record ${count('none')}`]]} />
      </div>
      <ErrorText>{error}</ErrorText>
      {!rows.length ? <Empty>No organizations match.</Empty> : (
        <Table head={['Organization', 'Checklist', 'Requirements', 'Accreditation']}>
          {rows.map((r) => (
            <tr key={r.org_id}>
              <Td><span className="flex items-center gap-2 font-medium"><Avatar name={r.acronym || r.org_name} />{r.org_name}</span>
                <div className="pl-9 text-xs capitalize text-muted">{r.org_type}{r.last_accredited && ` · accredited A.Y. ${r.last_accredited}`}</div></Td>
              <Td className="text-muted">{r.id ? TRACK[r.track] : '—'}</Td>
              <Td>{r.id ? <Progress approved={r.approved} submitted={r.submitted} required={r.required} /> : <span className="text-muted">—</span>}</Td>
              <Td>{!r.id ? (manage && !past ? <Button kind="ghost" className="px-3 py-1.5 text-xs" onClick={() => addTerm(r)}><Plus className="size-3.5" />Add to A.Y. {year}</Button> : <span className="text-muted">No record</span>)
                : manage ? (
                  <Select value={r.status} className="w-40 py-1" onChange={(e) => decide(r, e.target.value)}>
                    <option value="pending">Pending</option><option value="accredited">Accredited</option><option value="inactive">Inactive</option>
                  </Select>
                ) : <Status value={r.status} />}</Td>
            </tr>
          ))}
        </Table>
      )}
      {adding && <NewYear years={yrs.data} onClose={() => setAdding(false)} onDone={async (id) => { setAdding(false); await yrs.reload(); setYear(id) }} />}
    </div>
  )
}

const Progress = ({ approved, submitted, required }) => (
  <div className="min-w-36">
    <div className="mb-1 text-xs text-muted"><b className="text-text">{approved}</b> of {required} approved · {submitted} submitted</div>
    <div className="h-1.5 overflow-hidden rounded-full bg-canvas"><div className={cx('h-full', approved === required ? 'bg-emerald-500' : 'bg-gold')} style={{ width: `${required ? (approved / required) * 100 : 0}%` }} /></div>
  </div>
)

function NewYear({ years, onClose, onDone }) {
  const top = Math.max(...years.map((y) => +y.id.slice(0, 4)))
  const [id, setId] = useState(`${top + 1}-${top + 2}`)
  const { busy, error, run } = useAction()
  return (
    <Modal open onClose={onClose} title="Add school year">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); run(async () => { await api('/admin/years', { method: 'POST', body: { id } }); onDone(id) }) }}>
        <Field label="School year" hint="Runs August 1 to July 31."><Input value={id} onChange={(e) => setId(e.target.value)} placeholder="2027-2028" pattern="\d{4}-\d{4}" required /></Field>
        <ErrorText>{error}</ErrorText>
        <div className="flex justify-end gap-2"><Button type="button" kind="ghost" onClick={onClose}>Cancel</Button><Button busy={busy}>Add school year</Button></div>
      </form>
    </Modal>
  )
}
