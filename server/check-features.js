// Checks for follows, moderation, OSA posts and notices, password reset links and the split change logs.
// Writes test data, so run it against a scratch database (see check-security.js for the commands), then:
//   set BASE=http://localhost:5181&& node server/check-features.js
import assert from 'node:assert/strict'
process.loadEnvFile(new URL('../.env', import.meta.url))
const BASE = (process.env.BASE || 'http://localhost:5181') + '/api'
const { SEED_ADMIN_PASSWORD: adminPw, SEED_DEMO_PASSWORD: demoPw } = process.env

async function session(username, password) {
  const r = await fetch(BASE + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password }) })
  assert.equal(r.status, 200, `login ${username}`)
  const sid = r.headers.get('set-cookie').split(';')[0]
  return async (path, { method = 'GET', json, form } = {}) => {
    const res = await fetch(BASE + path, { method, headers: { cookie: sid, ...(json ? { 'content-type': 'application/json' } : {}) }, body: form || (json && JSON.stringify(json)) })
    return { status: res.status, body: await res.json() }
  }
}
const anon = async (path) => (await fetch(BASE + path)).json()
const cs3 = await session('2023300101', demoPw), kdt = await session('2023300111', demoPw), cff = await session('2023300121', demoPw)
const admin = await session('superadmin', adminPw), vcsas = await session('vcsas', demoPw)
const post = async (who, body) => { const f = new FormData(); f.append('body', body); return (await who('/posts', { method: 'POST', form: f })).body }
const queue = async (q = '') => (await admin('/admin/moderation/queue' + q)).body.items

// ---- follows ----
assert.equal((await admin('/orgs/2/follow', { method: 'POST' })).status, 200)
assert.equal((await admin('/orgs/2/follow', { method: 'POST' })).status, 200, 'following twice is a no-op')
assert.ok((await admin('/me/following')).body.includes(2))
const following = (await admin('/posts?following=1')).body
assert.ok(following.length && following.every((p) => [1, 2].includes(p.org_id)), 'Following tab shows followed orgs only') // seed: superadmin follows CS3
assert.ok((await cs3('/org/overview')).body.followers.weekly.length === 12, 'org dashboard has follower growth')
assert.ok((await admin('/admin/overview')).body.topFollowed.length >= 2, 'admin dashboard has top-followed orgs')
assert.equal((await anon('/public/orgs/2')).followers, 2)
await admin('/orgs/2/follow', { method: 'DELETE' })
assert.ok(!(await admin('/me/following')).body.includes(2))
console.log('follows ok')

// ---- automated rules ----
// Earlier checks post a lot from CS3, so switch the rate rule off (this also checks the on/off toggle)
const rate = (await admin('/admin/moderation/rules')).body.rules.find((r) => r.kind === 'rate')
assert.equal((await admin('/admin/moderation/rules/' + rate.id, { method: 'PUT', json: { enabled: false } })).status, 200)
assert.equal((await vcsas('/admin/moderation/rules/' + rate.id, { method: 'PUT', json: { enabled: true } })).status, 403, 'only moderators edit rules')
// Default: rules only flag, so a banned word still goes live and waits in the queue
const words = (await admin('/admin/moderation/rules')).body.rules.find((r) => r.name === 'Banned words')
const flagged = await post(cs3, 'Totally not a scam')
assert.equal(flagged.held, false, '"flag" rule keeps the post live')
assert.ok((await anon('/posts?public=1')).some((p) => p.id === flagged.id), 'flagged post is public')
assert.ok((await queue('?source=auto')).some((i) => i.id === flagged.id), 'flagged post is in the queue')
// Admins can still opt a rule into holding posts
assert.equal((await admin('/admin/moderation/rules/' + words.id, { method: 'PUT', json: { ...words, action: 'hold' } })).status, 200)
const held = await post(cs3, 'This is a scam, send money')
assert.equal(held.held, true, '"hold" rule hides the post')
assert.ok(!(await anon('/posts?public=1')).some((p) => p.id === held.id), 'held post not public')
assert.ok((await cs3('/posts?org=1')).body.some((p) => p.id === held.id), 'org still sees its held post')
let item = (await queue('?source=auto')).find((i) => i.id === held.id)
assert.ok(item && item.rules.some((r) => r.rule_name === 'Banned words' && r.severity === 'high'), 'queue shows the rule that fired')
assert.equal((await admin(`/admin/moderation/posts/${held.id}/false_positive`, { method: 'POST', json: {} })).status, 200)
assert.ok((await anon('/posts?public=1')).some((p) => p.id === held.id), 'false positive releases the post')
assert.equal((await admin('/admin/moderation/rules')).body.rules.find((r) => r.name === 'Banned words').false_positives, 1, 'false positive counted on the rule')
console.log('rules ok')

