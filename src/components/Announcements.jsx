import { useRef, useState } from 'react'
import { motion } from 'motion/react'
import { Link } from 'react-router-dom'
import { Pencil, Trash2, Eye, Megaphone, X, ArrowRight } from 'lucide-react'
import { api, fmtDate, useApi, useFormGuard } from '../lib.js'
import { Button, Card, Field, Input, Select, Modal, ErrorText, Empty, Loading, useAction, listItem, cx, Segmented } from '../ui.jsx'
import { CharCounter } from './CharCounter.jsx'
import { RichTextEditor, textLength } from './RichTextEditor.jsx'
import { ImageDropzone } from './ImageDropzone.jsx'

export const TITLE_MAX = 120, BODY_MAX = 1000
export const annImage = (name) => `/api/announcements/image/${name}`

// Body as stored: sanitized HTML from the composer, or plain text from before it existed
export const AnnouncementBody = ({ a, className }) => a.format === 'html'
  ? <div className={cx('rich text-sm text-text/80', className)} dangerouslySetInnerHTML={{ __html: a.body }} />
  : <p className={cx('whitespace-pre-line text-sm text-text/80', className)}>{a.body}</p>

const STATE = { draft: ['Draft', 'bg-canvas text-muted'], scheduled: ['Scheduled', 'bg-gold/15 text-navy'] }
// Who gets a notice, and the org portal page it can point to (same lists as server/announcements.js)
export const TARGETS = [['all', 'All organizations'], ['pending', 'Pending accreditation'], ['accredited', 'Accredited'], ['chosen', 'Chosen organizations']]
export const LINKS = [['/org/files', 'Requirements'], ['/org/activities', 'Activities'], ['/org/members', 'Organization members'], ['/org/profile', 'Public profile'], ['/org/guide', 'Process guide']]
const audienceLabel = (a) => a.target === 'chosen' ? `${a.org_ids?.length || 0} organization(s)` : TARGETS.find(([v]) => v === a.target)?.[1]

// Notice banners on an org's Overview; each account can hide them
export function Notices({ items, onDismiss }) {
  const { run } = useAction()
  return items.map((a) => (
    <div key={a.id} className="flex gap-3 rounded-xl border border-gold/60 bg-gold/10 px-4 py-3 text-sm">
      <Megaphone className="mt-0.5 size-5 shrink-0 text-gold" />
      <div className="min-w-0 flex-1">
        <div className="font-mono text-xs text-muted">OSA notice · {fmtDate(a.publish_at)}</div>
        <b className="text-navy">{a.title}</b>
        <AnnouncementBody a={a} className="mt-0.5" />
        {a.link && <Link to={a.link} className="mt-2 inline-flex items-center gap-1 font-semibold text-navy hover:text-gold">Go to {LINKS.find(([v]) => v === a.link)?.[1] || 'page'}<ArrowRight className="size-4" /></Link>}
      </div>
      <button type="button" aria-label={`Hide "${a.title}"`} title="Hide" onClick={() => run(async () => { await api(`/org/announcements/${a.id}/dismiss`, { method: 'POST' }); onDismiss() })}
        className="h-fit rounded p-1 text-muted hover:bg-gold/20 hover:text-text"><X className="size-4" /></button>
    </div>
  ))
}

export function AnnouncementList({ items, onDelete, onEdit, editable = () => true }) {
  if (!items.length) return <Empty>No announcements yet.</Empty>
  return (
    <div className="space-y-3">
      {items.map((a, i) => {
        const future = a.status === 'scheduled' && new Date(a.publish_at.replace(' ', 'T')) > Date.now()
        const badge = a.status === 'draft' ? STATE.draft : future ? STATE.scheduled : null
        return (
          <motion.div key={a.id} {...listItem(i)}>
            <Card className="overflow-hidden border-l-4 border-l-gold">
              {a.image_file && <img loading="lazy" decoding="async" src={annImage(a.image_file)} alt={a.title} className="aspect-[930/480] max-h-72 w-full object-cover" />}
              <div className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-mono text-xs text-muted">
                      {badge && <span className={cx('mr-2 rounded px-1.5 py-0.5', badge[1])}>{badge[0]}{future && ` · ${fmtDate(a.publish_at, true)}`}</span>}
                      {fmtDate(a.publish_at || a.created_at)} · {a.posted_by}{a.target && <> · {audienceLabel(a)}</>}{a.link && <> · links to {LINKS.find(([v]) => v === a.link)?.[1]}</>}{a.edited_at && ' · edited'}
                    </div>
                    <h3 className="font-bold text-navy">{a.title}</h3>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    {onEdit && editable(a) && <button aria-label="Edit announcement" onClick={() => onEdit(a)} className="rounded p-1 text-muted hover:bg-canvas hover:text-text"><Pencil className="size-4" /></button>}
                    {onDelete && <button aria-label="Delete announcement" onClick={() => onDelete(a)} className="rounded p-1 text-rose-600 hover:bg-rose-50"><Trash2 className="size-4" /></button>}
                  </div>
                </div>
                <AnnouncementBody a={a} className="mt-1" />
              </div>
            </Card>
          </motion.div>
        )
      })}
    </div>
  )
}

