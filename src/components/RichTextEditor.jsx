import { useEffect, useRef, useState } from 'react'
import { Bold, Italic, Underline, Strikethrough, Code, SquareCode, EyeOff, List, ListOrdered, Quote, Info, Type, Heading1, Heading2, Heading3, CaseLower, Pilcrow, Link2, RemoveFormatting, Undo2, Redo2, CircleHelp } from 'lucide-react'
import { cx } from '../ui.jsx'

// Plain text length of editor HTML (what the counters and the server's 1000 limit measure)
export const textLength = (html) => { const d = document.createElement('div'); d.innerHTML = html; return d.textContent.replace(/\u200B/g, '').trim().length }

const SIZES = [['text-sm', 'Small'], ['', 'Normal'], ['text-lg', 'Large'], ['text-xl', 'Larger']]
const exec = (c, arg) => document.execCommand(c, false, arg)
const sel = () => getSelection()

// Nearest element around the caret that matches, inside the editor
function closest(box, test) {
  for (let n = sel().anchorNode; n && n !== box; n = n.parentNode) if (n.nodeType === 1 && test(n)) return n
  return null
}
const unwrap = (el) => el.replaceWith(...el.childNodes)

// Wrap the selection in an element, or unwrap it if the caret is already inside one (inline code, spoiler, text size)
function toggleInline(box, tag, cls) {
  const on = closest(box, (n) => n.localName === tag && (!cls || n.classList.contains(cls)))
  if (on) return unwrap(on)
  const s = sel()
  if (!s.rangeCount || s.isCollapsed) return
  const el = document.createElement(tag)
  if (cls) el.className = cls
  const r = s.getRangeAt(0)
  el.appendChild(r.extractContents())
  r.insertNode(el)
  s.selectAllChildren(el)
}

// Block style; clicking the active one turns the line back into normal text. kind: tag, or tag.class
function setBlock(box, kind) {
  const [tag, cls] = kind.split('.')
  const cur = closest(box, (n) => /^(p|div|h2|h3|h4|blockquote|pre)$/.test(n.localName))
  const same = cur && cur.localName === tag && (cls ? cur.classList.contains(cls) : !cur.className)
  exec('formatBlock', same ? 'p' : tag)
  const now = closest(box, (n) => /^(p|blockquote)$/.test(n.localName))
  if (now) { if (!same && cls) now.className = cls; else now.removeAttribute('class') }
}

const BLOCKS = /^(p|div|h2|h3|h4|blockquote|pre|li)$/
// Turn the current line into a list. Chrome's own command nests the list inside the line's <p>, so build it here.
function makeList(box, tag) {
  const cur = closest(box, (n) => BLOCKS.test(n.localName))
  if (!cur || cur.localName === 'li') return exec(tag === 'ul' ? 'insertUnorderedList' : 'insertOrderedList') // already a list: the browser toggles it off
  const list = document.createElement(tag), li = document.createElement('li')
  li.append(...cur.childNodes)
  if (!li.textContent) li.replaceChildren(document.createElement('br'))
  list.appendChild(li); cur.replaceWith(list)
  sel().collapse(li, li.firstChild.nodeName === 'BR' ? 0 : li.childNodes.length)
}
// After Enter: small text is one line (like Discord); Enter on an empty quote line or twice at the end of a code block leaves it
function afterEnter(box) {
  const cur = closest(box, (n) => BLOCKS.test(n.localName))
  if (!cur) return
  if (cur.localName === 'pre') {
    if (!/(<br>){2}$/.test(cur.innerHTML)) return
    cur.innerHTML = cur.innerHTML.replace(/(<br>)+$/, '')
    const p = document.createElement('p'); p.appendChild(document.createElement('br'))
    cur.after(p); sel().collapse(p, 0)
    return
  }
  if (cur.classList.contains('subtext')) cur.removeAttribute('class')
  const prev = cur.previousElementSibling
  if (cur.localName === 'blockquote' && prev?.localName === 'blockquote' && !prev.textContent.trim() && !cur.textContent.trim()) { prev.remove(); setBlock(box, 'blockquote') }
}