// ---- reports and threshold ----
const target = await post(cs3, 'Regular update from CS3 ' + Date.now())
assert.equal(target.held, false)
assert.equal((await cs3(`/posts/${target.id}/report`, { method: 'POST', json: { reason: 'spam' } })).status, 400, 'own org cannot report')
assert.equal((await kdt(`/posts/${target.id}/report`, { method: 'POST', json: { reason: 'nope' } })).status, 400, 'reason required')
assert.equal((await kdt(`/posts/${target.id}/report`, { method: 'POST', json: { reason: 'spam', note: 'ad' } })).status, 200)
assert.equal((await kdt(`/posts/${target.id}/report`, { method: 'POST', json: { reason: 'spam' } })).status, 409, 'one report per user per post')
assert.equal((await admin('/admin/moderation/threshold', { method: 'PUT', json: { threshold: 2 } })).status, 200)
await cff(`/posts/${target.id}/report`, { method: 'POST', json: { reason: 'harassment' } })
assert.ok(!(await anon('/posts?public=1')).some((p) => p.id === target.id), 'threshold auto-hides the post')
item = (await queue('?source=report')).find((i) => i.id === target.id)
assert.equal(item.reports.count, 2)
assert.equal(item.reports.reasons.length, 2, 'reasons grouped')
assert.equal((await vcsas(`/admin/moderation/posts/${target.id}/remove`, { method: 'POST', json: { reason: 'x' } })).status, 403, 'needs moderate permission')
assert.equal((await admin(`/admin/moderation/posts/${target.id}/remove`, { method: 'POST', json: {} })).status, 400, 'remove needs a reason')
assert.equal((await admin(`/admin/moderation/posts/${target.id}/remove`, { method: 'POST', json: { reason: 'Spam' } })).status, 200)
assert.ok(!(await queue()).some((i) => i.id === target.id), 'resolved post leaves the open queue')
assert.ok((await queue('?status=resolved')).some((i) => i.id === target.id))
await admin('/admin/moderation/threshold', { method: 'PUT', json: { threshold: 3 } })
console.log('reports ok')

// ---- org view and appeal ----
assert.equal((await kdt('/org/moderation/appeal', { method: 'POST', json: { action_id: 1, body: 'x' } })).status, 404, 'other orgs cannot appeal')
const mod = (await cs3('/org/moderation')).body
const removal = mod.actions.find((a) => a.post_id === target.id && a.action === 'remove')
assert.ok(removal && removal.reason === 'Spam', 'org sees the outcome and reason')
assert.equal((await cs3('/org/moderation/appeal', { method: 'POST', json: { action_id: removal.id, body: 'It was not spam' } })).status, 200)
assert.equal((await cs3('/org/moderation/appeal', { method: 'POST', json: { action_id: removal.id, body: 'again' } })).status, 409, 'one appeal per removal')
const appeal = (await admin('/admin/moderation/appeals')).body.find((a) => a.post_id === target.id)
assert.equal((await admin(`/admin/moderation/appeals/${appeal.id}`, { method: 'POST', json: { decision: 'overturned' } })).status, 200)
assert.ok((await anon('/posts?public=1')).some((p) => p.id === target.id), 'overturned appeal restores the post')
console.log('appeals ok')

