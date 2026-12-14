import { useEffect, useRef, useState } from 'react'
import 'maplibre-gl/dist/maplibre-gl.css'
import { motion } from 'motion/react'
import { Check, X, CornerUpLeft, Search, Upload, PlusCircle, Circle, Undo2 } from 'lucide-react'
import { api, fmtDate, fuzzy, today, useApi, useFormGuard, ask } from './lib.js'
import { Button, Card, Field, Input, Select, Textarea, ErrorText, Status, FileLink, Modal, Mono, cx, useAction, inputCls } from './ui.jsx'
import { STATUS_LABEL } from '../shared/perms.js'
import { fileProblem, acceptOf, IMAGE_KINDS, DOC_KINDS } from '../shared/files.js'
import { foldCredits } from './CampusMap.jsx'

export const USTP = [8.4855, 124.6563] // USTP Cagayan de Oro
// Clean light map (OpenFreeMap Positron: vector, no API key), same MapLibre engine as the campus hero map.
async function cleanMap(container, [lat, lng], zoom, opts = {}) {
  const m = await import('maplibre-gl'), maplibre = m.default ?? m
  maplibre.setWorkerUrl('/maplibre-gl-worker.mjs')
  const map = new maplibre.Map({ container, style: 'https://tiles.openfreemap.org/styles/positron', center: [lng, lat], zoom, attributionControl: { compact: true }, ...opts })
  foldCredits(map)
  const el = document.createElement('div')
  // MapLibre owns the marker element's transform, so the rotated teardrop lives in a child
  el.innerHTML = '<div style="width:22px;height:22px;margin-bottom:6px;background:#FCB316;border:3px solid #1A1851;border-radius:50% 50% 50% 0;transform:rotate(-45deg)"></div>'
  const marker = new maplibre.Marker({ element: el, anchor: 'bottom', draggable: !!opts.draggable }).setLngLat([lng, lat]).addTo(map)
  return { map, marker }
}

// ---------- venue: strict fuzzy search (in campus) ----------
export function VenueSearch({ venues, value, unlisted, onChange }) {
  const [q, setQ] = useState(value || '')
  const [open, setOpen] = useState(false)
  const [hi, setHi] = useState(0)
  const matches = fuzzy(q, venues, (v) => v.name).slice(0, 8)
  const pick = (name, isUnlisted) => { setQ(name); setOpen(false); onChange({ venue_name: name, venue_unlisted: isUnlisted }) }
  const exact = venues.some((v) => v.name === value)
  // Arrows move the highlight; Tab and Enter take it (the first match by default), like a browser address bar
  const keys = (e) => {
    if (!open || unlisted || !q.trim() || exact) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => (h + (e.key === 'ArrowDown' ? 1 : matches.length - 1)) % Math.max(matches.length, 1)) }
    else if ((e.key === 'Tab' || e.key === 'Enter') && matches[hi]) { if (e.key === 'Enter') e.preventDefault(); pick(matches[hi].name, false) }
    else if (e.key === 'Escape') setOpen(false)
  }
  return (
    <div className="relative">
      <div className="relative">
        <Search className="absolute left-3 top-2.5 size-4 text-muted" />
        <input className={cx(inputCls, 'pl-9')} placeholder="Type to search venues" value={q} role="combobox" aria-expanded={open}
          onKeyDown={keys} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
          onChange={(e) => { setQ(e.target.value); setOpen(true); setHi(0); onChange({ venue_name: '', venue_unlisted: false }) }} />
      </div>
      {open && !unlisted && (
        <ul className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded-md border border-line bg-white py-1 text-sm shadow-lg" role="listbox">
          {matches.map((v, i) => (
            <li key={v.id}><button type="button" tabIndex={-1} onMouseEnter={() => setHi(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(v.name, false)} className={cx('flex w-full items-center justify-between px-3 py-2 text-left', i === hi && q.trim() ? 'bg-canvas' : 'hover:bg-canvas')}>
              {v.name}{!!v.held_by_osa && <span className="text-[11px] text-muted">OSA venue</span>}</button></li>
          ))}
          {!matches.length && <li className="px-3 py-2 text-muted">No listed venue matches.</li>}
          <li className="border-t border-line"><button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => pick('', true)} className="w-full px-3 py-2 text-left font-medium text-navy hover:bg-canvas">Other in-campus venue (not listed)</button></li>
        </ul>
      )}
      {unlisted ? (
        <div className="mt-2 rounded-md border border-amber-200 bg-amber-50 p-3">
          <Field label="Unlisted in-campus venue" hint="OSA will verify this venue during review.">
            <Input value={value} placeholder="e.g. Room 305, ICT Building" onChange={(e) => onChange({ venue_name: e.target.value, venue_unlisted: true })} />
          </Field>
          <button type="button" className="mt-2 text-xs text-navy underline" onClick={() => { setQ(''); onChange({ venue_name: '', venue_unlisted: false }) }}>Back to the venue list</button>
        </div>
      ) : value && exact ? <p className="mt-1 flex items-center gap-1 text-xs text-emerald-600"><Check className="size-3" />{value}</p>
        : <p className="mt-1 text-xs text-muted">Pick a venue from the list.</p>}
    </div>
  )
}

