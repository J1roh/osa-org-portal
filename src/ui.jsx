import { Children, isValidElement, useCallback, useEffect, useId, useRef, useState } from 'react'
import { Select as BaseSelect } from '@base-ui/react/select'
import { Combobox as BaseCombobox } from '@base-ui/react/combobox'
import { motion, AnimatePresence } from 'motion/react'
import { ChevronsUpDown, Copy, X, Loader2, FileText, Check, Clock, RotateCcw, Minus, Eye, EyeOff } from 'lucide-react'
import { STATUS_LABEL } from '../shared/perms.js'
import { useFormGuard, askStore } from './lib.js'

export const cx = (...c) => c.filter(Boolean).join(' ')

// OSA logo, redrawn as vector from the office's mark (navy sail + gold wedge + OSA letters)
export const OsaMark = ({ light, className }) => (
  <svg viewBox="60 200 820 400" className={className} role="img" aria-label="OSA">
    <path d="M118 370Q228 207 505 215L478 415Q298 228 118 370Z" fill={light ? '#fff' : '#1A1851'} />
    <path d="M70 500Q101 363 248 333Q165 453 222 580Z" fill="#FCB316" />
    <text x="236" y="588" fontFamily="'Plus Jakarta Sans', sans-serif" fontWeight="500" fontSize="292" letterSpacing="-6" fill={light ? '#fff' : '#1A1851'}>OSA</text>
  </svg>
)

export function Logo({ light }) {
  return (
    <span className="flex items-center gap-3">
      <OsaMark light={light} className="h-9 w-auto shrink-0" />
      <span className={cx('border-l pl-3 text-[11px] font-semibold uppercase leading-tight tracking-wide', light ? 'border-white/30 text-white' : 'border-line text-navy')}>
        Office of<br />Student Affairs
        <span className={cx('block font-normal normal-case tracking-normal', light ? 'text-white/60' : 'text-muted')}>USTP · Org Portal</span>
      </span>
    </span>
  )
}

const BTN = {
  gold: 'bg-gold text-ink hover:bg-[#e9a40f]',
  navy: 'bg-navy text-white hover:bg-ink',
  ghost: 'bg-white text-text border border-line hover:border-muted',
  danger: 'bg-white text-rose-600 border border-rose-200 hover:bg-rose-50',
  red: 'bg-rose-600 text-white hover:bg-rose-700',
}
export function Button({ kind = 'navy', busy, className, children, ...p }) {
  return (
    <button {...p} disabled={busy || p.disabled}
      className={cx('inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors disabled:opacity-50', BTN[kind], className)}>
      {busy && <Loader2 className="size-4 animate-spin" />}{children}
    </button>
  )
}

// Defaults only apply when the caller does not set its own background or border color.
export const Card = ({ className = '', ...p }) =>
  <div {...p} className={cx('rounded-2xl border', !/\bbg-/.test(className) && 'bg-white', !/\bborder-(?!l\b|l-)[a-z]/.test(className) && 'border-line', className)} />

// Status pill: tinted background + icon + label (XILO / Formistio references)
const STATUS = {
  approved: ['bg-emerald-50 text-emerald-600', Check], accredited: ['bg-emerald-50 text-emerald-600', Check],
  to_review: ['bg-amber-50 text-amber-600', Clock], pending: ['bg-amber-50 text-amber-600', Clock],
  to_revise: ['bg-rose-50 text-rose-600', RotateCcw], rejected: ['bg-rose-50 text-rose-600', X],
  inactive: ['bg-surface-2 text-slate-500', Minus], draft: ['bg-surface-2 text-slate-500', Minus],
}
const LABEL = { ...STATUS_LABEL, pending: 'Pending', rejected: 'Rejected', accredited: 'Accredited', inactive: 'Inactive' }
export function Status({ value, label }) {
  const [color, Icon] = STATUS[value] || STATUS.draft
  return <span className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded-full py-0.5 pl-1.5 pr-2.5 text-xs font-semibold', color)}><Icon className="size-3.5" strokeWidth={2.5} />{label || LABEL[value] || value}</span>
}