// Discord-style shortcuts, applied as you type (see the help article "Formatting text")
const INLINE = [
  [/\*\*([^*]+)\*\*$/, 'b'], [/__([^_]+)__$/, 'u'], [/~~([^~]+)~~$/, 's'], [/\|\|([^|]+)\|\|$/, 'span', 'spoiler'], [/`([^`]+)`$/, 'code'],
  [/(?<![*\\])\*([^*\s][^*]*)\*$/, 'i'], [/(?<![_\w])_([^_\s][^_]*)_$/, 'i'],
]
const LINE = { '#': 'h2', '##': 'h3', '###': 'h4', '-#': 'p.subtext', '>': 'blockquote', '```': 'pre' }
function markdown(box) {
  const s = sel(), node = s.anchorNode
  if (!s.isCollapsed || node?.nodeType !== 3) return
  const end = s.anchorOffset, before = node.data.slice(0, end)
  const cut = (start) => { const r = document.createRange(); r.setStart(node, start); r.setEnd(node, end); r.deleteContents(); return r }
  // At the start of a line: "# ", "## ", "### ", "-# ", "> ", "- ", "1. " (with the space) or ```
  if (!node.previousSibling) {
    const m = before.match(/^(#{1,3}|-#|>|[-*]|1\.)\s$|^```$/)
    if (m) {
      const key = m[1] || '```'
      const r = document.createRange(); r.setStart(node, 0); r.setEnd(node, end)
      s.removeAllRanges(); s.addRange(r); exec('delete') // the browser's own delete keeps the line's structure valid
      if (key === '-' || key === '*') makeList(box, 'ul')
      else if (key === '1.') makeList(box, 'ol')
      else setBlock(box, LINE[key])
      return true
    }
  }
  // [text](link)
  const link = before.match(/\[([^\]]+)\]\(((?:https?:\/\/|\/|mailto:)[^)\s]+)\)$/)
  const hit = link ? [link, 'a'] : INLINE.map(([re, tag, cls]) => [before.match(re), tag, cls]).find(([m]) => m)
  if (!hit?.[0]) return
  const [m, tag, cls] = hit
  const r = cut(end - m[0].length)
  const el = document.createElement(tag)
  if (cls) el.className = cls
  if (link) el.href = m[2]
  el.textContent = m[1]
  r.insertNode(el)
  const after = document.createTextNode('\u200B') // lets you keep typing outside the new style; the server strips it
  el.after(after)
  s.collapse(after, 1)
  return true
}

