import { createPortal } from 'react-dom'
import { isValidElement, useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { motion, AnimatePresence, Reorder, useDragControls } from 'motion/react'
import { ImagePlus, X, MoreHorizontal, Share2, Link2, Facebook, Repeat2, Pin, Pencil, Trash2, EyeOff, Eye, MessageCircle, ChevronLeft, ChevronRight, CalendarDays, Send, ShieldAlert, Flag, Clock, ShieldCheck, ChevronDown, Check, UserMinus, ArrowUp, ArrowDown, Images, GripVertical } from 'lucide-react'
import { FollowButton, useFollowing, setFollow } from './components/FollowButton.jsx'
import { ReportModal, ReasonField } from './components/Moderation.jsx'
import { api, useApi, useAuth, media, fmtDate, useUnsaved, ask } from './lib.js'
import { fileProblem, acceptOf, MEDIA_KINDS, isVideo } from '../shared/files.js'
import { cx, Avatar, Button, Modal, Textarea, ErrorText, Loading, Empty, useAction, listItem, PostSkeleton, Select, Segmented } from './ui.jsx'

// Facebook-style organization posts: text, photos, an optional event tag, reactions and comments.
// The same card is used on the public org page, the landing strip and both dashboards; what a viewer
// can do comes from the server (post.can, comment.can_delete).

export const REACTIONS = [['like', '👍', 'Like'], ['love', '❤️', 'Love'], ['congrats', '🎉', 'Congrats'], ['clap', '👏', 'Applause'], ['wow', '😮', 'Wow']]
const EMOJI = Object.fromEntries(REACTIONS.map(([k, e]) => [k, e]))
const LABEL = Object.fromEntries(REACTIONS.map(([k, , l]) => [k, l]))
// w: 480 | 960 | 1600 asks for a smaller copy of a photo (videos ignore it); no w = the original
const photoUrl = (name, w) => `/api/posts/photo/${name}${w && !isVideo(name) ? `?w=${w}` : ''}`
// A post photo or video. Videos in the feed play muted on a loop like a moving photo; the viewer adds sound and controls.
// onSize(width, height) once the size is known.
// fill: for a video, also paint its current frame, tiny and blurred, behind it (a canvas copy, so the video downloads once);
// photos get the same look from a separate `still` <Media> backdrop.
export function Media({ src, alt = '', onSize, controls, loading, still, fill, ...rest }) {
  const ref = useRef(null), canvas = useRef(null)
  useEffect(() => {
    const v = ref.current, c = canvas.current
    if (!v || !c) return
    let id
    const draw = () => { if (v.readyState >= 2) c.getContext('2d').drawImage(v, 0, 0, c.width, c.height); id = requestAnimationFrame(draw) }
    draw()
    return () => cancelAnimationFrame(id)
  }, [src, fill])
  // feed videos play only while at least half on screen, and pause when scrolled away (the viewer's player is left to its controls)
  useEffect(() => {
    const v = ref.current
    if (!v || controls) return
    v.muted = true // React does not set `muted` before playback starts, so the browser would block play()
    const io = new IntersectionObserver(([e]) => (e.isIntersecting ? v.play().catch(() => {}) : v.pause()), { threshold: 0.5 })
    io.observe(v)
    return () => io.disconnect()
  }, [src, controls])
  if (still && isVideo(src)) return null // a blurred backdrop: skip it for videos rather than download the video twice
  return isVideo(src)
    ? <>{fill && <canvas ref={canvas} width={32} height={18} aria-hidden className="absolute -inset-16 h-[calc(100%+8rem)] w-[calc(100%+8rem)] max-w-none blur-2xl" />}<video ref={ref} src={src} aria-label={alt || undefined} aria-hidden={alt ? undefined : true} muted={!controls} controls={controls} autoPlay={controls} loop playsInline preload={loading === 'lazy' ? 'none' : 'metadata'}
        onLoadedMetadata={onSize && ((e) => onSize(e.target.videoWidth, e.target.videoHeight))} {...rest} /></>
    : <img src={src} alt={alt} loading={loading} decoding="async" aria-hidden={alt ? undefined : true} onLoad={onSize && ((e) => onSize(e.target.naturalWidth, e.target.naturalHeight))} {...rest} />
}
const pageOf = (p) => (p.org_id ? `/orgs/${p.org_id}` : '/feed?org=osa')

// "Just now", "5m", "3h", "2d", then the date
export function relTime(s) {
  const mins = Math.floor((Date.now() - new Date(String(s).replace(' ', 'T'))) / 6e4)
  if (mins < 1) return 'Just now'
  if (mins < 60) return `${mins}m`
  if (mins < 1440) return `${Math.floor(mins / 60)}h`
  if (mins < 10080) return `${Math.floor(mins / 1440)}d`
  return fmtDate(s)
}

// Plain text with clickable http(s) links
function Linkify({ text }) {
  return String(text).split(/(https?:\/\/[^\s]+)/g).map((part, i) =>
    i % 2 ? <a key={i} href={part} target="_blank" rel="noreferrer" className="break-all font-medium text-navy underline underline-offset-2">{part}</a> : part)
}

export function OrgBadge({ logo, name, size = 'size-10' }) {
  return logo
    ? <img loading="lazy" decoding="async" src={media(logo)} alt={name} className={cx(size, 'shrink-0 rounded-full border border-line bg-white object-cover')} />
    : <span className={cx(size, 'flex shrink-0 items-center justify-center rounded-full bg-gold font-display text-xs font-bold text-ink')}>{(name || 'OSA').replace(/[^A-Z0-9]/g, '').slice(0, 3) || 'OSA'}</span>
}

// ---------- feed ----------
// `query`: what /api/posts gets (e.g. "org=1"). `compose`: show the composer (org dashboard).
// Pages of 20, loading the next page as the end of the list scrolls into view.
export function PostFeed({ query = '', compose, empty = 'No posts yet.' }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [more, setMore] = useState(false)
  const [busy, setBusy] = useState(false)
  const end = useRef(null)
  const get = useCallback((extra) => api(`/posts?${query}${query ? '&' : ''}${extra}`), [query])
  const load = useCallback((n = 20) => get(`limit=${n}`).then((d) => { setData(d); setMore(d.length === n); setError('') }, (e) => setError(e.message)), [get])
  useEffect(() => { setData(null); load() }, [load])
  // ponytail: after a reaction or comment the loaded posts are fetched again, up to 50; deeper pages fold back to 50.
  const reload = () => load(Math.min(Math.max(20, data?.length || 0), 50))
  const next = async () => {
    if (busy || !more || !data?.length) return
    setBusy(true)
    try { const d = await get(`limit=20&before=${data.at(-1).id}`); setData((cur) => [...cur, ...d]); setMore(d.length === 20) } catch (e) { setError(e.message) } finally { setBusy(false) }
  }
  useEffect(() => {
    const io = new IntersectionObserver(([e]) => e.isIntersecting && next(), { rootMargin: '400px' })
    if (end.current) io.observe(end.current)
    return () => io.disconnect()
  })
  // jump to #post-<id> from a notification or the landing strip once the feed is in
  useEffect(() => { if (data && location.hash.startsWith('#post-')) document.querySelector(location.hash)?.scrollIntoView({ block: 'start' }) }, [!!data])
  return (
    <div className="space-y-4">
      {compose && <Composer onDone={reload} />}
      {error && <ErrorText>{error}</ErrorText>}
      {!data ? !error && <PostSkeleton /> : data.length ? data.map((p, i) => (
        <motion.div key={p.id} {...listItem(i % 20)}><PostCard post={p} onChange={reload} /></motion.div>
      )) : <Empty>{empty}</Empty>}
      {more && <div ref={end} className="flex justify-center py-4"><Button kind="ghost" busy={busy} onClick={next}>Load more posts</Button></div>}
      {data?.length > 0 && !more && <p className="py-4 text-center text-xs text-muted">You're all caught up.</p>}
    </div>
  )
}

// ---------- composer ----------
// Facebook-style: the feed shows a one-line "What's new" bar; clicking it (or Photos) opens "Create post" in a window
// OSA staff post as the Office of Student Affairs; members as their organization
const poster = (user) => user.kind === 'admin' ? { name: 'Office of Student Affairs', short: 'OSA' } : { name: user.org_name, short: user.org_name, logo: user.org_logo }

function Composer({ onDone }) {
  const { user } = useAuth(), me = poster(user)
  const [open, setOpen] = useState(null) // null closed, 'text' or 'photos' (opens the photo picker first)
  return (
    <div className="rounded-2xl border border-line bg-white p-4">
      <div className="flex items-center gap-3">
        <OrgBadge logo={me.logo} name={me.short} />
        <button type="button" onClick={() => setOpen('text')} className="flex-1 rounded-full bg-canvas px-4 py-2.5 text-left text-[15px] text-muted hover:bg-surface-2">What's new with {me.name}?</button>
      </div>
      <div className="mt-3 flex gap-2 border-t border-line pt-3 sm:pl-[52px]">
        <button type="button" onClick={() => setOpen('photos')} className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-muted hover:bg-surface-2 hover:text-text"><ImagePlus className="size-4 text-emerald-600" />Photos</button>
        {user.kind === 'member' && <button type="button" onClick={() => setOpen('text')} className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-muted hover:bg-surface-2 hover:text-text"><CalendarDays className="size-4 text-gold" />Activity</button>}
      </div>
      <Modal open={!!open} onClose={() => setOpen(null)} title="Create post" sheet
        discard={{ title: 'Discard post?', body: "You'll lose this post's text and photos.", cancel: 'Keep editing' }}>
        <ComposerForm photosFirst={open === 'photos'} onDone={() => { setOpen(null); onDone() }} />
      </Modal>
    </div>
  )
}

function ComposerForm({ onDone, photosFirst }) {
  const { user } = useAuth()
  const [body, setBody] = useState('')
  const [photos, setPhotos] = useState([]) // { f, src, caption }
  const [layout, setLayout] = useState('auto')
  const [details, setDetails] = useState(false)
  const [activity, setActivity] = useState('')
  useUnsaved(!!(body.trim() || photos.length))
  const pick = useRef(null)
  const { busy, error, setError, run } = useAction()
  const me = poster(user)
  const acts = useApi(user.kind === 'member' ? '/org/activities' : null).data?.list?.filter((a) => a.status === 'approved') || []
  const urls = useRef(new Set())
  useEffect(() => () => urls.current.forEach((u) => URL.revokeObjectURL(u)), [])
  useEffect(() => { if (photosFirst) pick.current.click() }, [])
  // copy the files now: the picker clears its FileList right after, before React runs the state update
  const add = (list) => {
    const bad = [...list].map((f) => fileProblem(f, MEDIA_KINDS)).filter(Boolean)
    setError(bad.length ? bad[0] + (bad.length > 1 ? ` (${bad.length - 1} more skipped)` : '') : photos.length + list.length > 10 ? 'Up to 10 photos per post.' : '')
    const added = [...list].filter((f) => !fileProblem(f, MEDIA_KINDS)).map((f) => {
      // a blob URL has no file name, so a video preview gets a '#.mp4' fragment for isVideo (the fragment does not change what loads)
      const url = URL.createObjectURL(f); urls.current.add(url); return { f, src: f.type.startsWith('video/') ? `${url}#.mp4` : url, caption: '' }
    })
    setPhotos((cur) => [...cur, ...added].slice(0, 10))
  }
  const submit = () => run(async () => {
    const form = new FormData()
    form.append('body', body)
    if (activity) form.append('activity_id', activity)
    photos.forEach((p) => form.append('photos', p.f))
    form.append('layout', layout)
    form.append('captions', JSON.stringify(photos.map((p) => p.caption)))
    await api('/posts', { method: 'POST', form })
    setBody(''); setPhotos([]); setLayout('auto'); setDetails(false); setActivity(''); onDone()
  })
  return (
    <div className="px-4 pt-4">
      <div className="flex gap-3">
        <OrgBadge logo={me.logo} name={me.short} />
        <textarea autoFocus={!photosFirst} value={body} onChange={(e) => setBody(e.target.value)} maxLength={5000} rows={Math.min(12, Math.max(4, body.split('\n').length + 1))}
          placeholder={`What's new with ${me.name}?`} aria-label="Post text"
          className="w-full resize-none rounded-xl bg-canvas px-4 py-3 text-[15px] text-text placeholder:text-muted" style={{ outline: 'none' }}
          onPaste={(e) => e.clipboardData.files.length && add(e.clipboardData.files)} />
      </div>
      {photos.length > 0 && (
        <div className="mt-3 sm:pl-[52px]">
          <PhotoSetup photos={photos} setPhotos={setPhotos} layout={layout} setLayout={setLayout} details={details} setDetails={setDetails} removable onAdd={photos.length < 10 ? () => pick.current.click() : null} />
        </div>
      )}
      <div className="sticky bottom-0 -mx-4 mt-3 flex flex-wrap items-center gap-2 border-t border-line bg-white px-4 py-3">
        {/* the unsaved-changes check reads fields; this one counts the photos so photos alone also ask before closing */}
        <input hidden readOnly data-initial="" value={photos.map((p) => p.src).join()} aria-hidden="true" tabIndex={-1} />
        <input ref={pick} type="file" accept={acceptOf(MEDIA_KINDS)} multiple hidden onChange={(e) => { add(e.target.files); e.target.value = '' }} />
        <button onClick={() => pick.current.click()} disabled={photos.length >= 10} className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-muted hover:bg-surface-2 hover:text-text disabled:opacity-50">
          <ImagePlus className="size-4 text-emerald-600" />Photos{photos.length > 0 && ` (${photos.length}/10)`}
        </button>
        {acts.length > 0 && (
          <Menu left floating label="Tag an activity" title="Tag an approved activity"
            trigger={<span className={cx('inline-flex max-w-60 items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium hover:bg-surface-2', activity ? 'text-text' : 'text-muted')}>
              <CalendarDays className="size-4 shrink-0 text-gold" /><span className="truncate">{acts.find((a) => a.id === activity)?.title || 'Activity'}</span><ChevronDown className="size-4 shrink-0" />
            </span>}
            items={[
              activity && [X, 'No activity', () => setActivity('')],
              ...acts.map((a) => [CalendarDays, a.title, () => setActivity(a.id), false, a.id === activity]),
            ].filter(Boolean)} />
        )}
        <Button kind="gold" className="ml-auto" busy={busy} disabled={!body.trim() && !photos.length} onClick={submit}>Post</Button>
      </div>
      <ErrorText>{error}</ErrorText>
    </div>
  )
}

// Photo part of the composer and of "Edit post": the live collage, Facebook's layout presets, and per-photo
// captions and order behind "Edit photos". photos: [{ src, caption, ... }]; clicking a tile opens that photo's caption.
const LAYOUTS = [['auto', 'Auto'], ['top', 'Feature top'], ['left', 'Feature left'], ['grid', 'Even grid']]
// One caption row; drag it by the grip (the arrows still work for keyboard users)
function PhotoRow({ p, i, rowRef, children }) {
  const drag = useDragControls()
  return (
    <Reorder.Item as="li" value={p} dragListener={false} dragControls={drag} ref={rowRef} className="flex gap-3 rounded-xl border border-line bg-white p-2"
      whileDrag={{ scale: 1.02, boxShadow: '0 12px 24px rgb(0 0 0 / 0.15)' }}>
      <button type="button" onPointerDown={(e) => drag.start(e)} aria-label={`Drag photo ${i + 1} to reorder`} title="Drag to reorder"
        className="-mr-1 flex shrink-0 cursor-grab touch-none items-center rounded-lg px-0.5 text-muted hover:bg-surface-2 active:cursor-grabbing"><GripVertical className="size-4" /></button>
      {children}
    </Reorder.Item>
  )
}

// Facebook-style buttons on the preview: "Add photos" (onAdd) and an X that clears them all (removable)
function PhotoSetup({ photos, setPhotos, layout, setLayout, details, setDetails, removable, onAdd }) {
  const rows = useRef([])
  const set = (i, patch) => setPhotos(photos.map((p, j) => j === i ? { ...p, ...patch } : p))
  const move = (i, d) => { const a = [...photos]; [a[i], a[i + d]] = [a[i + d], a[i]]; setPhotos(a) }
  const open = (i) => { setDetails(true); setTimeout(() => rows.current[i]?.querySelector('textarea')?.focus()) }
  return (
    <div className="space-y-3">
      <div className="relative overflow-hidden rounded-xl border border-line [&>div]:mt-0 [&>div]:border-0">
        <PhotoGrid photos={photos.map((p) => p.src)} layout={layout} onOpen={open} raw />
        {onAdd && <button type="button" onClick={onAdd} className="absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-lg bg-white px-3 py-1.5 text-sm font-semibold text-text shadow-md hover:bg-surface-2"><ImagePlus className="size-4" />Add photos</button>}
        {removable && <button type="button" onClick={() => setPhotos([])} aria-label="Remove all photos" className="absolute right-3 top-3 rounded-full bg-white p-1.5 text-text shadow-md hover:bg-surface-2"><X className="size-4" /></button>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {photos.length > 1 && <Segmented value={layout} onChange={setLayout} options={LAYOUTS} />}
        <button type="button" onClick={() => setDetails(!details)} className="ml-auto inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium text-muted hover:bg-surface-2 hover:text-text">
          <Images className="size-4" />{details ? 'Done editing photos' : 'Edit photos'}
        </button>
      </div>
      {details && (
        <Reorder.Group as="ol" axis="y" values={photos} onReorder={setPhotos} className="space-y-2">
          {photos.map((p, i) => (
            <PhotoRow key={p.src} p={p} i={i} rowRef={(el) => (rows.current[i] = el)}>
                <Media src={p.src} alt={`Photo ${i + 1}`} className="size-20 shrink-0 rounded-lg object-cover" />
                <textarea value={p.caption} onChange={(e) => set(i, { caption: e.target.value })} maxLength={500} rows={3} aria-label={`Caption for photo ${i + 1}`}
                  placeholder="Add a caption for this photo (shows when it is opened)" className="min-w-0 flex-1 resize-none rounded-lg bg-canvas px-3 py-2 text-sm text-text placeholder:text-muted" />
                <div className="flex shrink-0 flex-col gap-1">
                  <button type="button" disabled={!i} onClick={() => move(i, -1)} aria-label="Move earlier" className="rounded-lg p-1.5 text-muted hover:bg-surface-2 disabled:opacity-30"><ArrowUp className="size-4" /></button>
                  <button type="button" disabled={i === photos.length - 1} onClick={() => move(i, 1)} aria-label="Move later" className="rounded-lg p-1.5 text-muted hover:bg-surface-2 disabled:opacity-30"><ArrowDown className="size-4" /></button>
                  {removable && <button type="button" onClick={() => setPhotos(photos.filter((_, j) => j !== i))} aria-label="Remove photo" className="rounded-lg p-1.5 text-muted hover:bg-surface-2 hover:text-rose-600"><X className="size-4" /></button>}
                </div>
            </PhotoRow>
          ))}
        </Reorder.Group>
      )}
    </div>
  )
}

// ---------- post card ----------
// inModal: the same card inside the post window (Facebook "<page>'s post"), with every comment and a sort
export function PostCard({ post: p, onChange, inModal }) {
  const [open, setOpen] = useState(false)
  const following = useFollowing().has(p.org_id)
  const [more, setMore] = useState(false)
  const [viewer, setViewer] = useState(null) // photo index in the full-screen viewer
  const [editing, setEditing] = useState(false)
  const [hiding, setHiding] = useState(false)
  const [reporting, setReporting] = useState(false)
  const commentBox = useRef(null), sideBox = useRef(null)
  const { error, run } = useAction()
  const act = (fn) => run(async () => { await fn(); onChange() })
  const long = p.body.length > 320 && !more
  return (
    <article id={inModal ? undefined : `post-${p.id}`} className={cx('scroll-mt-24 bg-white', !inModal && 'rounded-2xl border', p.hidden_reason ? 'border-rose-200' : 'border-line')}>
      {p.hidden_reason && (
        <div className="flex items-start gap-2 rounded-t-2xl border-b border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700">
          <ShieldAlert className="mt-0.5 size-4 shrink-0" /><span><b>Hidden by OSA</b> ({p.hidden_by}): {p.hidden_reason}. Only your organization and OSA can see it.</span>
        </div>
      )}
      {!p.hidden_reason && p.held ? (
        <div className="flex items-start gap-2 rounded-t-2xl border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
          <Clock className="mt-0.5 size-4 shrink-0" /><span><b>Waiting for OSA review.</b> Only your organization and OSA can see this post until then.</span>
        </div>
      ) : null}
      <header className="flex items-start gap-3 px-4 pt-4">
        <Link to={pageOf(p)}><OrgBadge logo={p.logo_file} name={p.acronym || p.org_name} /></Link>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1"><Link to={pageOf(p)} className="font-semibold text-text hover:underline">{p.org_name}</Link>{p.org_id ? <FollowButton orgId={p.org_id} subtle /> : <OsaBadge />}</div>
          <div className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted">
            <span>{p.author_name}</span>·<button type="button" onClick={() => !inModal && setOpen(true)} className={cx(!inModal && 'hover:underline')}><time title={fmtDate(p.created_at, true)}>{relTime(p.created_at)}</time></button>
            {p.edited_at && <span title={fmtDate(p.edited_at, true)}>· Edited</span>}
            {p.pinned ? <span className="inline-flex items-center gap-1 font-medium text-gold">· <Pin className="size-3" />Pinned</span> : null}
          </div>
        </div>
        {(p.can.edit || p.can.moderate || p.can.report || following) && (
          <Menu items={[
            p.can.edit && [Pencil, 'Edit post', () => setEditing(true)],
            p.can.edit && p.hidden_reason && [EyeOff, 'Hide from our feed', () => ask('Hide this removed post from your feed? It stays on your Moderation page and record, and you can still appeal.').then((ok) => ok && act(() => api(`/posts/${p.id}`, { method: 'PUT', body: { dismissed: true } })))],
            p.can.edit && !p.hidden_reason && [Pin, p.pinned ? 'Unpin from page' : 'Pin to top of page', () => act(() => api(`/posts/${p.id}`, { method: 'PUT', body: { pinned: !p.pinned } }))],
            p.can.edit && [Trash2, 'Delete post', () => ask('Delete this post with its photos, reactions and comments?').then((ok) => ok && act(() => api(`/posts/${p.id}`, { method: 'DELETE' }))), true],
            p.can.moderate && (p.hidden_reason
              ? [Eye, 'Restore post', () => act(() => api(`/posts/${p.id}/hide`, { method: 'POST', body: { restore: true } }))]
              : [EyeOff, 'Hide post (rule violation)', () => setHiding(true), true]),
            following && [UserMinus, `Unfollow ${p.acronym || p.org_name}`, () => setFollow(p.org_id, false)],
            p.can.report && [Flag, 'Report post', () => setReporting(true), true],
          ].filter(Boolean)} />
        )}
        {reporting && <ReportModal post={p} onClose={() => setReporting(false)} />}
      </header>

      {p.body && (
        <div className="whitespace-pre-line break-words px-4 pt-3 text-[15px] leading-relaxed text-text">
          <Linkify text={long ? p.body.slice(0, 300).trimEnd() + '…' : p.body} />
          {long && <button onClick={() => setMore(true)} className="ml-1 font-semibold text-muted hover:underline">See more</button>}
        </div>
      )}
      {p.activity_title && (
        <div className="px-4 pt-2 text-sm text-muted">
          <CalendarDays className="mr-1 inline size-4 text-gold" />at {p.activity_public ? <Link to={`/events/${p.activity_id}`} className="font-medium text-text hover:underline">{p.activity_title}</Link> : <span className="font-medium text-text">{p.activity_title}</span>}
        </div>
      )}
      {p.shared && <SharedPost s={p.shared} />}
      {p.photos.length > 0 && <PhotoGrid photos={p.photos} layout={p.layout} onOpen={setViewer} />}

      <Reactions post={p} onComment={() => commentBox.current?.focus()} onOpen={inModal ? () => commentBox.current?.focus() : () => setOpen(true)} act={act} />
      <Comments post={p} act={act} inputRef={commentBox} full={inModal} onOpen={() => setOpen(true)} />
      <ErrorText>{error && <span className="block px-4 pb-3">{error}</span>}</ErrorText>

      <Viewer photos={p.photos} index={viewer} onIndex={setViewer} title={`${p.org_name}'s photo`} head={viewer !== null && (
        <div className="pb-3">
          <div className="flex items-start gap-3 px-4 pt-3">
            <OrgBadge logo={p.logo_file} name={p.acronym || p.org_name} />
            <div className="min-w-0">
              <div className="font-semibold text-text">{p.org_name}</div>
              <div className="text-xs text-muted">{p.author_name} · <time title={fmtDate(p.created_at, true)}>{relTime(p.created_at)}</time></div>
            </div>
          </div>
          {(p.captions?.[viewer] || p.body) && <p className="whitespace-pre-line break-words px-4 pt-2 text-[15px] leading-relaxed text-text"><Linkify text={p.captions?.[viewer] || p.body} /></p>}
        </div>
      )} side={viewer !== null && (
        <div>
          <Reactions post={p} photo={p.photos.length > 1 ? p.photos[viewer] : undefined} onComment={() => sideBox.current?.focus()} onOpen={() => sideBox.current?.focus()} act={act} />
          <Comments post={p} act={act} inputRef={sideBox} full />
        </div>
      )} />
      <EditPost post={p} open={editing} onClose={() => setEditing(false)} onDone={onChange} />
      <HidePost post={p} open={hiding} onClose={() => setHiding(false)} onDone={onChange} />
      {!inModal && <Modal open={open} onClose={() => setOpen(false)} title={`${p.org_name}'s post`} sheet tall><PostCard post={p} onChange={onChange} inModal /></Modal>}
    </article>
  )
}

// Dropdown menu, ⋯ by default. items: [icon (component or element), label, onClick, danger, selected]
// `floating` draws the menu on top of the page, for menus inside a scrolling window (the composer) that would cut it off
// Share a post: copy its link, post it on Facebook, or the phone's own share sheet where the browser has one
function ShareButton({ p, act }) {
  const { user, can } = useAuth()
  const [copied, setCopied] = useState(false), [reposting, setReposting] = useState(false)
  const canRepost = user && !p.hidden_reason && !p.held && !p.shared?.gone && can(user.kind === 'admin' ? 'act.announcements_post' : 'act.posts_write')
  const url = `${location.origin}${pageOf(p)}#post-${p.id}`
  const copy = () => navigator.clipboard.writeText(url).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000) })
  return (<>
    <Menu label="Share post" floating triggerClass="flex w-full items-center justify-center gap-2 rounded-lg py-2 text-sm font-semibold text-muted hover:bg-surface-2"
      trigger={<><Share2 className="size-4" />{copied ? 'Link copied' : 'Share'}</>} items={[
        canRepost && [Repeat2, `Repost to ${poster(user).name}`, () => setReposting(true)],
        [Link2, 'Copy link', copy],
        [Facebook, 'Share to Facebook', () => open(`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`, '_blank', 'noopener,width=600,height=500')],
        navigator.share && [Share2, 'More options…', () => navigator.share({ title: `${p.org_name} on the OSA Portal`, url }).catch(() => {})],
      ].filter(Boolean)} />
    {reposting && <RepostModal p={p} onClose={() => setReposting(false)} onDone={() => { setReposting(false); act(async () => {}) }} />}
  </>)
}

// Repost into your own page with an optional note; a repost of a repost shares the original
function RepostModal({ p, onClose, onDone }) {
  const { user } = useAuth(), me = poster(user)
  const [body, setBody] = useState('')
  const { busy, error, run } = useAction()
  const original = p.shared || p
  const submit = () => run(async () => {
    const form = new FormData(); form.append('body', body); form.append('shared_post_id', original.id)
    await api('/posts', { method: 'POST', form }); onDone()
  })
  return (
    <Modal open onClose={onClose} title="Repost">
      <div className="flex items-center gap-3"><OrgBadge logo={me.logo} name={me.short} /><div className="font-semibold text-text">{me.name}</div></div>
      <Textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={5000} placeholder="Say something about this (optional)" aria-label="Your note" className="mt-3" autoFocus />
      <div className="-mx-4"><SharedPost s={original} /></div>
      <ErrorText>{error}</ErrorText>
      <div className="mt-4 flex justify-end gap-2"><Button kind="ghost" onClick={onClose}>Cancel</Button><Button kind="gold" busy={busy} onClick={submit}><Repeat2 className="size-4" />Repost</Button></div>
    </Modal>
  )
}

// The original inside a repost, linking to it on its page
function SharedPost({ s }) {
  const go = useNavigate()
  if (s.gone) return <p className="mx-4 mt-3 rounded-xl border border-line bg-canvas px-4 py-3 text-sm text-muted">This post is no longer available.</p>
  const to = `${pageOf(s)}#post-${s.id}`
  // photos use the original's own grid, so an edit to the original shows here too
  return (
    <div className="mx-4 mt-3 overflow-hidden rounded-xl border border-line">
      {s.photos?.length > 0 && <PhotoGrid photos={s.photos} layout={s.layout} onOpen={() => go(to)} className="border-b" />}
      <Link to={to} className="block p-3 hover:bg-canvas/60">
        <div className="flex items-center gap-2">
          <OrgBadge logo={s.logo_file} name={s.acronym || s.org_name} size="size-8" />
          <div className="min-w-0 text-sm"><span className="font-semibold text-text">{s.org_name}</span>{!s.org_id && <OsaBadge />}
            <div className="text-xs text-muted">{s.author_name} · {relTime(s.created_at)}{s.photos?.length > 1 && ` · ${s.photos.length} photos`}</div></div>
        </div>
        {s.body && <p className="mt-2 line-clamp-4 whitespace-pre-line break-words text-[15px] text-text">{s.body}</p>}
      </Link>
    </div>
  )
}

function Menu({ items, label = 'Post options', trigger, triggerClass, title, left, floating }) {
  const [open, setOpen] = useState(false)
  const [at, setAt] = useState(null)
  const box = useRef(null), pop = useRef(null)
  const toggle = () => {
    if (floating && !open) {
      const r = box.current.getBoundingClientRect(), below = innerHeight - r.bottom > 280
      setAt({ left: Math.max(8, Math.min(r.left, innerWidth - 296)), ...(below ? { top: r.bottom + 4 } : { bottom: innerHeight - r.top + 4 }) })
    }
    setOpen(!open)
  }
  useEffect(() => {
    if (!floating || !open) return
    const close = () => setOpen(false)
    addEventListener('scroll', close, true); addEventListener('resize', close)
    return () => { removeEventListener('scroll', close, true); removeEventListener('resize', close) }
  }, [floating, open])
  useEffect(() => {
    const close = (e) => !box.current?.contains(e.target) && !pop.current?.contains(e.target) && setOpen(false)
    addEventListener('mousedown', close)
    return () => removeEventListener('mousedown', close)
  }, [])
  return (
    <div ref={box} className="relative">
      <button type="button" onClick={toggle} aria-label={label} aria-haspopup="menu" aria-expanded={open} className={triggerClass || (trigger ? 'block rounded-full' : 'rounded-full p-2 text-muted hover:bg-surface-2 hover:text-text')}>{trigger || <MoreHorizontal className="size-5" />}</button>
      {(floating ? (el) => createPortal(el, document.body) : (el) => el)(<AnimatePresence>
        {open && (
          <motion.div ref={pop} role="menu" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} style={floating ? { position: 'fixed', ...at } : undefined}
            className={cx('z-20 w-72 overflow-y-auto rounded-xl border border-line bg-white py-1 shadow-xl shadow-black/20', floating ? 'z-[70] max-h-64' : cx('absolute mt-1 overflow-hidden', left ? 'left-0' : 'right-0'))}>
            {title && <div className="px-4 pb-1 pt-2 text-xs font-semibold text-muted">{title}</div>}
            {items.map(([Icon, label, onClick, danger, selected]) => (
              <button key={label} role="menuitem" onClick={() => { setOpen(false); onClick() }}
                className={cx('flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm hover:bg-surface-2', danger ? 'text-rose-600' : 'text-text')}>
                {isValidElement(Icon) ? Icon : <Icon className="size-4 shrink-0" />}<span className="min-w-0 flex-1 truncate">{label}</span>{selected && <Check className="size-4 shrink-0 text-gold" />}
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>)}
    </div>
  )
}

// Facebook collage presets for 2 to 5 tiles (more photos put "+N" on the fifth). "top" puts the first photo across the top,
// "left" down the left side, "grid" keeps tiles even. "auto" does what Facebook does: top for a wide first photo, left for a tall one.
const GRIDS = {
  top: { 2: ['1fr', '1fr 1fr', '1/1'], 3: ['1fr 1fr', '2fr 1fr', '1/1', [2]], 4: ['repeat(3,1fr)', '2fr 1fr', '1/1', [3]], 5: ['repeat(6,1fr)', '3fr 2fr', '1/1', [3, 3, 2, 2, 2]] },
  left: { 2: ['1fr 1fr', '1fr', '1/1'], 3: ['2fr 1fr', '1fr 1fr', '1/1', [2]], 4: ['2fr 1fr', 'repeat(3,1fr)', '1/1', [3]], 5: ['3fr 2fr', 'repeat(6,1fr)', '1/1', [3, 3, 2, 2, 2]] },
  grid: { 2: ['1fr 1fr', '1fr', '2/1'], 3: ['repeat(3,1fr)', '1fr', '3/1'], 4: ['1fr 1fr', '1fr 1fr', '1/1'], 5: ['repeat(6,1fr)', '1fr 1fr', '6/5', [3, 3, 2, 2, 2]] },
}
export function PhotoGrid({ photos, layout = 'auto', onOpen, raw, className = 'mt-3 border-y' }) {
  const [tall, setTall] = useState(false) // first photo is portrait: decides "auto"
  const n = photos.length, shown = photos.slice(0, 5), k = shown.length
  const kind = layout === 'auto' ? (tall ? 'left' : 'top') : layout
  const [cols, rows, aspect, spans = []] = GRIDS[kind][k] || []
  const tile = (src, i) => (
    <button type="button" key={src + i} onClick={() => onOpen(i)} aria-label={`Open photo ${i + 1} of ${n}`} className="relative overflow-hidden bg-surface-2"
      style={spans[i] ? { [kind === 'left' ? 'gridRow' : 'gridColumn']: `span ${spans[i]}` } : undefined}>
      <Media src={raw ? src : photoUrl(src, 960)} alt="Post photo" loading="lazy" onSize={i ? undefined : (w, h) => setTall(h > w)}
        className="size-full object-cover transition-transform duration-300 hover:scale-[1.02]" />
      {i === 4 && n > 5 && <span className="absolute inset-0 flex items-center justify-center bg-black/55 font-display text-3xl font-semibold text-white">+{n - 5}</span>}
    </button>
  )
  return (
    <div className={cx(className, 'border-line')}>
      {n === 1
        ? <button type="button" onClick={() => onOpen(0)} aria-label="Open photo" className="relative block w-full overflow-hidden bg-black">
            {/* same blurred fill as the photo viewer, so no black bars beside a narrow photo */}
            <Media still src={raw ? photos[0] : photoUrl(photos[0], 480)} loading="lazy" className="absolute -inset-16 h-[calc(100%+8rem)] w-[calc(100%+8rem)] max-w-none object-cover blur-2xl" />
            <Media src={raw ? photos[0] : photoUrl(photos[0], 1600)} alt="Post photo" loading="lazy" fill className="relative mx-auto max-h-[560px] object-contain" /></button>
        : <div className="grid gap-0.5" style={{ gridTemplateColumns: cols, gridTemplateRows: rows, aspectRatio: aspect, gridAutoFlow: kind === 'left' ? 'column' : 'row' }}>{shown.map(tile)}</div>}
    </div>
  )
}

// Full-screen photo viewer: arrows, Esc, click outside to close
// One photo in the same window as the post: the photo on a dark stage with arrows, then (side) the post's header,
// this photo's caption (or the post text when it has none), reactions and comments.
function Viewer({ photos, index, onIndex, head, side, title }) {
  const open = index !== null
  const go = (d) => onIndex((index + d + photos.length) % photos.length)
  useEffect(() => {
    if (!open) return
    const key = (e) => {
      if (document.querySelector('[data-ask]') || e.target.closest?.('input, textarea, [contenteditable=true]')) return // typing a comment
      if (e.key === 'ArrowRight') go(1); if (e.key === 'ArrowLeft') go(-1)
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  })
  return (
    <Modal open={open} onClose={() => onIndex(null)} title={title} sheet tall>
      {open && <div className="flex min-h-full flex-col">
        {head}
        {/* the photo takes whatever height the text and comments leave */}
        <div className="relative flex min-h-[40dvh] flex-1 items-center justify-center overflow-hidden bg-black">
          {/* the same photo, cropped to fill and blurred, covers the space around it instead of black bars;
              it overhangs the frame by more than the blur radius so the blur's faded edge (a dark vignette) is clipped */}
          <Media still key={`bg${index}`} src={photoUrl(photos[index], 480)} className="absolute -inset-16 h-[calc(100%+8rem)] w-[calc(100%+8rem)] max-w-none object-cover blur-2xl" />
          <Media key={index} src={photoUrl(photos[index])} alt="Post photo, enlarged" controls fill className="relative max-h-[65dvh] w-auto max-w-full object-contain" />
          {photos.length > 1 && <>
            <button onClick={() => go(-1)} aria-label="Previous photo" className="absolute left-3 top-1/2 -translate-y-1/2 rounded-full bg-white/90 p-2 text-text shadow hover:bg-white"><ChevronLeft className="size-5" /></button>
            <button onClick={() => go(1)} aria-label="Next photo" className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full bg-white/90 p-2 text-text shadow hover:bg-white"><ChevronRight className="size-5" /></button>
            <span className="absolute left-1/2 top-3 -translate-x-1/2 rounded-full bg-black/60 px-3 py-1 text-xs font-medium text-white">{index + 1} / {photos.length}</span>
          </>}
        </div>
        {side}
      </div>}
    </Modal>
  )
}

// Summary (top 3 reactions + total, comment count) and the React / Comment buttons.
// `photo` (a stored name) switches it to that one photo's own reactions, for the photo window.
// Signed out: the buttons still show and lead to sign in.
function Reactions({ post: p, photo, onComment, onOpen, act }) {
  const [picker, setPicker] = useState(false)
  const timer = useRef(null)
  const { user } = useAuth(), navigate = useNavigate()
  const list = photo ? p.photo_reactions?.[p.photos.indexOf(photo)] || [] : p.reactions
  const mine = list.find((r) => r.mine)?.kind
  const counts = REACTIONS.map(([k]) => [k, list.filter((r) => r.kind === k).length]).filter(([, n]) => n).sort((a, b) => b[1] - a[1])
  const { as } = useSpeakAs()
  const signIn = () => navigate(`/signin?next=${encodeURIComponent(location.pathname)}`)
  const react = (kind) => { setPicker(false); if (!user) return signIn(); act(() => api(photo ? `/posts/${p.id}/photos/${photo}/react` : `/posts/${p.id}/react`, { method: 'POST', body: { kind, as } })) }
  const hover = (on) => { clearTimeout(timer.current); timer.current = setTimeout(() => setPicker(on && !!user), on ? 350 : 250) }
  const who = list.map((r) => `${EMOJI[r.kind]} ${r.name}`).join('\n')
  return (
    <>
      {(counts.length > 0 || p.comments.length > 0) && (
        <div className="flex items-center gap-2 px-4 pt-3 text-sm text-muted">
          {counts.length > 0 && (
            <span className="inline-flex items-center gap-1.5" title={who}>
              <span className="flex -space-x-1">{counts.slice(0, 3).map(([k]) => <span key={k} className="flex size-5 items-center justify-center rounded-full bg-surface-2 text-xs ring-2 ring-white">{EMOJI[k]}</span>)}</span>
              {list.length}
            </span>
          )}
          {p.comments.length > 0 && <button onClick={onOpen} className="ml-auto hover:underline">{p.comments.length} comment{p.comments.length === 1 ? '' : 's'}</button>}
        </div>
      )}
      {(p.can.interact || !user) && (
        <div className="mx-4 mt-2 grid grid-cols-3 border-t border-line pt-1">
          <div className="relative" onMouseEnter={() => hover(true)} onMouseLeave={() => hover(false)}>
            <AnimatePresence>
              {picker && (
                <motion.div role="toolbar" aria-label="Reactions" initial={{ opacity: 0, y: 6, scale: 0.95 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 6 }}
                  className="absolute bottom-full left-0 z-10 mb-1 flex gap-1 rounded-full border border-line bg-white p-1.5 shadow-xl shadow-black/20">
                  {REACTIONS.map(([k, e, l]) => (
                    <motion.button key={k} whileHover={{ scale: 1.3, y: -4 }} onClick={() => react(k)} title={l} aria-label={l}
                      className={cx('flex size-10 items-center justify-center rounded-full text-2xl', mine === k && 'bg-surface-2')}>{e}</motion.button>
                  ))}
                </motion.div>
              )}
            </AnimatePresence>
            {/* click = Like, or take your reaction back; hover (or long focus) opens the picker */}
            <button onClick={() => react(mine ? null : 'like')} onFocus={() => setPicker(!!user)} onKeyDown={(e) => e.key === 'Escape' && setPicker(false)}
              className={cx('flex w-full items-center justify-center gap-2 rounded-lg py-2 text-sm font-semibold hover:bg-surface-2', mine ? 'text-gold' : 'text-muted')}>
              <span className="text-base">{mine ? EMOJI[mine] : '👍'}</span>{mine ? LABEL[mine] : 'Like'}
            </button>
          </div>
          <button onClick={user ? onComment : signIn} className="flex items-center justify-center gap-2 rounded-lg py-2 text-sm font-semibold text-muted hover:bg-surface-2">
            <MessageCircle className="size-4" />Comment
          </button>
          <ShareButton p={p} act={act} />
        </div>
      )}
    </>
  )
}

// Comments with one level of replies. In the feed: the single most relevant thread (most replies, then newest),
// replies folded, and "View all comments" opens the post window. In the window: every thread, sorted by the reader's pick.
const SORTS = [['relevant', 'Most relevant'], ['newest', 'Newest'], ['all', 'All comments']]
function Comments({ post: p, act, inputRef, full, onOpen }) {
  const { user } = useAuth()
  const [sort, setSort] = useState('relevant')
  const [replyTo, setReplyTo] = useState(null)
  const [unfolded, setUnfolded] = useState({}) // threads whose replies are shown
  const replies = (c) => p.comments.filter((r) => r.parent_id === c.id)
  const top = p.comments.filter((c) => !c.parent_id)
  const byNew = (x, y) => new Date(y.created_at) - new Date(x.created_at)
  const sorted = sort === 'all' ? top : [...top].sort(sort === 'newest' ? byNew : (x, y) => replies(y).length - replies(x).length || byNew(x, y))
  const shown = full ? sorted : sorted.slice(0, 1)
  const { as, org } = useSpeakAs()
  const send = (body, parent_id) => act(() => api(`/posts/${p.id}/comments`, { method: 'POST', body: { body, parent_id, as } })).then(() => parent_id && setUnfolded((u) => ({ ...u, [parent_id]: true })))
  if (!p.comments.length && !p.can.interact && user) return <div className="pb-4" />
  return (
    <div className={cx('space-y-3 px-4 pt-3', !full && 'pb-4')}>
      {full && top.length > 1 && <div data-noguard className="w-40"><Select value={sort} onChange={(e) => setSort(e.target.value)} className="border-transparent bg-transparent px-0 py-1 font-semibold" aria-label="Sort comments">{SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></div>}
      {shown.map((c) => {
        const rs = replies(c), open = unfolded[c.id]
        return (
          <div key={c.id}>
            <Comment c={c} act={act} onReply={p.can.interact ? () => { setReplyTo(c.id); setUnfolded((u) => ({ ...u, [c.id]: true })) } : null} />
            <div className="ml-11 mt-2 space-y-2">
              {rs.length > 0 && !open && <button onClick={() => setUnfolded((u) => ({ ...u, [c.id]: true }))} className="text-sm font-semibold text-muted hover:underline">View {rs.length} {rs.length === 1 ? 'reply' : 'replies'}</button>}
              {open && rs.map((r) => <Comment key={r.id} c={r} act={act} small onReply={p.can.interact ? () => setReplyTo(c.id) : null} />)}
              {replyTo === c.id && <CommentInput small autoFocus placeholder={`Reply to ${c.author_name}…`} lead={<AsPicker small />} onSend={(b) => send(b, c.id)} onCancel={() => setReplyTo(null)} />}
            </div>
          </div>
        )
      })}
      {!full && top.length > 1 && <button onClick={onOpen} className="text-sm font-semibold text-muted hover:underline">View all {p.comments.length} comments</button>}
      {(p.can.interact || !user) && <div className={cx(full && 'sticky bottom-0 -mx-4 border-t border-line bg-white px-4 py-3')}>
        {p.can.interact && <CommentInput inputRef={inputRef} lead={<AsPicker />} placeholder={`Comment as ${speakerName(user, org)}…`} onSend={(b) => send(b)} />}
      {/* signed-out visitors see a look-alike box that leads to sign in instead of a working input */}
      {!user && <Link to={`/signin?next=${encodeURIComponent(location.pathname)}`} className="flex items-center justify-between rounded-2xl border border-line bg-canvas py-2 pl-4 pr-3 text-sm text-muted hover:border-gold">Sign in to comment<Send className="size-4" /></Link>}
      </div>}
    </div>
  )
}

// Discord-style tag: only OSA accounts (admins, staff, moderators) ever show it. The label is the office from the staff role (VCSAS, SWDU...).
export const OsaBadge = ({ label = 'OSA' }) => (
  <span title={label === 'OSA' ? 'Verified OSA staff' : `Verified USTP staff: ${label}`} className="ml-1.5 inline-flex translate-y-[-1px] items-center gap-0.5 align-middle text-[10px] font-bold uppercase tracking-wide text-navy">
    <ShieldCheck className="size-3 text-gold" />{label}
  </span>
)

// Who you comment and react as, Facebook-style: your organization page or yourself. Remembered on this device.
// Who a member reacts and comments as: one of their organizations. The same student can belong to several
// (matched by student ID); the server lists the ones where their role may speak as the page. With none, they speak as themselves.
const asStore = { v: +localStorage.getItem('speakAsOrg') || null, subs: new Set(), uid: null, orgs: null }
export function useSpeakAs() {
  const { user } = useAuth()
  const [v, setV] = useState(asStore.v)
  const [orgs, setOrgs] = useState(asStore.uid === user?.id && Array.isArray(asStore.orgs) ? asStore.orgs : null) // asStore.orgs is a Promise while loading
  useEffect(() => { asStore.subs.add(setV); return () => { asStore.subs.delete(setV) } }, [])
  useEffect(() => {
    if (user?.kind !== 'member') return
    if (asStore.uid !== user.id) { asStore.uid = user.id; asStore.orgs = api('/me/speak-as').catch(() => []) }
    Promise.resolve(asStore.orgs).then((o) => { asStore.orgs = o; setOrgs(o) })
  }, [user?.id])
  const set = (id) => { asStore.v = id; localStorage.setItem('speakAsOrg', id); asStore.subs.forEach((f) => f(id)) }
  if (user?.kind === 'admin') return { as: 'org', org: { name: 'Office of Student Affairs', short: 'OSA' }, orgs: [], set }
  const list = orgs || []
  const org = list.find((o) => o.id === v) || list.find((o) => o.id === user?.org_id) || list[0] || null
  return { as: org ? org.id : 'me', org, orgs: list, set }
}
const speakerName = (user, org) => org ? org.name : user.name
const Speaker = ({ user, org, size }) => org
  ? <OrgBadge logo={org.logo_file} name={org.short || org.acronym || org.name} size={size} />
  : <Avatar name={user.name} />

// Avatar next to the comment box; with more than one organization it opens the switch between them
function AsPicker({ small }) {
  const { user } = useAuth()
  const { org, orgs, set } = useSpeakAs()
  const size = small ? 'size-7' : 'size-8'
  if (orgs.length < 2) return <span className="pb-0.5"><Speaker user={user} org={org} size={size} /></span>
  return (
    <Menu left label="Switch which organization you comment and react as" title="Comment and react as"
      trigger={<span className="relative flex pb-0.5"><Speaker user={user} org={org} size={size} /><ChevronDown className="absolute -bottom-0.5 -right-1 size-3.5 rounded-full border border-line bg-white p-px text-text" /></span>}
      items={orgs.map((o) => [<Speaker user={user} org={o} size="size-7" />, o.name, () => set(o.id), false, o.id === org?.id])} />
  )
}

function Comment({ c, act, small, onReply }) {
  const [edit, setEdit] = useState(false)
  const name = c.org_id ? (c.acronym || c.org_name) : 'OSA'
  const person = c.org_id && !c.as_org // a member speaking as themselves
  return (
    <div className="flex gap-2.5">
      {person ? <Avatar name={c.author_name} /> : c.org_id ? <Link to={`/orgs/${c.org_id}`}><OrgBadge logo={c.logo_file} name={name} size={small ? 'size-7' : 'size-8'} /></Link> : <OrgBadge name="OSA" size={small ? 'size-7' : 'size-8'} />}
      <div className="min-w-0 flex-1">
        {edit ? <CommentInput small autoFocus initial={c.body} onSend={(body) => act(() => api(`/comments/${c.id}`, { method: 'PUT', body: { body } })).then(() => setEdit(false))} onCancel={() => setEdit(false)} /> : (
          <div className="inline-block max-w-full rounded-2xl bg-surface-2 px-3.5 py-2">
            <div className="text-[13px] font-semibold text-text">
              {person ? <>{c.author_name} <Link to={`/orgs/${c.org_id}`} className="font-normal text-muted hover:underline">· {name}</Link></>
                : c.org_id ? <><Link to={`/orgs/${c.org_id}`} className="hover:underline">{name}</Link><span className="font-normal text-muted"> · {c.author_name}</span></>
                : <>{c.author_name}<OsaBadge label={c.badge} /></>}
            </div>
            <p className="whitespace-pre-line break-words text-sm text-text"><Linkify text={c.body} /></p>
          </div>
        )}
        <div className="mt-0.5 flex gap-3 px-3 text-xs font-semibold text-muted">
          <time className="font-normal" title={fmtDate(c.created_at, true)}>{relTime(c.created_at)}{c.edited_at && ' · Edited'}</time>
          {onReply && <button onClick={onReply} className="hover:underline">Reply</button>}
          {c.mine && !edit && <button onClick={() => setEdit(true)} className="hover:underline">Edit</button>}
          {c.can_delete && <button onClick={() => ask('Remove this comment?').then((ok) => ok && act(() => api(`/comments/${c.id}`, { method: 'DELETE' })))} className="hover:text-rose-600 hover:underline">Remove</button>}
        </div>
      </div>
    </div>
  )
}

// Enter sends, Shift+Enter adds a line, Esc cancels
function CommentInput({ onSend, onCancel, placeholder = 'Write a comment…', initial = '', small, autoFocus, inputRef, lead }) {
  const [v, setV] = useState(initial)
  const [busy, setBusy] = useState(false), ta = useRef(null)
  useUnsaved(v.trim() !== initial.trim())
  // after sending, the box shrinks back to one line
  const send = async () => { if (!v.trim() || busy) return; setBusy(true); try { await onSend(v.trim()); setV(''); if (ta.current) ta.current.style.height = 'auto' } finally { setBusy(false) } }
  const cancel = () => Promise.resolve(v.trim() === initial.trim() || ask({ title: 'Discard comment?', body: "You'll lose what you've written.", ok: 'Discard', cancel: 'Keep editing', danger: true })).then((ok) => ok && onCancel())
  return (
    <div className="flex items-end gap-2">
      {lead}
      <div className="relative flex-1">
        <textarea ref={(el) => { ta.current = el; if (inputRef) inputRef.current = el }} autoFocus={autoFocus} value={v} rows={1} maxLength={2000} placeholder={placeholder} aria-label={placeholder}
          onChange={(e) => { setV(e.target.value); e.target.style.height = 'auto'; e.target.style.height = e.target.scrollHeight + 'px' }}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } if (e.key === 'Escape' && onCancel) cancel() }}
          className={cx('block w-full resize-none rounded-2xl border border-line bg-canvas py-2 pl-4 pr-11 text-sm text-text placeholder:text-muted focus:border-gold', small && 'py-1.5')} style={{ outline: 'none' }} />
        <button onClick={send} disabled={!v.trim() || busy} aria-label="Send" className="absolute bottom-1 right-1.5 rounded-full p-1.5 text-gold hover:bg-surface-2 disabled:text-muted disabled:opacity-50"><Send className="size-4" /></button>
      </div>
      {onCancel && <button onClick={cancel} className="pb-2 text-xs font-semibold text-muted hover:underline">Cancel</button>}
    </div>
  )
}

function EditPost({ post, open, onClose, onDone }) {
  const [body, setBody] = useState(post.body)
  const start = () => post.photos.map((name, i) => ({ name, src: photoUrl(name, 480), caption: post.captions?.[i] || '' }))
  const [photos, setPhotos] = useState(start)
  const [layout, setLayout] = useState(post.layout || 'auto')
  const [details, setDetails] = useState(false)
  const { busy, error, run } = useAction()
  useEffect(() => { if (open) { setBody(post.body); setPhotos(start()); setLayout(post.layout || "auto"); setDetails(false) } }, [open, post.id])
  const save = () => run(async () => {
    const changed = JSON.stringify(photos.map(({ name, caption }) => [name, caption])) !== JSON.stringify(start().map(({ name, caption }) => [name, caption]))
    await api(`/posts/${post.id}`, { method: 'PUT', body: { body, ...(layout !== (post.layout || 'auto') && { layout }), ...(changed && { photos: photos.map(({ name, caption }) => ({ name, caption })) }) } })
    onClose(); onDone()
  })
  return (
    <Modal open={open} onClose={onClose} title="Edit post" wide>
      <Textarea rows={6} value={body} maxLength={5000} onChange={(e) => setBody(e.target.value)} />
      {photos.length > 0 && <div className="mt-4"><PhotoSetup photos={photos} setPhotos={setPhotos} layout={layout} setLayout={setLayout} details={details} setDetails={setDetails} /></div>}
      {photos.length > 0 && <p className="mt-2 text-xs text-muted">To add or remove photos, delete the post and post again.</p>}
      <ErrorText>{error}</ErrorText>
      <div className="mt-4 flex justify-end gap-2">
        <Button kind="ghost" data-dismiss onClick={onClose}>Cancel</Button>
        <Button kind="gold" busy={busy} onClick={save}>Save</Button>
      </div>
    </Modal>
  )
}

function HidePost({ post, open, onClose, onDone }) {
  const [reason, setReason] = useState('')
  const { busy, error, run } = useAction()
  return (
    <Modal open={open} onClose={onClose} title="Hide post">
      <p className="text-sm text-muted">The post leaves {post.org_name}'s public page. The organization is notified with your reason, and you can restore it later.</p>
      <div className="mt-3"><ReasonField value={reason} onChange={setReason} max={300} /></div>
      <ErrorText>{error}</ErrorText>
      <div className="mt-4 flex justify-end gap-2">
        <Button kind="ghost" data-dismiss onClick={onClose}>Cancel</Button>
        <Button kind="danger" busy={busy} disabled={!reason.trim()} onClick={() => run(async () => { await api(`/posts/${post.id}/hide`, { method: 'POST', body: { reason } }); setReason(''); onClose(); onDone() })}><EyeOff className="size-4" />Hide post</Button>
      </div>
    </Modal>
  )
}

// Landing strip: the newest public posts as compact cards linking to the post on its org page
export function LatestPosts({ title }) {
  const { data } = useApi('/posts?public=1&limit=3')
  if (!data?.length) return null
  return (
    <section id="posts" className="mx-auto max-w-7xl scroll-mt-4 px-5 pb-14 sm:px-8">
      {title}
      <div className="grid gap-4 md:grid-cols-3">
        {data.map((p, i) => (
          <motion.div key={p.id} {...listItem(i)}>
            <Link to={`${pageOf(p)}#post-${p.id}`} className="group flex h-full flex-col overflow-hidden rounded-xl border border-line bg-white transition-colors hover:border-navy">
              {p.photos[0] && <Media src={photoUrl(p.photos[0], 960)} alt="Post photo" loading="lazy" className="aspect-[16/10] w-full object-cover" />}
              <div className="flex flex-1 flex-col p-5">
                <div className="flex items-center gap-2.5">
                  <OrgBadge logo={p.logo_file} name={p.acronym || p.org_name} size="size-8" />
                  <div className="min-w-0"><div className="truncate text-sm font-semibold text-navy">{p.org_name}</div><div className="text-xs text-muted">{relTime(p.created_at)}</div></div>
                </div>
                <p className="mt-3 line-clamp-3 flex-1 whitespace-pre-line text-sm text-text/80">{p.body}</p>
                <div className="mt-4 flex items-center gap-4 text-xs text-muted">
                  {p.reactions.length > 0 && <span>{[...new Set(p.reactions.map((r) => EMOJI[r.kind]))].slice(0, 3).join('')} {p.reactions.length}</span>}
                  {p.comments.length > 0 && <span className="inline-flex items-center gap-1"><MessageCircle className="size-3.5" />{p.comments.length}</span>}
                  <span className="ml-auto font-semibold text-navy group-hover:underline">Read post</span>
                </div>
              </div>
            </Link>
          </motion.div>
        ))}
      </div>
    </section>
  )
}