// Initials circle (dashboard inspo)
export function Avatar({ name = '', dark }) {
  const initials = name.split(/\s+/).filter((w) => /^[A-Za-z]/.test(w)).slice(0, 2).map((w) => w[0]).join('').toUpperCase()
  return <span className={cx('inline-flex size-7 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold', dark ? 'bg-white/10 text-white' : 'bg-surface-2 text-navy ring-1 ring-line')}>{initials || '?'}</span>
}

// Filter chip (SaaSable segmented buttons): filled when active
export const chip = (active) => cx('rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors', active ? 'border-navy bg-navy text-white' : 'border-line bg-white text-muted hover:border-muted hover:text-text')

// Segmented filter (SaaSable "Daily / Monthly / Yearly"), optional count per option (XILO filter chips)
// The highlight slides between options (motion.dev toggle group)
export function Segmented({ options, value, onChange }) {
  const id = useId()
  return (
    <div role="radiogroup" className="inline-flex flex-wrap rounded-xl border border-line bg-white p-1">
      {options.map(([v, l, count]) => (
        <button type="button" role="radio" aria-checked={value === v} key={l} onClick={() => onChange(v)} className={cx('relative flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors', value === v ? 'text-text' : 'text-muted hover:text-text')}>
          {value === v && <motion.span layoutId={id} className="absolute inset-0 -z-0 rounded-lg bg-surface-2" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
          <span className="relative">{l}</span>{count != null && <span className={cx('relative rounded-md px-1.5 text-[11px] tabular-nums', value === v ? 'bg-gold text-ink' : 'bg-surface-2 text-muted')}>{count}</span>}
        </button>
      ))}
    </div>
  )
}

// Underline tabs (SaaSable "Overview / User Behavior / Performance")
export function Tabs({ tabs, value, onChange, className }) {
  const id = useId() // each tab bar animates its own underline
  return (
    <div role="tablist" className={cx('flex gap-6 overflow-x-auto border-b border-line', className)}>
      {tabs.map(([v, l]) => (
        <button key={v} role="tab" aria-selected={value === v} onClick={() => onChange(v)}
          className={cx('relative whitespace-nowrap pb-3 pt-1 text-sm font-medium transition-colors', value === v ? 'text-text' : 'text-muted hover:text-text')}>
          {l}
          {value === v && <motion.span layoutId={id} className="absolute inset-x-0 -bottom-px h-0.5 bg-gold" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
        </button>
      ))}
    </div>
  )
}

export const Mono = ({ children }) => <span className="font-mono text-xs text-muted">{children}</span>

export function Field({ label, hint, children, className }) {
  return (
    <label className={cx('block text-sm', className)}>
      <span className="mb-1.5 block font-medium text-text">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  )
}
export const inputCls = 'w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-text outline-none placeholder:text-muted focus:border-gold'
export const Input = (p) => <input {...p} className={cx(inputCls, p.className)} />
// Every password field: hidden by default, with an eye button to reveal it
export function PasswordInput({ className, ...p }) {
  const [shown, setShown] = useState(false)
  return (
    <span className="relative block">
      <input {...p} type={shown ? 'text' : 'password'} className={cx(inputCls, 'pr-10', className)} />
      <button type="button" onClick={() => setShown(!shown)} aria-label={shown ? 'Hide password' : 'Show password'} aria-pressed={shown}
        className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-muted hover:text-text">
        {shown ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </span>
  )
}
export const Textarea = (p) => <textarea rows={3} {...p} className={cx(inputCls, p.className)} />
// Dropdown with the native <select> API (<option> children, onChange(e) with e.target.value), drawn with
// Base UI Select and animated with Motion as in Base UI's "Animating Select component with Motion" guide.
const optionsOf = (children) => Children.toArray(children).flatMap((c) => !isValidElement(c) ? []
  : c.type === 'option' ? [{ value: String(c.props.value ?? c.props.children), label: Children.toArray(c.props.children).join(''), disabled: c.props.disabled }]
  : optionsOf(c.props.children))
export function Select({ children, value, onChange, disabled, className, ...p }) {
  const items = optionsOf(children)
  const [open, setOpen] = useState(false)
  const [mounted, setMounted] = useState(false)
  const positionerRef = useCallback(() => setMounted(true), [])
  // first open: enter/exit with AnimatePresence; after that the popup stays mounted and animates on open
  const pop = mounted
    ? <motion.div initial={false} animate={{ opacity: open ? 1 : 0, scale: open ? 1 : 0.9 }} transition={{ duration: 0.15 }} />
    : <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }} transition={{ duration: 0.15 }} />
  return (
    <BaseSelect.Root items={items} value={String(value ?? '')} disabled={disabled} open={open} onOpenChange={setOpen}
      onValueChange={(v) => onChange?.({ target: { value: v } })}>
      <BaseSelect.Trigger {...p} className={cx(inputCls, 'flex items-center justify-between gap-2 text-left disabled:cursor-not-allowed disabled:opacity-60 data-[popup-open]:border-gold', className)}>
        <BaseSelect.Value className="truncate" />
        <BaseSelect.Icon><ChevronsUpDown className="size-4 text-muted" /></BaseSelect.Icon>
      </BaseSelect.Trigger>
      <AnimatePresence>
        {(open || mounted) && (
          <BaseSelect.Portal>
            <BaseSelect.Positioner ref={positionerRef} sideOffset={4} className="z-[60] outline-none" alignItemWithTrigger={false}>
              <BaseSelect.Popup render={pop} className="max-h-[var(--available-height)] min-w-[var(--anchor-width)] origin-[var(--transform-origin)] overflow-y-auto rounded-xl border border-line bg-white p-1 text-sm shadow-xl shadow-black/10 outline-none">
                <BaseSelect.List>
                  {items.map((o) => (
                    <BaseSelect.Item key={o.value} value={o.value} disabled={o.disabled}
                      className="flex cursor-default items-center gap-2 rounded-lg py-2 pl-2 pr-6 text-text outline-none select-none data-[disabled]:opacity-50 data-[highlighted]:bg-surface-2">
                      <span className="flex size-4 items-center justify-center"><BaseSelect.ItemIndicator><Check className="size-3.5 text-navy" /></BaseSelect.ItemIndicator></span>
                      <BaseSelect.ItemText>{o.label}</BaseSelect.ItemText>
                    </BaseSelect.Item>
                  ))}
                </BaseSelect.List>
              </BaseSelect.Popup>
            </BaseSelect.Positioner>
          </BaseSelect.Portal>
        )}
      </AnimatePresence>
    </BaseSelect.Root>
  )
}

// Type-to-search field with a suggestion list styled like Select. `value` is the typed text (filter as they type);
// picking a suggestion fills it in. The × clears it.
export function Combobox({ items, value, onChange, placeholder, className, ...p }) {
  return (
    <BaseCombobox.Root items={items} inputValue={value} onInputValueChange={(v) => onChange(v)}>
      <div className={cx('relative', className)}>
        <BaseCombobox.Input placeholder={placeholder} {...p} className={cx(inputCls, 'pr-14 data-[popup-open]:border-gold')} />
        <div className="absolute inset-y-0 right-2 flex items-center gap-0.5 text-muted">
          {value && <button type="button" onClick={() => onChange('')} aria-label="Clear" className="rounded p-1 hover:text-text"><X className="size-3.5" /></button>}
          <BaseCombobox.Trigger aria-label="Show options" className="rounded p-1 hover:text-text"><ChevronsUpDown className="size-4" /></BaseCombobox.Trigger>
        </div>
      </div>
      <BaseCombobox.Portal>
        <BaseCombobox.Positioner sideOffset={4} align="start" className="z-[60] outline-none">
          <BaseCombobox.Popup className="max-h-[min(var(--available-height),20rem)] origin-[var(--transform-origin)] min-w-[max(var(--anchor-width),16rem)] overflow-y-auto rounded-xl border border-line bg-white p-1 text-sm shadow-xl shadow-black/10 outline-none transition-[transform,opacity] duration-150 data-[ending-style]:scale-90 data-[ending-style]:opacity-0 data-[starting-style]:scale-90 data-[starting-style]:opacity-0">
            <BaseCombobox.Empty className="px-2 py-2 text-muted empty:hidden">No matches.</BaseCombobox.Empty>
            <BaseCombobox.List>
              {(item) => (
                <BaseCombobox.Item key={item} value={item} className="flex cursor-default items-center gap-2 whitespace-nowrap rounded-lg py-2 pl-2 pr-6 text-text outline-none select-none data-[highlighted]:bg-surface-2">
                  <span className="flex size-4 items-center justify-center"><BaseCombobox.ItemIndicator><Check className="size-3.5 text-navy" /></BaseCombobox.ItemIndicator></span>{item}
                </BaseCombobox.Item>
              )}
            </BaseCombobox.List>
          </BaseCombobox.Popup>
        </BaseCombobox.Positioner>
      </BaseCombobox.Portal>
    </BaseCombobox.Root>
  )
}

// sheet: Facebook post-window layout. Fits the screen, title stays on top, only the body scrolls.
// tall: a sheet that always fills the screen height, so post and photo windows keep one size whatever they hold.
export function Modal({ open, onClose, title, children, wide, sheet, tall, discard }) {
  // Esc, the backdrop, the X and Cancel buttons (data-dismiss) ask before throwing away typed changes
  const box = useRef(null), guard = useFormGuard(box, open, discard)
  const tryClose = () => guard.confirmDiscard().then((ok) => ok && onClose())
  useEffect(() => {
    // Esc closes only the window on top (a photo opened from the post window)
    const esc = (e) => e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('[data-ask]') && box.current === [...document.querySelectorAll('[role=dialog]')].at(-1) && tryClose()
    if (open) addEventListener('keydown', esc)
    return () => removeEventListener('keydown', esc)
  })
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/60 p-4 sm:p-10"
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={(e) => e.target === e.currentTarget && tryClose()}>
          <motion.div ref={box} role="dialog" aria-modal="true" aria-label={title}
            className={cx('w-full rounded-2xl border border-line bg-white shadow-2xl shadow-black/40', sheet ? cx('flex max-h-[calc(100dvh-2rem)] max-w-2xl flex-col overflow-hidden sm:max-h-[calc(100dvh-5rem)]', tall && 'h-[calc(100dvh-2rem)] sm:h-[calc(100dvh-5rem)]') : wide === 'xl' ? 'max-w-6xl' : wide ? 'max-w-3xl' : 'max-w-lg')}
            initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }} transition={{ type: 'spring', duration: 0.3, bounce: 0.1 }}>
            <div className={cx('flex items-center justify-between border-b border-line px-6 py-4', sheet && 'relative shrink-0 justify-center')}>
              <h3 className="text-base font-semibold text-navy">{title}</h3>
              <button onClick={tryClose} aria-label="Close" className={cx('rounded-full border border-line p-1 text-muted hover:text-text', sheet && 'absolute right-4')}><X className="size-4" /></button>
            </div>
            <div className={sheet ? 'min-h-0 flex-1 overflow-y-auto overscroll-contain' : 'p-6'}>{children}</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