// ---------- outside campus: Leaflet + OpenStreetMap (Nominatim) ----------
export function MapPicker({ value, onChange }) {
  const el = useRef(null), map = useRef(null), marker = useRef(null)
  const [q, setQ] = useState('')
  const [results, setResults] = useState([])
  const { busy, error, setError, run } = useAction()

  const place = (lat, lng, name, address, place_id) => {
    marker.current.setLngLat([lng, lat])
    map.current.flyTo({ center: [lng, lat], zoom: Math.max(map.current.getZoom(), 16) })
    onChange({ lat, lng, venue_name: name, address, place_id })
  }

  useEffect(() => {
    const start = value.lat ? [+value.lat, +value.lng] : USTP
    let gone = false
    cleanMap(el.current, start, value.lat ? 16 : 13, { draggable: true }).then((r) => {
      if (gone) return r.map.remove()
      map.current = r.map; marker.current = r.marker
      marker.current.on('dragend', async () => {
      const { lat, lng } = marker.current.getLngLat()
      const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}`).then((x) => x.json()).catch(() => null)
      onChange({ lat: +lat.toFixed(7), lng: +lng.toFixed(7), address: r?.display_name || '', place_id: r ? `osm:${r.osm_type}/${r.osm_id}` : '' })
      })
    })
    return () => { gone = true; map.current?.remove() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Nominatim policy: search on submit only (no per-keystroke autocomplete), max 1 request per second.
  const search = () => run(async () => {
    if (!q.trim()) return
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&countrycodes=ph&q=${encodeURIComponent(q)}`).then((x) => x.json())
    setResults(r)
    if (!r.length) setError('No place found. Try another name, or drag the pin.')
  })

  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <Input placeholder="Search a place or address" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), search())} />
        <Button type="button" kind="ghost" busy={busy} onClick={search}>Search</Button>
      </div>
      {results.length > 0 && (
        <ul className="divide-y divide-line rounded-md border border-line text-sm">
          {results.map((r) => (
            <li key={r.place_id}><button type="button" className="w-full px-3 py-2 text-left hover:bg-canvas" onClick={() => { setResults([]); place(+(+r.lat).toFixed(7), +(+r.lon).toFixed(7), r.name || r.display_name.split(',')[0], r.display_name, `osm:${r.osm_type}/${r.osm_id}`) }}>
              <span className="font-medium">{r.name || r.display_name.split(',')[0]}</span><span className="block truncate text-xs text-muted">{r.display_name}</span></button></li>
          ))}
        </ul>
      )}
      <ErrorText>{error}</ErrorText>
      <div ref={el} className="h-72 overflow-hidden rounded-md border border-line" />
      <p className="text-xs text-muted">Drag the pin to fine-tune the exact spot.</p>
      <div className="grid gap-2 sm:grid-cols-2">
        <Field label="Place name"><Input value={value.venue_name} onChange={(e) => onChange({ venue_name: e.target.value })} /></Field>
        <Field label="Coordinates"><Input readOnly value={value.lat ? `${value.lat}, ${value.lng}` : 'Not pinned yet'} /></Field>
      </div>
      {value.address && <p className="text-xs text-muted">{value.address}</p>}
    </div>
  )
}

