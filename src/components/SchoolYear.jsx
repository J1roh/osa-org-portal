import { useEffect, useSyncExternalStore } from 'react'
import { useSearchParams } from 'react-router-dom'
import { CalendarRange } from 'lucide-react'
import { Select } from '../ui.jsx'

// One school year for the whole dashboard, picked in the sidebar and kept for this browser tab.
// A link with ?year=2026-2027 (notifications, the re-accreditation card) switches it too.
const KEY = 'osa.year', subs = new Set()
const store = { get: () => sessionStorage.getItem(KEY), set: (y) => { y ? sessionStorage.setItem(KEY, y) : sessionStorage.removeItem(KEY); subs.forEach((f) => f()) } }
const subscribe = (f) => { subs.add(f); return () => subs.delete(f) }

export function useYear(years) {
  const [params, setParams] = useSearchParams()
  const picked = useSyncExternalStore(subscribe, store.get)
  const fromUrl = params.get('year')
  useEffect(() => { if (fromUrl) { store.set(fromUrl); setParams((p) => { const n = new URLSearchParams(p); n.delete('year'); return n }, { replace: true }) } }, [fromUrl, setParams])
  const current = years?.find((y) => y.is_current)?.id
  const want = fromUrl || picked
  const year = years?.some((y) => y.id === want) ? want : current
  const setYear = (y) => store.set(y === current ? null : y)
  return [year, setYear, current]
}

// Keeps ?year= when linking to another page of the portal
export const withYear = (to, year, current) => (year && year !== current ? `${to}?year=${year}` : to)

export function YearPicker({ years, value, onChange, className = 'w-52 py-2' }) {
  if (!years?.length) return null
  return (
    <label className="flex items-center gap-2 text-sm">
      <CalendarRange className="size-4 shrink-0 text-muted" aria-hidden="true" />
      <span className="sr-only">School year</span>
      <Select value={value} onChange={(e) => onChange(e.target.value)} className={className}>
        {years.map((y) => <option key={y.id} value={y.id}>{`A.Y. ${y.id}${y.is_current ? ' (current)' : ''}`}</option>)}
      </Select>
    </label>
  )
}

// Read-only notice for a year that is no longer open
export const ClosedYear = ({ year }) => (
  <div className="rounded-xl border border-line bg-canvas px-4 py-3 text-sm text-muted">
    A.Y. {year} is closed. You are viewing its records; nothing here can change.
  </div>
)