// Notice composer (modelled on Roblox Communities "Create Announcement"): title and content with live counters, formatting,
// optional image, which organizations, optional page link, preview, save draft / publish / schedule. Pass `editing` to edit one.
export function AnnouncementComposer({ path, editing, onDone, onCancel }) {
  const start = editing || {}
  const [f, setF] = useState({ title: start.title || '', body: start.format === 'text' ? (start.body || '').replace(/[<&]/g, (c) => (c === '<' ? '&lt;' : '&amp;')).replace(/\n/g, '<br>') : start.body || '', target: start.target || 'all', link: start.link || '', org_ids: start.org_ids || [], publish_at: '' })
  const [file, setFile] = useState(null), [removeImage, setRemoveImage] = useState(false)
  const [schedule, setSchedule] = useState(false), [preview, setPreview] = useState(false)
  const orgs = useApi('/admin/orgs')
  const { busy, error, setError, run } = useAction()
  const len = textLength(f.body)
  const box = useRef(null), guard = useFormGuard(box)
  const submit = (action) => {
    if (!f.title.trim()) return setError('Give the announcement a title')
    if (!len) return setError('Write the announcement')
    if (f.title.length > TITLE_MAX || len > BODY_MAX) return setError('Shorten the title or content to fit the limits')
    if (action === 'schedule' && !f.publish_at) return setError('Pick when to publish')
    const fd = new FormData()
    fd.append('title', f.title); fd.append('body', f.body); fd.append('action', action)
    if (f.target === 'chosen' && !f.org_ids.length) return setError('Tick at least one organization')
    fd.append('target', f.target); fd.append('link', f.link); fd.append('org_ids', JSON.stringify(f.target === 'chosen' ? f.org_ids : []))
    if (action === 'schedule') fd.append('publish_at', new Date(f.publish_at).toISOString())
    if (file) fd.append('image', file)
    if (removeImage) fd.append('remove_image', '1')
    run(async () => {
      await api(editing ? `${path}/${editing.id}` : path, { method: editing ? 'PUT' : 'POST', form: fd })
      setF({ ...f, title: '', body: '' }); setFile(null); setRemoveImage(false); setSchedule(false); guard.saved(); onDone()
    })
  }
  const current = !removeImage && start.image_file ? annImage(start.image_file) : null
  return (
    <form ref={box} onSubmit={(e) => { e.preventDefault(); submit(schedule ? 'schedule' : 'publish') }} className="space-y-4">
      <div>
        <h2 className="text-lg font-bold text-navy">{editing ? 'Edit notice' : 'New notice'}</h2>
        <p className="text-sm text-muted">For organization officers only, such as accreditation deadlines and reminders.</p>
      </div>
      <Field label="Title"><Input value={f.title} maxLength={TITLE_MAX} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Title" /><CharCounter value={f.title.length} max={TITLE_MAX} /></Field>
      <div className="text-sm">
        <span className="mb-1.5 block font-medium text-text">Content</span>
        <RichTextEditor label="Content" value={f.body} onChange={(body) => setF((x) => ({ ...x, body }))} />
        <CharCounter value={len} max={BODY_MAX} />
      </div>
      <div className="text-sm">
        <span className="mb-1.5 block font-medium text-text">Image <span className="font-normal text-muted">(optional)</span></span>
        <ImageDropzone file={file} current={current} onFile={setFile} onRemove={() => { setFile(null); setRemoveImage(!!start.image_file) }} />
      </div>
      <div className="space-y-2 text-sm">
        <span className="block font-medium text-text">Send to</span>
        <Segmented options={TARGETS} value={f.target} onChange={(target) => setF({ ...f, target })} />
        {f.target === 'chosen' && (orgs.data ? (
          <fieldset className="max-h-40 space-y-1 overflow-y-auto rounded-lg border border-line p-3">
            <legend className="px-1 text-xs text-muted">Tick the organizations that get it</legend>
            {orgs.data.filter((o) => o.status !== 'inactive').map((o) => (
              <label key={o.id} className="flex items-center gap-2">
                <input type="checkbox" checked={f.org_ids.includes(o.id)} onChange={(e) => setF({ ...f, org_ids: e.target.checked ? [...f.org_ids, o.id] : f.org_ids.filter((x) => x !== o.id) })} />{o.name}
              </label>
            ))}
          </fieldset>
        ) : <Loading />)}
      </div>
      <Field label="Button to a page (optional)">
        <Select value={f.link} onChange={(e) => setF({ ...f, link: e.target.value })} className="max-w-xs">
          <option value="">No button</option>
          {LINKS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </Select>
      </Field>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={schedule} onChange={(e) => setSchedule(e.target.checked)} />Schedule for later</label>
      {schedule && <Field label="Publish at"><Input type="datetime-local" min={new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 16)} value={f.publish_at} onChange={(e) => setF({ ...f, publish_at: e.target.value })} className="max-w-xs" /></Field>}
      <ErrorText>{error}</ErrorText>
      <div className="flex flex-wrap gap-2">
        <Button type="button" kind="ghost" onClick={() => setPreview(true)}><Eye className="size-4" />Preview</Button>
        <Button type="button" kind="ghost" busy={busy} onClick={() => submit('draft')}>Save draft</Button>
        <Button kind="gold" busy={busy}>{schedule ? 'Schedule' : editing?.status === 'published' ? 'Save changes' : 'Publish'}</Button>
        {onCancel && <Button type="button" kind="ghost" data-dismiss onClick={onCancel}>Cancel</Button>}
      </div>
      <Modal open={preview} onClose={() => setPreview(false)} title="Preview" wide>
        <Card className="overflow-hidden border-l-4 border-l-gold">
          {(file || current) && <img src={file ? URL.createObjectURL(file) : current} alt="Selected image" className="aspect-[930/480] w-full object-cover" />}
          <div className="p-4">
            <div className="font-mono text-xs text-muted">{fmtDate(new Date().toISOString().slice(0, 10))} · you</div>
            <h3 className="font-bold text-navy">{f.title || 'Title'}</h3>
            <AnnouncementBody a={{ format: 'html', body: f.body }} className="mt-1" />
          </div>
        </Card>
      </Modal>
    </form>
  )
}
