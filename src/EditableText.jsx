import { useEffect, useRef, useState } from 'react'
import { cx } from './ui.jsx'

// Click-to-rename text (Google Drive / Figma / Canva style).
// Read mode is plain text with a hover tint; clicking (or Enter / Space when focused) swaps in an input
// with the same font, padding and line height, so nothing moves. The input sizes itself to the text
// by sharing one grid cell with an invisible copy of the text.
//
// Enter or click outside saves the trimmed value; Escape cancels. Empty text is not saved (the old
// value comes back) unless `allowEmpty` is set for optional fields. onSave runs only when the value
// changed; if it throws (e.g. the server rejects it) the old value comes back.
// `multiline`: textarea that grows with the text; Shift+Enter adds a line, Enter saves.
export default function EditableText({ value = '', onSave, placeholder = 'Untitled', maxLength, className, multiline = false, allowEmpty = false, disabled = false, label }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value)
  const field = useRef(null)
  const done = useRef(false) // stops blur from saving again after Enter / Escape

  useEffect(() => { if (!editing) setDraft(value) }, [value, editing])
  useEffect(() => {
    if (editing) { done.current = false; field.current?.focus(); field.current?.select() }
  }, [editing])

  const open = () => !disabled && setEditing(true)
  const finish = async (save) => {
    if (done.current) return
    done.current = true
    const next = draft.trim()
    setEditing(false)
    if (!save || next === value.trim() || (!next && !allowEmpty)) { setDraft(value); return }
    setDraft(next)
    try { await onSave?.(next) } catch { setDraft(value) }
  }
  const onKey = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); finish(false) }
    if (e.key === 'Enter' && !(multiline && e.shiftKey)) { e.preventDefault(); finish(true) }
  }

  // Same box in both modes: padding is pulled back with negative margin so text lines up with its neighbours
  const box = cx('rounded-md border px-1.5 py-0.5', className)
  const pull = '-mx-1.5 -my-0.5'
  const shown = draft || ''

  if (!editing) {
    return (
      <span role="button" tabIndex={disabled ? -1 : 0} aria-label={label ? `Edit ${label}` : undefined} title={disabled ? undefined : 'Click to edit'}
        onClick={open} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open() } }}
        className={cx(box, pull, 'max-w-full border-transparent align-top transition-colors', multiline ? 'block whitespace-pre-line' : 'inline-block truncate',
          !disabled && 'cursor-text hover:bg-surface-2 hover:ring-1 hover:ring-line focus-visible:bg-surface-2', !shown && 'text-muted')}>
        {shown || placeholder}
      </span>
    )
  }

  const Tag = multiline ? 'textarea' : 'input'
  return (
    <span className={cx(pull, 'max-w-full align-top', multiline ? 'grid' : 'inline-grid')}>
      {/* invisible copy of the text sets the width (and height for multiline) */}
      <span aria-hidden className={cx(box, 'invisible col-start-1 row-start-1 border-transparent', multiline ? 'whitespace-pre-wrap break-words' : 'whitespace-pre')}>{(shown || placeholder) + ' '}</span>
      <Tag ref={field} value={draft} maxLength={maxLength} placeholder={placeholder} aria-label={label} rows={multiline ? 1 : undefined} size={multiline ? undefined : 1}
        onChange={(e) => setDraft(e.target.value)} onKeyDown={onKey} onBlur={() => finish(true)} style={{ outline: 'none' }}
        className={cx(box, 'col-start-1 row-start-1 w-full min-w-[2ch] resize-none overflow-hidden border-gold bg-canvas text-inherit placeholder:text-muted')} />
    </span>
  )
}
