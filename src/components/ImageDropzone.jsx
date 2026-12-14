import { useEffect, useRef, useState } from 'react'
import { ImageIcon, Upload, X } from 'lucide-react'
import { cx } from '../ui.jsx'
import { fileProblem, acceptOf, IMAGE_KINDS, FILE_TYPES } from '../../shared/files.js'

// Drag an image in, or pick one. Shows a preview and a remove button. `current` is the saved image's URL, if any.
// The server checks type and size again.
export function ImageDropzone({ file, current, onFile, onRemove, size = '930 × 480px' }) {
  const input = useRef(null), [over, setOver] = useState(false), [error, setError] = useState('')
  const [preview, setPreview] = useState(null)
  useEffect(() => { if (!file) return setPreview(null); const u = URL.createObjectURL(file); setPreview(u); return () => URL.revokeObjectURL(u) }, [file])
  const take = (f) => {
    if (!f) return
    const p = fileProblem(f, IMAGE_KINDS)
    setError(p); if (!p) onFile(f)
  }
  const shown = preview || current
  if (shown) return (
    <div className="relative overflow-hidden rounded-lg border border-line">
      <img src={shown} alt="Announcement image preview" className="aspect-[930/480] w-full object-cover" />
      <button type="button" onClick={onRemove} aria-label="Remove image" className="absolute right-2 top-2 rounded-full bg-white/90 p-1.5 text-text shadow hover:text-rose-600"><X className="size-4" /></button>
    </div>
  )
  return (
    <div onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files[0]) }}
      className={cx('flex flex-wrap items-center gap-4 rounded-lg border border-dashed p-5', over ? 'border-gold bg-gold/5' : 'border-line bg-canvas')}>
      <ImageIcon className="size-6 text-muted" />
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-semibold text-text">Drag an image here, or upload one</p>
        <p className="text-muted">Images display at {size}. PNG or JPG, up to {FILE_TYPES.png.maxMb} MB.</p>
        {error && <p role="alert" className="mt-1 text-rose-600">{error}</p>}
      </div>
      <button type="button" onClick={() => input.current.click()} className="inline-flex items-center gap-2 rounded-lg border border-line bg-white px-3 py-2 text-sm font-semibold hover:border-muted"><Upload className="size-4" />Upload image</button>
      <input ref={input} type="file" accept={acceptOf(IMAGE_KINDS)} className="sr-only" onChange={(e) => { take(e.target.files[0]); e.target.value = '' }} />
    </div>
  )
}