// The app's confirm window (lib.js ask()). Facebook / GitHub style: a short question, what it means, a safe default
// (Esc, the backdrop and the first button say no) and the action button, red when it throws work away or deletes.
export function AskHost() {
  const [q, setQ] = useState(null)
  const ok = useRef(null), no = useRef(null)
  useEffect(() => { askStore.show = setQ; return () => { askStore.show = null } }, [])
  useEffect(() => { if (q) setTimeout(() => (q.danger ? no : ok).current?.focus()) }, [q]) // Enter never throws work away by accident
  const done = (v) => { q.resolve(v); setQ(null) }
  useEffect(() => {
    if (!q) return
    const esc = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); done(false) } }
    addEventListener('keydown', esc, true)
    return () => removeEventListener('keydown', esc, true)
  })
  return (
    <AnimatePresence>
      {q && (
        <motion.div data-ask className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
          onMouseDown={(e) => e.target === e.currentTarget && done(false)}>
          <motion.div role="alertdialog" aria-modal="true" aria-labelledby="ask-title" aria-describedby="ask-body" className="w-full max-w-sm rounded-2xl border border-line bg-white p-6 shadow-2xl shadow-black/40"
            initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.95, opacity: 0 }} transition={{ type: 'spring', duration: 0.25, bounce: 0.1 }}>
            <h3 id="ask-title" className="text-base font-semibold text-navy">{q.title}</h3>
            {q.body && <p id="ask-body" className="mt-2 text-sm text-muted">{q.body}</p>}
            <div className="mt-6 flex justify-end gap-2">
              <Button ref={no} kind="ghost" onClick={() => done(false)}>{q.cancel || 'Cancel'}</Button>
              <Button ref={ok} kind={q.danger ? 'red' : 'gold'} onClick={() => done(true)}>{q.ok || 'OK'}</Button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}

