import { useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, ArrowUpRight, Plus, Trash2 } from 'lucide-react'
import { api, fmtDate, useApi, useAuth, useFormGuard, ask } from '../lib.js'
import { Button, Card, PageHead, Empty, Loading, Field, Input, Select, ErrorText, useAction } from '../ui.jsx'
import { RichTextEditor } from './RichTextEditor.jsx'
import { SECTIONS, WIDGETS, findSection } from '../help/articles.js'

// Admin > Help center: every article by topic, with who changed it last.
export function HelpList() {
  const { can } = useAuth()
  const { data } = useApi('/admin/help')
  return (
    <>
      <PageHead title="Help center" sub="Articles on the public help center. Staff with the help center permission can add, edit and delete them; every change goes to the admin log.">
        {can('act.help_edit') && <Link to="/admin/help/new"><Button><Plus className="size-4" />New article</Button></Link>}
      </PageHead>
      {!data ? <Loading /> : !data.length ? <Empty>No articles yet.</Empty> : (
        <div className="space-y-6">
          {SECTIONS.map((s) => {
            const rows = data.filter((a) => a.section === s.slug)
            return rows.length > 0 && (
              <section key={s.slug}>
                <h2 className="mb-2 text-sm font-semibold text-navy">{s.title}</h2>
                <Card className="divide-y divide-line">
                  {rows.map((a) => (
                    <Link key={a.id} to={`/admin/help/${a.id}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm hover:bg-canvas">
                      <span className="font-medium text-text">{a.title}</span>
                      <span className="text-xs text-muted">{a.updated_by && `${a.updated_by} · `}{fmtDate(a.updated_at, true)}</span>
                    </Link>
                  ))}
                </Card>
              </section>
            )
          })}
        </div>
      )}
    </>
  )
}

// New article (id "new") or edit one. Staff without the edit permission see it read-only.
export function HelpEditor() {
  const { id } = useParams(), isNew = id === 'new'
  const { can } = useAuth(), edit = can('act.help_edit')
  const { data, reload } = useApi(isNew ? null : `/admin/help/${id}`)
  const all = useApi('/admin/help').data || []
  const go = useNavigate()
  const { busy, error, run } = useAction()
  const [f, setF] = useState(null)
  const box = useRef(null), guard = useFormGuard(box)
  const a = f || (isNew ? { section: SECTIONS[0].slug, title: '', slug: '', body: '', widget: '', position: 0 } : data && { ...data, widget: data.widget || '' })
  if (!a) return <Loading />
  const set = (k) => (e) => setF({ ...a, [k]: e?.target ? e.target.value : e })
  const save = () => run(async () => {
    const r = await api(isNew ? '/admin/help' : `/admin/help/${id}`, { method: isNew ? 'POST' : 'PUT', body: a })
    guard.saved()
    if (isNew) go(`/admin/help/${r.id}`, { replace: true }); else reload()
    setF(null)
  })
  const remove = () => ask(`Delete "${a.title}"? Links to it will show "Page not found".`).then((ok) => ok && run(async () => { await api(`/admin/help/${id}`, { method: 'DELETE' }); go('/admin/help') }))
  const live = !isNew && `/help/${data.section}/${data.slug}`
  return (
    <>
      <Link to="/admin/help" className="mb-4 inline-flex items-center gap-1 text-sm text-muted hover:text-navy"><ArrowLeft className="size-4" />All articles</Link>
      <PageHead title={isNew ? 'New article' : a.title || 'Untitled'} sub={live && <>Live at <a href={live} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 font-medium text-navy underline">{live}<ArrowUpRight className="size-3.5" /></a></>} />
      <fieldset ref={box} disabled={!edit} className="grid gap-6 lg:grid-cols-[1fr_260px]">
        <div className="space-y-4">
          <Field label="Title"><Input value={a.title} onChange={set('title')} maxLength={160} placeholder="A question people ask, like How do I reset my password?" /></Field>
          <div className="text-sm">
            <span className="mb-1.5 block font-medium text-text">Article</span>
            <RichTextEditor article value={a.body} onChange={set('body')} label="Article" placeholder="Write the answer first, then the details." />
          </div>
        </div>
        <Card className="h-fit space-y-4 p-4">
          <Field label="Topic"><Select value={a.section} onChange={set('section')}>{SECTIONS.map((s) => <option key={s.slug} value={s.slug}>{s.title}</option>)}</Select></Field>
          <Field label="Link name" hint={`/help/${a.section}/${a.slug || 'from-the-title'}`}><Input value={a.slug} onChange={set('slug')} placeholder="Made from the title" /></Field>
          <Field label="Order in topic"><Input type="number" min="0" value={a.position} onChange={set('position')} /></Field>
          <Field label="Live block after the text"><Select value={a.widget} onChange={set('widget')}>{WIDGETS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
          {/* live blocks show data kept elsewhere, so point to where it is edited */}
          {a.widget === 'requirements' && <div className="space-y-1 rounded-lg bg-canvas p-3 text-xs text-muted">
            <p>Shows OSA's live lists. Edit them in Settings:</p>
            <Link to="/admin/settings?tab=checklists" className="flex items-center gap-1 font-semibold text-navy hover:text-gold">Documents to give OSA<ArrowUpRight className="size-3.5" /></Link>
            <Link to="/admin/settings?tab=templates" className="flex items-center gap-1 font-semibold text-navy hover:text-gold">Forms and templates<ArrowUpRight className="size-3.5" /></Link>
          </div>}
          {a.widget === 'map' && <p className="rounded-lg bg-canvas p-3 text-xs text-muted">Shows the USTP Cagayan de Oro campus map with a directions button.</p>}
          {a.widget === 'paths' && <p className="rounded-lg bg-canvas p-3 text-xs text-muted">Shows the three ways to get an account (organization, member, OSA staff).</p>}
          <fieldset className="text-sm">
            <legend className="mb-1.5 font-medium text-text">Related articles</legend>
            <p className="mb-2 text-xs text-muted">Pick up to 4. None picked shows one article from each other topic.</p>
            <div className="max-h-56 space-y-1 overflow-y-auto rounded-lg border border-line p-2">
              {all.filter((x) => String(x.id) !== String(id)).map((x) => {
                const ids = String(a.related || '').split(',').filter(Boolean), on = ids.includes(String(x.id))
                return (
                  <label key={x.id} className="flex items-start gap-2 rounded px-1 py-1 text-xs hover:bg-canvas">
                    <input type="checkbox" className="mt-0.5" checked={on} disabled={!on && ids.length >= 4}
                      onChange={() => set('related')((on ? ids.filter((i) => i !== String(x.id)) : [...ids, String(x.id)]).join(','))} />
                    <span>{x.title}<span className="block text-muted">{findSection(x.section)?.title}</span></span>
                  </label>
                )
              })}
            </div>
          </fieldset>
          <ErrorText>{error}</ErrorText>
          {edit && <div className="flex flex-wrap gap-2">
            <Button busy={busy} onClick={save}>{isNew ? 'Publish' : 'Save changes'}</Button>
            {!isNew && <Button kind="ghost" onClick={remove}><Trash2 className="size-4" />Delete</Button>}
          </div>}
          {!isNew && <p className="text-xs text-muted">Last changed {data.updated_by && `by ${data.updated_by} `}on {fmtDate(data.updated_at, true)} in {findSection(data.section)?.title}.</p>}
        </Card>
      </fieldset>
    </>
  )
}
