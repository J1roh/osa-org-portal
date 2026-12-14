import { useEffect, useState } from 'react'
import { Check, Plus } from 'lucide-react'
import { api, useAuth } from '../lib.js'
import { cx } from '../ui.jsx'

// Which orgs the signed-in account follows: loaded once, shared by every button on the page
let following = null, loading = null
const listeners = new Set()
const emit = () => listeners.forEach((f) => f(new Set(following)))
export function useFollowing() {
  const { user } = useAuth()
  const [set, setSet] = useState(() => new Set(following || []))
  useEffect(() => {
    if (!user) return
    listeners.add(setSet)
    if (!following) (loading ??= api('/me/following').then((ids) => { following = ids; emit() }).finally(() => { loading = null }))
    else setSet(new Set(following))
    return () => listeners.delete(setSet)
  }, [user])
  return set
}
export const resetFollowing = () => { following = null }
export async function setFollow(orgId, on) {
  const r = await api(`/orgs/${orgId}/follow`, { method: on ? 'POST' : 'DELETE' })
  following = on ? [...(following || []), orgId] : (following || []).filter((x) => x !== orgId)
  emit()
  return r
}

// Follow / Following toggle. Hidden when signed out or on the user's own organization.
// subtle: Facebook-style "· Follow" text link next to a name in the feed; it disappears once followed.
export function FollowButton({ orgId, onChange, className, subtle }) {
  const { user } = useAuth()
  const set = useFollowing()
  const [busy, setBusy] = useState(false)
  if (!user || (user.kind === 'member' && user.org_id === orgId)) return null
  const on = set.has(orgId)
  const toggle = async () => {
    setBusy(true)
    try {
      onChange?.(await setFollow(orgId, !on))
    } finally { setBusy(false) }
  }
  if (subtle) return on ? null : (
    <span className="text-sm text-muted">·<button onClick={toggle} disabled={busy} className="ml-1 font-semibold text-navy hover:underline disabled:opacity-60">Follow</button></span>
  )
  return (
    <button onClick={toggle} disabled={busy} aria-pressed={on}
      className={cx('inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold transition-colors disabled:opacity-60', on ? 'border-line bg-canvas text-text hover:border-rose-300 hover:text-rose-600' : 'border-navy bg-navy text-white hover:bg-navy/90', className)}>
      {on ? <><Check className="size-3.5" />Following</> : <><Plus className="size-3.5" />Follow</>}
    </button>
  )
}