export function PageHead({ title, sub, children }) {
  usePageTitle(typeof title === 'string' ? title : undefined)
  return (
    <div className="mb-7 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-[28px] font-semibold tracking-tight text-navy">{title}</h1>
        {sub && <p className="mt-1 text-sm text-muted">{sub}</p>}
      </div>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  )
}

export const Empty = ({ children }) => <div className="rounded-2xl border border-dashed border-line p-10 text-center text-sm text-muted">{children}</div>
export const ErrorText = ({ children }) => children ? <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-600">{children}</p> : null
// Placeholder shapes while data loads (one shared skeleton for feed, tables, dashboards and org pages)
// Shimmering placeholder rows while data loads (bones: see .bone in index.css)
export const Loading = ({ rows = 3 }) => (
  <div role="status" aria-label="Loading" className="space-y-3 p-2">
    {Array.from({ length: rows }, (_, i) => (
      <div key={i} className="flex items-center gap-3 rounded-xl border border-line p-4">
        <div className="bone size-10 shrink-0 rounded-full" />
        <div className="flex-1 space-y-2"><div className="bone h-3 w-1/3 rounded-md" /><div className="bone h-3 w-2/3 rounded-md" /></div>
      </div>
    ))}
  </div>
)

// Post-shaped placeholder for feeds: header, two text lines, a photo block, the action bar
export const PostSkeleton = ({ rows = 2 }) => (
  <div role="status" aria-label="Loading posts" className="space-y-4">
    {Array.from({ length: rows }, (_, i) => (
      <div key={i} className="overflow-hidden rounded-2xl border border-line bg-white">
        <div className="flex items-center gap-3 p-4"><div className="bone size-10 rounded-full" /><div className="space-y-2"><div className="bone h-3 w-40 rounded-md" /><div className="bone h-2.5 w-24 rounded-md" /></div></div>
        <div className="space-y-2 px-4 pb-4"><div className="bone h-3 w-full rounded-md" /><div className="bone h-3 w-3/5 rounded-md" /></div>
        <div className="bone h-56" />
        <div className="flex gap-3 p-4"><div className="bone h-8 flex-1 rounded-lg" /><div className="bone h-8 flex-1 rounded-lg" /></div>
      </div>
    ))}
  </div>
)