// ---- restrict ----
const r2 = await post(cs3, 'Another post ' + Date.now())
await kdt(`/posts/${r2.id}/report`, { method: 'POST', json: { reason: 'spam' } })
assert.equal((await admin(`/admin/moderation/posts/${r2.id}/restrict`, { method: 'POST', json: { days: 1, reason: 'Repeated spam' } })).status, 200)
const f = new FormData(); f.append('body', 'try')
assert.equal((await cs3('/posts', { method: 'POST', form: f })).status, 403, 'restricted org cannot post')
console.log('restrict ok')

// ---- OSA posts in the feed ----
const osaPost = await post(admin, 'OSA news\n\nAccreditation week starts Monday.')
assert.ok(osaPost.id, 'OSA staff post in the feed')
const osaFeed = await anon('/posts?org=osa')
assert.ok(osaFeed.some((p) => p.id === osaPost.id && p.org_id === null && p.org_name === 'Office of Student Affairs'), 'public sees OSA posts as the Office of Student Affairs')
assert.ok(!osaFeed.some((p) => p.org_id !== null), '?org=osa shows only OSA posts')
assert.ok((await anon('/posts')).some((p) => p.id === osaPost.id), 'OSA posts are in the main feed')
assert.equal((await kdt(`/posts/${osaPost.id}`, { method: 'PUT', json: { body: 'hijack' } })).status, 403, 'members cannot edit OSA posts')
assert.equal((await kdt(`/posts/${osaPost.id}/comments`, { method: 'POST', json: { body: 'Noted!' } })).status, 200, 'members comment on OSA posts')
assert.equal((await admin(`/posts/${osaPost.id}`, { method: 'PUT', json: { pinned: true } })).status, 200, 'OSA pins its own post')
assert.equal((await anon('/posts?org=osa'))[0].id, osaPost.id, 'pinned OSA post comes first on its page')
assert.equal((await vcsas(`/posts`, { method: 'POST', form: (() => { const f = new FormData(); f.append('body', 'x'); return f })() })).status, 403, 'staff without notice rights cannot post as OSA')
console.log('osa posts ok')