export function MapView({ lat, lng }) {
  const el = useRef(null)
  useEffect(() => {
    let map, gone = false
    cleanMap(el.current, [+lat, +lng], 16, { scrollZoom: false }).then((r) => { map = r.map; if (gone) map.remove() })
    return () => { gone = true; map?.remove() }
  }, [lat, lng])
  return <div ref={el} className="h-64 overflow-hidden rounded-md border border-line" />
}

// Opens the spot in Google Maps with directions from wherever the visitor is
export const directionsUrl = (lat, lng) => `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`

// ---------- New / edit activity ----------
const blank = { title: '', activity_type: 'organization', location: 'in', venue_name: '', venue_unlisted: false, start_date: '', end_date: '', description: '', lat: '', lng: '', address: '', place_id: '' }

export function ActivityForm({ initial, onSaved, onCancel }) {
  const { data: lookups } = useApi('/lookups')
  const [f, setF] = useState(() => initial ? { ...blank, ...Object.fromEntries(Object.entries(initial).filter(([k]) => k in blank).map(([k, v]) => [k, v ?? ''])) } : blank)
  const set = (patch) => setF((x) => ({ ...x, ...patch }))
  const { busy, error, run } = useAction()
  const box = useRef(null)
  useFormGuard(box)
  const docs = lookups?.requirements.filter((r) => r.category === (f.location === 'in' ? 'activity_in' : 'activity_out_org')) || []
  const indiv = lookups?.requirements.filter((r) => r.category === 'activity_out_individual') || []

  const save = (e) => {
    e.preventDefault()
    run(async () => {
      const r = initial ? await api(`/org/activities/${initial.id}`, { method: 'PUT', body: f }) : await api('/org/activities', { method: 'POST', body: f })
      onSaved(initial ? initial.id : r.id)
    })
  }

  return (
    <form ref={box} onSubmit={save} className="space-y-5">
      <Field label="Activity title"><Input value={f.title} onChange={(e) => set({ title: e.target.value })} required /></Field>
      <fieldset>
        <legend className="mb-1 text-sm font-medium">Activity type</legend>
        <div className="flex flex-wrap gap-2">
          {[['departmental', 'Departmental Activity'], ['organization', 'Student Organization Activity']].map(([v, l]) => (
            <Choice key={v} name="type" checked={f.activity_type === v} onChange={() => set({ activity_type: v })}>{l}</Choice>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="mb-1 text-sm font-medium">Location</legend>
        <div className="flex flex-wrap gap-2">
          <Choice name="loc" checked={f.location === 'in'} onChange={() => set({ location: 'in', venue_name: '', venue_unlisted: false, lat: '', lng: '', address: '', place_id: '' })}>In campus</Choice>
          <Choice name="loc" checked={f.location === 'out'} onChange={() => set({ location: 'out', venue_name: '', venue_unlisted: false })}>Outside campus</Choice>
        </div>
      </fieldset>
      <div>
        <p className="mb-1 text-sm font-medium">Venue</p>
        {f.location === 'in'
          ? lookups && <VenueSearch venues={lookups.venues} value={f.venue_name} unlisted={f.venue_unlisted} onChange={set} />
          : <MapPicker value={f} onChange={set} />}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Start date" hint="MM/DD/YYYY"><Input type="date" min={initial ? undefined : today()} value={f.start_date} onChange={(e) => set({ start_date: e.target.value, end_date: f.end_date < e.target.value ? e.target.value : f.end_date })} required /></Field>
        <Field label="End date" hint="MM/DD/YYYY"><Input type="date" min={f.start_date} value={f.end_date} onChange={(e) => set({ end_date: e.target.value })} required /></Field>
      </div>
      <Field label="Short description"><Textarea value={f.description} onChange={(e) => set({ description: e.target.value })} /></Field>
      <div className="rounded-md bg-canvas p-4 text-sm">
        <p className="font-semibold text-navy">Documents you will upload next</p>
        <ul className="mt-1 list-disc pl-5 text-muted">{docs.map((d) => <li key={d.name}>{d.name}</li>)}</ul>
        {f.location === 'out' && <p className="mt-2 text-muted">Plus, for each participant: {indiv.map((d) => d.name).join(', ')}.</p>}
      </div>
      <ErrorText>{error}</ErrorText>
      <div className="flex gap-2">
        <Button kind="gold" busy={busy}>{initial ? 'Resubmit for approval' : 'Submit activity request'}</Button>
        {onCancel && <Button type="button" kind="ghost" data-dismiss onClick={onCancel}>Cancel</Button>}
      </div>
    </form>
  )
}

const Choice = ({ children, ...p }) => (
  <label className={cx('cursor-pointer rounded-md border px-3 py-2 text-sm', p.checked ? 'border-navy bg-navy text-white' : 'border-line bg-white hover:border-navy')}>
    <input type="radio" className="sr-only" {...p} />{children}
  </label>
)

// ---------- Routing step tracker ----------
// onRevert(i): admins can click a finished step to send the activity back to it
export function StepTracker({ a, steps, onRevert }) {
  return (
    <ol className="flex flex-wrap items-center gap-2">
      {steps.map((s, i) => {
        const done = i < a.step_index, current = i === a.step_index && a.status === 'pending'
        const bad = i === a.step_index && ['rejected', 'to_revise'].includes(a.status)
        return (
          <motion.li key={s.id} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.06 }}
            className={cx('flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium',
              done ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : bad ? 'border-rose-200 bg-rose-50 text-rose-600' : current ? 'border-gold bg-amber-50 text-amber-600' : 'border-line text-muted')}>
            {done ? <Check className="size-3.5" /> : bad ? <X className="size-3.5" /> : <Circle className="size-3.5" />}{s.name}
            {done && onRevert && <button type="button" onClick={() => onRevert(i)} title={`Send back to ${s.name}`} aria-label={`Send back to ${s.name}`} className="-mr-1 rounded-full p-0.5 hover:bg-emerald-100"><Undo2 className="size-3.5" /></button>}
          </motion.li>
        )
      })}
      {a.status === 'approved' && <li className={cx('rounded-full border px-3 py-1.5 text-xs font-medium', a.reported_at ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-line text-muted')}>Accomplishment report</li>}
    </ol>
  )
}

export const activityStatus = (a, steps) =>
  a.status === 'pending' ? <Status value="pending" label={`At: ${steps[a.step_index]?.name || 'review'}`} />
    : a.status === 'approved' && a.reported_at ? <Status value="approved" label="Reported" />
      : <Status value={a.status} label={{ to_revise: 'To Revise', approved: 'Approved', rejected: 'Rejected' }[a.status]} />

// ---------- Activity details (both portals) ----------
export function ActivityDetail({ id, admin, canEdit, canSubmit, canReview, canRoute, canVenue, back }) {
  const { data: a, reload } = useApi(`/${admin ? 'admin' : 'org'}/activities/${id}`)
  const { data: lookups } = useApi('/lookups')
  const { data: members } = useApi(!admin && canSubmit ? '/org/members' : null)
  const [editing, setEditing] = useState(false)
  const { error: revertError, run: revertRun } = useAction()
  if (!a || !lookups) return null
  const reqFor = (cat) => lookups.requirements.filter((r) => r.category === cat).map((r) => r.name)
  const orgDocs = reqFor(a.location === 'in' ? 'activity_in' : 'activity_out_org')
  const indivDocs = a.location === 'out' ? reqFor('activity_out_individual') : []
  const latest = (name, member_id = null) => a.submissions.find((s) => s.requirement_name === name && (s.member_id || null) === member_id)
  // required documents not yet approved: the server refuses Approve until this is empty
  const missing = [...orgDocs.filter((n) => latest(n)?.status !== 'approved'),
    ...indivDocs.filter((n) => [...new Set(a.submissions.filter((s) => s.member_id).map((s) => s.member_id))].some((m) => latest(n, m)?.status !== 'approved'))]
  const revert = (i) => ask({ title: `Send back to ${a.steps[i].name}?`, body: `Approvals after this step are undone and the event is unpublished until it is approved again. The organization is notified.`, ok: 'Send back' })
    .then((ok) => ok && revertRun(async () => { await api(`/admin/activities/${a.id}/revert`, { method: 'POST', body: { step: i } }); reload() }))
  const participants = admin
    ? [...new Map(a.submissions.filter((s) => s.member_id).map((s) => [s.member_id, { id: s.member_id, full_name: s.member_name }])).values()]
    : members || []

  if (editing) return (
    <Card className="p-6">
      <h2 className="mb-4 text-lg font-bold text-navy">Revise “{a.title}”</h2>
      <ActivityForm initial={a} onSaved={() => { setEditing(false); reload() }} onCancel={() => setEditing(false)} />
    </Card>
  )

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          {back}
          <h1 className="text-2xl font-bold text-navy">{a.title}</h1>
          <p className="mt-1 text-sm text-muted">{a.org_name} · <Mono>EVT-{String(a.id).padStart(4, '0')}</Mono> · requested {fmtDate(a.created_at)}</p>
        </div>
        {activityStatus(a, a.steps)}
      </div>

      <Card className="p-5">
        <StepTracker a={a} steps={a.steps} onRevert={admin && canRoute ? revert : undefined} />
        <ErrorText>{revertError}</ErrorText>
      </Card>

      {/* poster: shown on the public event card and event page once OSA publishes */}
      {(a.poster_file || (!admin && canEdit)) && (
        <Card className="flex flex-wrap items-center gap-5 p-5">
          <div className="flex aspect-[4/5] w-28 items-center justify-center overflow-hidden rounded-lg border border-dashed border-line bg-canvas text-xs text-muted">
            {a.poster_file ? <img loading="lazy" decoding="async" src={`/api/activities/${a.id}/poster?v=${a.poster_file}`} alt={a.title} className="size-full object-cover" /> : 'No poster'}
          </div>
          <div className="space-y-2">
            <div className="font-semibold text-navy">Event poster</div>
            <p className="max-w-sm text-sm text-muted">Shown on the public events list and event page once OSA publishes the event. PNG or JPG, portrait or square.</p>
            {!admin && canEdit && <UploadButton label={a.poster_file ? 'Replace poster' : 'Upload poster'} path={`/org/activities/${a.id}/poster`} field="image" kinds={IMAGE_KINDS} onDone={reload} />}
          </div>
        </Card>
      )}

      {a.status === 'rejected' && <Notice tone="rose" title="Rejected">{a.reject_reason}</Notice>}
      {a.status === 'to_revise' && (
        <Notice tone="rose" title="Returned for revision">
          {a.reject_reason || 'See the approval history below.'}
          {canEdit && <div className="mt-3"><Button onClick={() => setEditing(true)}>Revise and resubmit</Button></div>}
        </Notice>
      )}

      {admin && a.can_act && <Decide a={a} missing={missing} onDone={reload} />}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="space-y-2 p-5 text-sm">
          <h2 className="mb-2 font-bold text-navy">Details</h2>
          <Row k="Type">{a.activity_type === 'departmental' ? 'Departmental Activity' : 'Student Organization Activity'}</Row>
          <Row k="Location">{a.location === 'in' ? 'In campus' : 'Outside campus'}</Row>
          <Row k="Venue">
            {a.venue_name}
            {!!a.venue_unlisted && <span className="ml-2 rounded bg-amber-50 px-1.5 text-[11px] font-semibold text-amber-600">Unlisted</span>}
            {admin && !!a.venue_unlisted && canVenue && <AddVenue id={a.id} onDone={reload} />}
          </Row>
          {a.address && <Row k="Address">{a.address}</Row>}
          <Row k="Dates">{fmtDate(a.start_date)}{a.end_date !== a.start_date && ` – ${fmtDate(a.end_date)}`}</Row>
          {a.description && <Row k="About">{a.description}</Row>}
          {a.location === 'out' && a.lat && <div className="space-y-2 pt-2"><MapView lat={a.lat} lng={a.lng} /><a href={directionsUrl(a.lat, a.lng)} target="_blank" rel="noreferrer" className="text-xs font-medium text-navy underline">Get directions</a></div>}
        </Card>
        <Card className="p-5">
          <h2 className="mb-3 font-bold text-navy">Approval history</h2>
          {a.approvals.length ? (
            <ol className="space-y-3 border-l-2 border-line pl-4 text-sm">
              {a.approvals.map((x) => (
                <li key={x.id}>
                  <div className="font-medium">{x.step_name}: <span className={x.action === 'approved' ? 'text-emerald-600' : x.action === 'resubmitted' ? 'text-navy' : 'text-rose-600'}>{{ approved: 'Approved', to_revise: 'Returned for revision', rejected: 'Rejected', resubmitted: 'Resubmitted', reverted: 'Sent back to this step' }[x.action]}</span></div>
                  <div className="text-xs text-muted">{x.actor} · {fmtDate(x.created_at, true)}</div>
                  {x.reason && <div className="mt-1 rounded bg-canvas px-2 py-1 text-xs">{x.reason}</div>}
                </li>
              ))}
            </ol>
          ) : <p className="text-sm text-muted">Waiting for the first review.</p>}
        </Card>
      </div>

      <Card className="p-5">
        <h2 className="mb-3 font-bold text-navy">Required documents</h2>
        <DocRows names={orgDocs} latest={(n) => latest(n)} activityId={a.id} canSubmit={canSubmit} canReview={canReview} onDone={reload} />
        {a.location === 'out' && (
          <div className="mt-6">
            <h3 className="mb-1 font-semibold text-navy">Participant documents</h3>
            <p className="mb-3 text-xs text-muted">Each participant needs: {indivDocs.join(', ')}.</p>
            {participants.length ? participants.map((m) => (
              <details key={m.id} className="mb-2 rounded-md border border-line">
                <summary className="cursor-pointer px-4 py-2 text-sm font-medium">{m.full_name} <span className="text-xs text-muted">({indivDocs.filter((n) => latest(n, m.id)?.status === 'approved').length}/{indivDocs.length} approved)</span></summary>
                <div className="border-t border-line p-3"><DocRows names={indivDocs} latest={(n) => latest(n, m.id)} activityId={a.id} memberId={m.id} canSubmit={canSubmit} canReview={canReview} onDone={reload} /></div>
              </details>
            )) : <p className="text-sm text-muted">{admin ? 'No participant documents yet.' : 'Add members first.'}</p>}
          </div>
        )}
      </Card>

      {a.status === 'approved' && <Report a={a} canSubmit={canEdit && !admin} onDone={reload} />}
    </div>
  )
}

const Row = ({ k, children }) => <div className="flex gap-3"><span className="w-20 shrink-0 text-muted">{k}</span><span className="min-w-0 flex-1">{children}</span></div>
const Notice = ({ tone, title, children }) => (
  <div className={cx('rounded-xl border p-4 text-sm', tone === 'rose' ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-line bg-white')}>
    <div className="font-semibold">{title}</div><div className="mt-1">{children}</div>
  </div>
)

function DocRows({ names, latest, activityId, memberId, canSubmit, canReview, onDone }) {
  return (
    <ul className="divide-y divide-line text-sm">
      {names.map((n) => {
        const s = latest(n)
        return (
          <li key={n} className="flex flex-wrap items-center gap-3 py-2.5">
            <span className="min-w-48 flex-1 font-medium">{n}</span>
            {s ? <><FileLink id={s.file_id} name={s.file_name} /><Status value={s.status} /></> : <Status value="draft" label="Not submitted" />}
            {s?.remarks && <span className="w-full text-xs text-rose-600">Remarks: {s.remarks}</span>}
            {canSubmit && s?.status !== 'approved' && <UploadButton label={s ? 'Replace' : 'Upload'} path={s ? `/org/submissions/${s.id}/file` : '/org/submissions'} extra={s ? {} : { requirement_name: n, activity_id: activityId, member_id: memberId || '' }} onDone={onDone} />}
            {canReview && s && <ReviewControl s={s} onDone={onDone} />}
          </li>
        )
      })}
    </ul>
  )
}

export function UploadButton({ label = 'Upload', path, extra = {}, field = 'file', kinds = DOC_KINDS, onDone }) {
  const input = useRef(null)
  const { busy, error, run } = useAction()
  const send = (file) => run(async () => {
    const p = fileProblem(file, kinds); if (p) throw new Error(p)
    const form = new FormData()
    Object.entries(extra).forEach(([k, v]) => form.append(k, v))
    form.append(field, file)
    await api(path, { method: 'POST', form })
    onDone?.()
  })
  return (
    <span className="inline-flex flex-col">
      <input ref={input} type="file" accept={acceptOf(kinds)} className="hidden" onChange={(e) => { e.target.files[0] && send(e.target.files[0]); e.target.value = '' }} />
      <Button type="button" kind="ghost" className="px-3 py-1.5 text-xs" busy={busy} onClick={() => input.current.click()}><Upload className="size-3.5" />{label}</Button>
      {error && <span className="text-xs text-rose-600">{error}</span>}
    </span>
  )
}

// Status and remarks for one submitted file (the review modal and the admin file page)
export function ReviewForm({ s, onDone }) {
  const [status, setStatus] = useState(s.status)
  const [remarks, setRemarks] = useState(s.remarks || '')
  const { busy, error, run } = useAction()
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {Object.entries(STATUS_LABEL).map(([v, l]) => (
          <Choice key={v} name="st" checked={status === v} onChange={() => setStatus(v)}>{l}</Choice>
        ))}
      </div>
      <Field label="Remarks for the organization"><Textarea value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder={status === 'to_revise' ? 'What needs to be fixed?' : 'Optional'} /></Field>
      <ErrorText>{error}</ErrorText>
      <Button busy={busy} onClick={() => run(async () => { await api(`/admin/submissions/${s.id}`, { method: 'PUT', body: { status, remarks } }); onDone() })}>Save status</Button>
    </div>
  )
}

export function ReviewControl({ s, onDone }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button kind="ghost" className="px-3 py-1.5 text-xs" onClick={() => setOpen(true)}>Review</Button>
      <Modal open={open} onClose={() => setOpen(false)} title={s.requirement_name}>
        <div className="space-y-3">
          <p className="text-sm text-muted">{s.org_name}{s.member_name ? ` · ${s.member_name}` : ''} · submitted by {s.submitted_by}</p>
          <FileLink id={s.file_id} name={s.file_name} />
          <ReviewForm s={s} onDone={() => { setOpen(false); onDone() }} />
        </div>
      </Modal>
    </>
  )
}

function Decide({ a, missing = [], onDone }) {
  const step = a.steps[a.step_index]
  const [mode, setMode] = useState(null)
  const [reason, setReason] = useState('')
  const { busy, error, setError, run } = useAction()
  const box = useRef(null)
  useFormGuard(box)
  const go = (action) => {
    if (action === 'reject' && !reason.trim()) return setError('A reason is required to reject this request.')
    run(async () => { await api(`/admin/activities/${a.id}/decide`, { method: 'POST', body: { action, reason } }); setMode(null); setReason(''); onDone() })
  }
  return (
    <Card ref={box} className="border-gold p-5">
      <p className="text-sm">Your step: <b className="text-navy">{step.name}</b>{step.publishes ? ' (final OSA approval, publishes the event)' : ''}</p>
      {!mode ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button kind="gold" busy={busy} disabled={missing.length > 0} title={missing.length ? 'Approve the required documents first' : undefined} onClick={() => go('approve')}><Check className="size-4" />Approve</Button>
          <Button kind="ghost" onClick={() => setMode('revise')}><CornerUpLeft className="size-4" />Return for revision</Button>
          <Button kind="danger" onClick={() => setMode('reject')}><X className="size-4" />Reject</Button>
        </div>
      ) : (
        <div className="mt-3 space-y-3">
          <Field label={mode === 'reject' ? 'Reason for rejecting (required)' : 'What should the organization revise?'}>
            <Textarea value={reason} onChange={(e) => { setReason(e.target.value); setError('') }} autoFocus required={mode === 'reject'} />
          </Field>
          <ErrorText>{error}</ErrorText>
          <div className="flex gap-2">
            <Button kind={mode === 'reject' ? 'danger' : 'navy'} busy={busy} disabled={mode === 'reject' && !reason.trim()} onClick={() => go(mode)}>{mode === 'reject' ? 'Reject request' : 'Return for revision'}</Button>
            <Button kind="ghost" onClick={() => { setMode(null); setError('') }}>Cancel</Button>
          </div>
        </div>
      )}
      {!mode && missing.length > 0 && <p className="mt-3 text-sm text-rose-600">Approve is locked until these documents are submitted and approved: {missing.join(', ')}.</p>}
      {!mode && <ErrorText>{error}</ErrorText>}
    </Card>
  )
}

function AddVenue({ id, onDone }) {
  const { busy, run } = useAction()
  return <button disabled={busy} onClick={() => run(async () => { await api(`/admin/activities/${id}/add-venue`, { method: 'POST' }); onDone() })} className="ml-2 inline-flex items-center gap-1 text-xs font-semibold text-navy underline"><PlusCircle className="size-3" />Add to official list</button>
}

function Report({ a, canSubmit, onDone }) {
  const [summary, setSummary] = useState(''), [n, setN] = useState('')
  const file = useRef(null)
  const { busy, error, run } = useAction()
  const eventOver = a.end_date <= today()
  return (
    <Card className="p-5">
      <h2 className="mb-2 font-bold text-navy">Accomplishment report</h2>
      {a.reported_at ? (
        <div className="space-y-1 text-sm">
          <p className="font-medium text-emerald-700">Report received by OSA.</p>
          <p className="text-muted">Filed {fmtDate(a.reported_at, true)} · {a.report_participants ?? '—'} participants</p>
          <p>{a.report_summary}</p>
          <FileLink id={a.report_file_id} name="Accomplishment report" />
        </div>
      ) : !eventOver ? <p className="text-sm text-muted">You can file the report after the event ends on {fmtDate(a.end_date)}.</p>
        : canSubmit ? (
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run(async () => {
            const form = new FormData(); form.append('summary', summary); form.append('participants', n); const f = file.current.files[0], p = f && fileProblem(f); if (p) throw new Error(p); form.append('file', f || '')
            await api(`/org/activities/${a.id}/report`, { method: 'POST', form }); onDone()
          }) }}>
            <Field label="Summary"><Textarea value={summary} onChange={(e) => setSummary(e.target.value)} required /></Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Participants"><Input type="number" min="0" value={n} onChange={(e) => setN(e.target.value)} /></Field>
              <Field label="Report file (PDF, DOCX, PNG or JPG)"><input ref={file} type="file" accept={acceptOf()} required className="text-sm" /></Field>
            </div>
            <ErrorText>{error}</ErrorText>
            <Button busy={busy}>File report</Button>
          </form>
        ) : <p className="text-sm text-muted">Not filed yet.</p>}
    </Card>
  )
}

export { Choice }
