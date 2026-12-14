// Following organizations: any signed-in account (org member or OSA staff) can follow an accredited org.
import { q, one } from './db.js'

export const followKey = (u) => (u.kind === 'admin' ? 'a' : 'm') + u.id
const who = (u) => (u.kind === 'admin' ? { admin_id: u.id } : { member_id: u.id })

// Weekly follower totals for the last `weeks` weeks (cumulative), oldest first
export async function followerSeries(org_id, weeks = 12) {
  const rows = await q('SELECT created_at FROM org_follows WHERE org_id = ? ORDER BY created_at', [org_id])
  const now = Date.now()
  return Array.from({ length: weeks }, (_, i) => {
    const end = now - (weeks - 1 - i) * 7 * 864e5
    return { week: new Date(end).toISOString().slice(0, 10), total: rows.filter((r) => new Date(r.created_at.replace(' ', 'T')) <= end).length }
  })
}

export default function mountFollows({ api, auth, must }) {
  api.post('/orgs/:id/follow', auth(), async (req, res) => {
    must(await one("SELECT id FROM organization WHERE id = ? AND status = 'accredited'", [req.params.id]), 'Organization not found', 404)
    // INSERT IGNORE + the UNIQUE (user_key, org_id) key: following twice is a no-op
    await q('INSERT IGNORE INTO org_follows SET ?', [{ ...who(req.user), org_id: +req.params.id }])
    res.json({ following: true, followers: (await one('SELECT COUNT(*) n FROM org_follows WHERE org_id = ?', [req.params.id])).n })
  })
  api.delete('/orgs/:id/follow', auth(), async (req, res) => {
    await q('DELETE FROM org_follows WHERE user_key = ? AND org_id = ?', [followKey(req.user), req.params.id])
    res.json({ following: false, followers: (await one('SELECT COUNT(*) n FROM org_follows WHERE org_id = ?', [req.params.id])).n })
  })
  // Ids of the orgs this account follows (feed toggle, follow buttons)
  api.get('/me/following', auth(), async (req, res) => res.json((await q('SELECT org_id FROM org_follows WHERE user_key = ?', [followKey(req.user)])).map((r) => r.org_id)))
}