// Sets the browser tab title for the current page
export function usePageTitle(title) {
  useEffect(() => { document.title = title ? `${title} · OSAOrgHub` : 'OSAOrgHub · USTP Office of Student Affairs' }, [title])
}

// Wraps an async action: keeps busy/error state, runs onDone after success.
export function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const run = async (fn) => {
    setBusy(true); setError('')
    try { return await fn() } catch (e) { setError(e.message) } finally { setBusy(false) }
  }
  return { busy, error, setError, run }
}

// PDFs and images open in the browser's own viewer inside the page; DOCX cannot, so it downloads
export const canPreview = (name = '') => /\.(pdf|png|jpe?g)$/i.test(name)
export function FilePreview({ id, name, className = 'h-[70dvh]' }) {
  return <iframe src={`/api/files/${id}`} title={name || 'File preview'} className={cx('w-full rounded-lg border border-line bg-surface-2', className)} />
}

export function FileLink({ id, name }) {
  const [open, setOpen] = useState(false)
  if (!id) return <span className="text-xs text-rose-600">Missing</span>
  const cls = 'inline-flex max-w-56 items-center gap-1 truncate text-sm text-navy underline-offset-2 hover:underline'
  const label = <><FileText className="size-4 shrink-0" /><span className="truncate">{name || 'Open file'}</span></>
  if (!canPreview(name)) return <a href={`/api/files/${id}`} target="_blank" rel="noreferrer" className={cls}>{label}</a>
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={cls}>{label}</button>
      <Modal open={open} onClose={() => setOpen(false)} title={name || 'File'} wide="xl">
        <FilePreview id={id} name={name} />
        <a href={`/api/files/${id}`} target="_blank" rel="noreferrer" className="mt-3 inline-block text-sm text-navy underline-offset-2 hover:underline">Open in a new tab</a>
      </Modal>
    </>
  )
}