// ---- notices to organization dashboards ----
const ann = (who, path, fields, method = 'POST') => { const fd = new FormData(); for (const [k, v] of Object.entries(fields)) fd.append(k, v); return who(path, { method, form: fd }) }
assert.equal((await ann(admin, '/admin/announcements', { target: 'all', title: 'x'.repeat(121), body: 'hi' })).status, 400, 'title max 120')
assert.equal((await ann(admin, '/admin/announcements', { target: 'all', title: 'Long', body: 'y'.repeat(1001) })).status, 400, 'body max 1000')
assert.equal((await ann(admin, '/admin/announcements', { target: 'everyone', title: 'T', body: 'b' })).status, 400, 'target checked')
assert.equal((await ann(admin, '/admin/announcements', { target: 'all', title: 'T', body: 'b', link: 'https://evil.example' })).status, 400, 'link must be a portal page')
assert.equal((await ann(admin, '/admin/announcements', { target: 'chosen', title: 'T', body: 'b', org_ids: '[]' })).status, 400, 'chosen needs organizations')
const fake = new Blob(['not an image'], { type: 'application/pdf' })
const fdBad = new FormData(); fdBad.append('target', 'all'); fdBad.append('title', 'T'); fdBad.append('body', 'b'); fdBad.append('image', fake, 'x.pdf')
assert.equal((await admin('/admin/announcements', { method: 'POST', form: fdBad })).status, 400, 'image type checked on the server')
const notices = async (who) => (await who('/org/overview')).body.announcements
const toAll = (await ann(admin, '/admin/announcements', { target: 'all', title: 'Sanitized', link: '/org/files', body: '<p><b>Hi</b><script>alert(1)</script><img src=x onerror=alert(1)><span class="text-lg" style="color:red">big</span></p>' })).body
const got = (await notices(kdt)).find((a) => a.id === toAll.id)
assert.equal(got.body, '<p><b>Hi</b><span class="text-lg">big</span></p>', 'HTML sanitized on the server')
assert.equal(got.link, '/org/files', 'notice keeps its page link')
assert.ok((await notices(cff)).some((a) => a.id === toAll.id), 'all organizations get it')
assert.ok(!('announcements' in await anon('/public')), 'notices are not public')
const draft = (await ann(admin, '/admin/announcements', { target: 'all', title: 'Draft one', body: 'd', action: 'draft' })).body
assert.ok(!(await notices(kdt)).some((a) => a.id === draft.id), 'draft not shown')
const later = (await ann(admin, '/admin/announcements', { target: 'all', title: 'Later', body: 'l', action: 'schedule', publish_at: new Date(Date.now() + 864e5).toISOString() })).body
assert.ok(!(await notices(kdt)).some((a) => a.id === later.id), 'scheduled not live yet')
const toKdt = (await ann(admin, '/admin/announcements', { target: 'chosen', title: 'KDT only', body: 'k', org_ids: '[2]' })).body
assert.ok((await notices(kdt)).some((a) => a.id === toKdt.id), 'chosen org sees it')
assert.ok(!(await notices(cff)).some((a) => a.id === toKdt.id), 'other org does not')
const status = Object.fromEntries((await admin('/admin/orgs')).body.map((o) => [o.id, o.status]))
const byStatus = (await ann(admin, '/admin/announcements', { target: status[2], title: 'By status', body: 's' })).body
assert.ok((await notices(kdt)).some((a) => a.id === byStatus.id), 'org with that status sees it')
assert.equal((await notices(cff)).some((a) => a.id === byStatus.id), status[3] === status[2], 'other statuses do not')
const before = (await admin('/admin/announcements')).body.find((a) => a.id === toKdt.id).publish_at
await new Promise((r) => setTimeout(r, 1100))
assert.equal((await ann(admin, `/admin/announcements/${toKdt.id}`, { target: 'chosen', org_ids: '[2]', title: 'KDT only (edited)', body: 'k2' }, 'PUT')).status, 200)
const after = (await admin('/admin/announcements')).body.find((a) => a.id === toKdt.id)
assert.ok(after.publish_at === before && after.edited_at, 'editing keeps the publish date and marks it edited')
assert.equal((await kdt(`/org/announcements/${toKdt.id}/dismiss`, { method: 'POST' })).status, 200, 'officer hides a notice')
assert.ok(!(await notices(kdt)).some((a) => a.id === toKdt.id), 'hidden notice leaves their Overview')
assert.equal((await cff(`/org/announcements/${toKdt.id}/dismiss`, { method: 'POST' })).status, 404, 'cannot hide a notice not aimed at you')
assert.equal((await ann(kdt, '/admin/announcements', { target: 'all', title: 'x', body: 'y' })).status, 401, 'organizations cannot send notices')
assert.equal((await admin(`/admin/announcements/${toKdt.id}`, { method: 'DELETE' })).status, 200)
console.log('announcements ok')

// ---- password reset links ----
const staffReset = (await admin('/admin/staff/5/reset', { method: 'POST' })).body
assert.ok(staffReset.link && !('password' in staffReset), 'staff reset gives a link, not a password')
assert.equal((await vcsas('/admin/staff/5/reset', { method: 'POST' })).status, 403)
const leadReset = (await admin('/admin/orgs/3/reset-password', { method: 'POST' })).body
assert.ok(leadReset.link && !('password' in leadReset), 'leader reset gives a link')
console.log('resets ok')