// Rich text with the tools the server keeps (server/rich.js cleans to the same set). Uses the browser's own editing commands.
// article: taller, article styling (help center). Announcements also get the older text-size menu.
export function RichTextEditor({ value, onChange, placeholder = 'Write something...', label, article }) {
  const box = useRef(null), [sizeOpen, setSizeOpen] = useState(false), [on, setOn] = useState({})
  useEffect(() => { if (box.current.innerHTML !== value) box.current.innerHTML = value }, [value])
  const emit = () => onChange(box.current.innerHTML === '<br>' ? '' : box.current.innerHTML)
  // Which tools are on at the caret, so their buttons show it
  const look = () => {
    const b = box.current
    if (!b.contains(sel().anchorNode)) return
    const has = (t) => !!closest(b, t)
    setOn({
      bold: document.queryCommandState('bold') && !has((n) => /^h[234]$/.test(n.localName)), // headings are bold already italic: document.queryCommandState('italic'), underline: document.queryCommandState('underline'), strike: document.queryCommandState('strikeThrough'),
      ul: document.queryCommandState('insertUnorderedList'), ol: document.queryCommandState('insertOrderedList'),
      code: has((n) => n.localName === 'code'), spoiler: has((n) => n.classList.contains('spoiler')), link: has((n) => n.localName === 'a'),
      h2: has((n) => n.localName === 'h2'), h3: has((n) => n.localName === 'h3'), h4: has((n) => n.localName === 'h4'), pre: has((n) => n.localName === 'pre'),
      quote: has((n) => n.localName === 'blockquote' && !n.className), callout: has((n) => n.classList.contains('callout')), subtext: has((n) => n.classList.contains('subtext')),
    })
  }
  useEffect(() => { document.addEventListener('selectionchange', look); return () => document.removeEventListener('selectionchange', look) }, [])
  const run = (fn) => (e) => { e?.preventDefault(); box.current.focus(); exec('defaultParagraphSeparator', 'p'); fn(); emit(); look() }
  const cmd = (c, arg) => run(() => exec(c, arg))
  const block = (kind) => run(() => setBlock(box.current, kind))
  const link = run(() => {
    const a = closest(box.current, (n) => n.localName === 'a'), range = sel().rangeCount && sel().getRangeAt(0)
    const u = prompt('Link to a page like /help/accounts, or a full https:// address. Leave empty to remove the link.', a?.getAttribute('href') || '')
    if (u === null) return
    box.current.focus(); if (range) { sel().removeAllRanges(); sel().addRange(range) }
    const href = u.trim()
    if (!href) return a ? unwrap(a) : exec('unlink')
    if (a) return a.setAttribute('href', href)
    if (sel().isCollapsed) { const el = document.createElement('a'); el.href = href; el.textContent = href; sel().getRangeAt(0).insertNode(el); sel().collapse(el.parentNode, [...el.parentNode.childNodes].indexOf(el) + 1) }
    else exec('createLink', href)
  })
  // [icon, name, action, is-on key]; null = divider
  const tools = [
    [Undo2, 'Undo (Ctrl+Z)', cmd('undo')], [Redo2, 'Redo (Ctrl+Y)', cmd('redo')], null,
    [Bold, 'Bold (Ctrl+B)  **text**', cmd('bold'), 'bold'], [Italic, 'Italic (Ctrl+I)  *text*', cmd('italic'), 'italic'],
    [Underline, 'Underline (Ctrl+U)  __text__', cmd('underline'), 'underline'], [Strikethrough, 'Strikethrough  ~~text~~', cmd('strikeThrough'), 'strike'],
    [Code, 'Inline code  `text`', run(() => toggleInline(box.current, 'code')), 'code'], [EyeOff, 'Spoiler  ||text||', run(() => toggleInline(box.current, 'span', 'spoiler')), 'spoiler'], null,
    [Heading1, 'Big heading  # ', block('h2'), 'h2'], [Heading2, 'Heading  ## ', block('h3'), 'h3'], [Heading3, 'Small heading  ### ', block('h4'), 'h4'],
    [CaseLower, 'Small grey text  -# ', block('p.subtext'), 'subtext'], [Pilcrow, 'Normal text', block('p')], null,
    [List, 'Bulleted list  - ', run(() => makeList(box.current, 'ul')), 'ul'], [ListOrdered, 'Numbered list  1. ', run(() => makeList(box.current, 'ol')), 'ol'], null,
    [Quote, 'Quote  > ', block('blockquote'), 'quote'], [Info, 'Callout note (gold label style)', block('blockquote.callout'), 'callout'], [SquareCode, 'Code block  ```', block('pre'), 'pre'], null,
    [Link2, 'Link (Ctrl+K)  [text](https://...)', link, 'link'], [RemoveFormatting, 'Clear formatting', run(() => { exec('removeFormat'); exec('unlink'); setBlock(box.current, 'p') })],
  ]
  return (
    <div className="rounded-lg border border-line bg-canvas focus-within:border-gold">
      <div role="toolbar" aria-label="Formatting" className="flex flex-wrap items-center gap-0.5 border-b border-line px-2 py-1.5">
        {tools.map((t, i) => {
          if (!t) return <span key={i} className="mx-1 h-5 w-px bg-line" />
          const [Icon, name, fn, key] = t
          return <button key={name} type="button" title={name} aria-label={name.split('  ')[0]} aria-pressed={key ? !!on[key] : undefined} onMouseDown={fn}
            className={cx('rounded p-1.5 hover:bg-line/60', key && on[key] ? 'bg-navy text-white hover:bg-navy' : 'text-text')}><Icon className="size-4" /></button>
        })}
        {!article && <><span className="mx-1 h-5 w-px bg-line" />
        <span className="relative">
          <button type="button" title="Text size" aria-label="Text size" aria-expanded={sizeOpen} onMouseDown={(e) => { e.preventDefault(); setSizeOpen(!sizeOpen) }} className="rounded p-1.5 text-text hover:bg-line/60"><Type className="size-4" /></button>
          {sizeOpen && (
            <span className="absolute left-0 top-full z-10 mt-1 grid w-28 rounded-lg border border-line bg-white py-1 shadow-lg">
              {SIZES.map(([c, l]) => <button key={l} type="button" onMouseDown={run(() => { setSizeOpen(false); if (c) return toggleInline(box.current, 'span', c); const sp = closest(box.current, (n) => n.localName === 'span' && /\btext-/.test(n.className)); if (sp) unwrap(sp) })} className={cx('px-3 py-1 text-left hover:bg-canvas', c)}>{l}</button>)}
            </span>
          )}
        </span></>}
        <a href="/help/posts/formatting-text" target="_blank" rel="noopener" title="Formatting help" aria-label="Formatting help" className="ml-auto rounded p-1.5 text-muted hover:bg-line/60 hover:text-text"><CircleHelp className="size-4" /></a>
      </div>
      <div ref={box} contentEditable role="textbox" aria-multiline="true" aria-label={label} data-placeholder={placeholder}
        onInput={(e) => { const t = e.nativeEvent.inputType; if (t === 'insertText') markdown(box.current); if (t === 'insertParagraph' || t === 'insertLineBreak') afterEnter(box.current); look(); emit() }} onBlur={emit}
        onFocus={() => exec('defaultParagraphSeparator', 'p')} style={{ outline: 'none' }} // the frame around the toolbar already shows focus
        // paste as plain text: formatting from other sites would be stripped by the server anyway
        onPaste={(e) => { e.preventDefault(); exec('insertText', e.clipboardData.getData('text/plain')) }}
        onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') link(e) }}
        className={cx(article ? 'help-body min-h-80' : 'rich min-h-32', 'px-3 py-2 text-sm text-text outline-none empty:before:text-muted empty:before:content-[attr(data-placeholder)]')} />
    </div>
  )
}