// Staggered list entrance (Motion)
export const listItem = (i) => ({ initial: { opacity: 0, y: 8 }, animate: { opacity: 1, y: 0 }, transition: { delay: Math.min(i, 10) * 0.03 } })

export function Table({ head, children }) {
  return (
    <Card className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-line bg-surface-2/60 text-xs text-muted">
          <tr>{head.map((h, i) => <th key={i} className="whitespace-nowrap px-4 py-3 font-medium">{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-line [&>tr]:transition-colors [&>tr:hover]:bg-surface-2/40">{children}</tbody>
      </table>
    </Card>
  )
}
export const Td = ({ className, ...p }) => <td {...p} className={cx('px-4 py-3.5 align-top', className)} />

// Shows a one-time link the person opens to set their own password. Nobody else ever sees or sets it.
// The portal never sends email itself.
// Copy button (motion.dev copy button): the icon swaps to a check for 2 seconds
export function CopyButton({ text, children = 'Copy' }) {
  const [done, setDone] = useState(false)
  useEffect(() => { if (done) { const t = setTimeout(() => setDone(false), 2000); return () => clearTimeout(t) } }, [done])
  return (
    <Button kind="ghost" onClick={() => navigator.clipboard.writeText(text).then(() => setDone(true))} aria-live="polite">
      <span className="relative size-4">
        <AnimatePresence initial={false}>
          <motion.span key={done ? 'y' : 'n'} className="absolute inset-0" initial={{ scale: 0.5, opacity: 0, filter: 'blur(2px)' }} animate={{ scale: 1, opacity: 1, filter: 'blur(0px)' }} exit={{ scale: 0.5, opacity: 0, filter: 'blur(2px)' }} transition={{ duration: 0.2 }}>
            {done ? <Check className="size-4 text-emerald-600" /> : <Copy className="size-4" />}
          </motion.span>
        </AnimatePresence>
      </span>
      {done ? 'Copied' : children}
    </Button>
  )
}

export function Credentials({ creds, onClose, who = 'the student leader' }) {
  if (!creds) return null
  const reset = creds.purpose === 'reset'
  const body = `${reset ? 'A password reset was requested for your OSAOrgHub portal account.' : 'Your OSAOrgHub portal account is ready.'}\n\nUsername: ${creds.username}\nSet your password here (one-time link, expires in ${creds.expires_in_hours} hours):\n${creds.link}\n\nThen sign in at: ${location.origin}/signin\n\nOffice of Student Affairs`
  return (
    <Modal open onClose={onClose} title={reset ? 'Password reset link' : 'Account setup link'}>
      <p className="mb-3 text-sm text-muted">Send this link to {who}. They open it and choose their own password. It works once and expires in {creds.expires_in_hours} hours. You never see their password.</p>
      <div className="space-y-1 rounded-lg border border-line bg-canvas p-4 font-mono text-sm">
        <div>Username: <b>{creds.username}</b></div>
        <div className="break-all">Link: <b>{creds.link}</b></div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <CopyButton text={body}>Copy message</CopyButton>
        {creds.email && <a className="inline-flex items-center rounded-lg bg-gold px-4 py-2 text-sm font-semibold text-ink" href={`mailto:${creds.email}?subject=${encodeURIComponent('OSAOrgHub portal account')}&body=${encodeURIComponent(body)}`}>Open in email app</a>}
        <Button onClick={onClose}>Done</Button>
      </div>
    </Modal>
  )
}