// ---- logs ----
const adminLog = (await admin('/admin/logs?action=moderation')).body
assert.ok(adminLog.items.length && adminLog.items.every((l) => l.action.startsWith('moderation.')), 'admin log filters by action type')
assert.ok(adminLog.items.some((l) => l.ip && l.actor_role), 'entries store IP and role')
assert.ok((await admin('/admin/logs?action=staff.reset')).body.items.length === 1)
assert.ok(!(await admin('/admin/logs')).body.items.some((l) => l.action === 'post.create' && l.org_id), 'org posts stay out of the admin log (OSA\'s own posts belong there)')
const orgLog = (await cs3('/org/logs')).body
assert.ok(orgLog.items.some((l) => l.action === 'post.create') && orgLog.items.some((l) => l.action === 'moderation.remove'), 'org log has its posts and moderation outcomes')
assert.ok(orgLog.items.every((l) => !('ip' in l)) && !orgLog.items.some((l) => l.org_id !== 1), 'org log is scoped and hides IPs')
assert.ok((await cs3('/org/logs?from=2000-01-01&to=2000-01-02')).body.items.length === 0, 'date filter')
assert.equal((await admin('/admin/logs?page=2')).body.page, 2)
const all = JSON.stringify((await admin('/admin/logs')).body)
assert.ok(!/Check-pass|Another-pass|password_hash/.test(all), 'no passwords in the log')
console.log('logs ok')

// ---- comment and react as the page or as yourself ----
assert.ok('org_logo' in (await cs3('/me')).body.user, 'session carries the org logo')
const idPost = await post(kdt, 'Identity check post')
await cs3(`/posts/${idPost.id}/comments`, { method: 'POST', json: { body: 'As the page' } })
await cs3(`/posts/${idPost.id}/comments`, { method: 'POST', json: { body: 'As myself', as: 'me' } })
await cs3(`/posts/${idPost.id}/react`, { method: 'POST', json: { kind: 'like', as: 'me' } })
const seen = (await cs3('/posts?org=2')).body.find((p) => p.id === idPost.id)
assert.deepEqual(seen.comments.map((c) => [c.body, c.as_org]), [['As the page', 1], ['As myself', 0]], 'president picks page or self')
assert.equal(seen.reactions[0].name, 'Juan Dela Cruz', 'reaction as self shows the person')
const orgsAs = (await cs3('/me/speak-as')).body
assert.deepEqual(orgsAs.map((o) => o.id), [1], 'president speaks as their own org')
await cs3(`/posts/${idPost.id}/comments`, { method: 'POST', json: { body: 'As another org', as: 2 } })
assert.equal((await cs3('/posts?org=2')).body.find((p) => p.id === idPost.id).comments.at(-1).org_id, 1, 'cannot speak as an org you are not in')
console.log('speak as ok')

// ---- staff comment badges: the role's office, else OSA ----
await vcsas(`/posts/${idPost.id}/comments`, { method: 'POST', json: { body: 'From VCSAS' } })
await admin(`/posts/${idPost.id}/comments`, { method: 'POST', json: { body: 'From OSA' } })
const badges = (await anon('/posts?org=2')).find((p) => p.id === idPost.id).comments.map((c) => [c.body, c.badge])
assert.deepEqual(badges.slice(-2), [['From VCSAS', 'VCSAS'], ['From OSA', 'OSA']], 'staff badge per office')
assert.ok(badges.slice(0, 2).every(([, b]) => b === null), 'org comments carry no staff badge')
assert.equal((await admin('/admin/roles/5', { method: 'PUT', json: { badge: '<b>x' } })).status, 400, 'badge is letters only')
console.log('badges ok')

// ---- role colors and the role's member list ----
const staffRole = (await admin('/admin/roles')).body.find((r) => r.name === 'Staff')
assert.equal((await admin('/admin/roles/' + staffRole.id, { method: 'PUT', json: { color: '#2563EB' } })).status, 200)
assert.equal((await admin('/admin/roles')).body.find((r) => r.id === staffRole.id).color, '#2563EB', 'role color saved')
assert.equal((await admin('/admin/roles/' + staffRole.id, { method: 'PUT', json: { color: 'red;x' } })).status, 400, 'bad color refused')
const ppl = (await admin('/admin/roles/people')).body
assert.ok(ppl.some((p) => p.role_id === staffRole.id) && !('password_hash' in ppl[0]), 'people list: names and roles only')
console.log('role colors ok\nfeature checks passed')
