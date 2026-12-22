// `npm test`: end-to-end check of the main rules against a running server on a freshly seeded DB.
process.loadEnvFile(new URL('../.env', import.meta.url))
// Run `npm run db` then `npm run dev` first. Prints PASS/FAIL per rule.
const BASE = process.env.BASE || 'http://localhost:5173/api'
let fails = 0

async function session(username, password) {
  const r = await fetch(`${BASE}/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }) })
  if (!r.ok) throw new Error(`login ${username} failed`)
  const sid = r.headers.get('set-cookie').split(';')[0]
  return async (path, { method = 'GET', body, form } = {}) => {
    const res = await fetch(BASE + path, { method, headers: { cookie: sid, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: form || (body && JSON.stringify(body)) })
    return { status: res.status, data: await res.json().catch(() => null) }
  }
}
const check = (name, ok) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`); if (!ok) fails++ }
const pdf = () => { const f = new FormData(); f.append('file', new Blob(['%PDF-1.4 test'], { type: 'application/pdf' }), 'test.pdf'); return f }

const leader = await session('2023300101', process.env.SEED_DEMO_PASSWORD)
const swdu = await session('swdu.head', process.env.SEED_DEMO_PASSWORD)
const director = await session('osa.director', process.env.SEED_DEMO_PASSWORD)
const vcsas = await session('vcsas', process.env.SEED_DEMO_PASSWORD)
const staff = await session('osa.staff', process.env.SEED_DEMO_PASSWORD)

// Public listing: accredited orgs only
const pub = await (await fetch(`${BASE}/public`)).json()
check('public list hides pending orgs', pub.orgs.every((o) => o.name !== 'Campus Faith Fellowship'))
check('published event shows publicly', pub.events.some((e) => e.title === 'CS Week 2027: Hackathon'))

// Strict venue
const day = new Date(Date.now() + 10 * 864e5).toISOString().slice(0, 10)
const base = { title: 'Check Activity', activity_type: 'organization', location: 'in', start_date: day, end_date: day }
check('free-text venue rejected', (await leader('/org/activities', { method: 'POST', body: { ...base, venue_name: 'cafet' } })).status === 400)
check('unlisted venue allowed when flagged', (await leader('/org/activities', { method: 'POST', body: { ...base, venue_name: 'Room 305', venue_unlisted: true } })).status === 200)
check('outside campus needs a pin', (await leader('/org/activities', { method: 'POST', body: { ...base, location: 'out', venue_name: 'Gaisano' } })).status === 400)
const { data: { id } } = await leader('/org/activities', { method: 'POST', body: { ...base, venue_name: 'Cafet Hall' } })

// Routing: SWDU -> Director (publishes) -> VCSAS
check('director cannot skip SWDU step', (await director(`/admin/activities/${id}/decide`, { method: 'POST', body: { action: 'approve' } })).status === 403)
// Rule R2 (fn_missing_documents): no approval until every required document is approved
check('approve blocked while documents are missing', (await swdu(`/admin/activities/${id}/decide`, { method: 'POST', body: { action: 'approve' } })).status === 400)
for (const name of ['LIB (Line-Item Budget)', 'Program Design', 'SARF (Student Activity Request Form)']) {
  const f = pdf(); f.append('requirement_name', name); f.append('activity_id', id)
  const { data: { id: sid } } = await leader('/org/submissions', { method: 'POST', form: f })
  await staff(`/admin/submissions/${sid}`, { method: 'PUT', body: { status: 'approved' } })
}
check('SWDU endorses', (await swdu(`/admin/activities/${id}/decide`, { method: 'POST', body: { action: 'approve' } })).status === 200)
check('reject needs a reason', (await director(`/admin/activities/${id}/decide`, { method: 'POST', body: { action: 'reject', reason: '  ' } })).status === 400)
check('director approves', (await director(`/admin/activities/${id}/decide`, { method: 'POST', body: { action: 'approve' } })).status === 200)
check('event public after final OSA approval', (await (await fetch(`${BASE}/public`)).json()).events.some((e) => e.id === id))
check('VCSAS approves', (await vcsas(`/admin/activities/${id}/decide`, { method: 'POST', body: { action: 'approve' } })).status === 200)
check('activity approved', (await leader(`/org/activities/${id}`)).data.status === 'approved')
check('org notified at each step', (await leader('/org/overview')).data.notifications.filter((n) => n.message.includes('Check Activity')).length >= 3)

// Files
const sub = await leader('/org/submissions', { method: 'POST', form: pdf() })
check('submission needs a known requirement', sub.status === 400)
const f = pdf(); f.append('requirement_name', 'CBL')
const s = await leader('/org/submissions', { method: 'POST', form: f })
check('file submitted', s.status === 200)
check('staff sets To Revise', (await staff(`/admin/submissions/${s.data.id}`, { method: 'PUT', body: { status: 'to_revise', remarks: 'Unsigned' } })).status === 200)
check('encoder-level staff cannot route activities', (await staff(`/admin/activities/${id}/decide`, { method: 'POST', body: { action: 'approve' } })).status === 403)

// Roles: rank + permission rules
const roles = (await leader('/org/roles')).data
const secretary = roles.find((r) => r.name === 'Secretary')
check('leader creates a role', (await leader('/org/roles', { method: 'POST', body: { name: 'Treasurer', rank_no: 3, perms: ['act.files_submit'] } })).status === 200)
check('action without view is dropped', (await leader('/org/roles')).data.find((r) => r.name === 'Treasurer').perms.length === 0)
check('top role cannot be deleted', (await leader(`/org/roles/${roles.find((r) => r.is_system).id}`, { method: 'DELETE' })).status === 403)
const members = (await leader('/org/members')).data
const lead = members.find((m) => m.is_system)
check('top leader cannot be demoted', (await leader(`/org/members/${lead.id}/role`, { method: 'PUT', body: { role_id: secretary.id } })).status === 403)
check('member needs a PDS PDF', (await leader('/org/members', { method: 'POST', body: { full_name: 'No PDS' } })).status === 400)
check('change log records role changes', (await leader('/org/logs')).data.items.some((l) => l.action === 'role.create'))

// Documented rules added in migration 021 (Data Analyst AP-01, DB-07, DB-08)
const pending = await session('2023300121', process.env.SEED_DEMO_PASSWORD)
check('pending organization cannot propose an activity', (await pending('/org/activities', { method: 'POST', body: { ...base, venue_name: 'Cafet Hall' } })).status === 403)
const past = (await leader('/org/activities')).data.list.find((a) => a.title === 'Freshmen Coding Bootcamp')
const neg = new FormData(); neg.append('summary', 'x'); neg.append('participants', '-5')
check('report participants cannot be negative', (await leader(`/org/activities/${past.id}/report`, { method: 'POST', form: neg })).status === 400)
check('organization type must be a documented type', (await director('/admin/orgs', { method: 'POST', body: { name: 'Type Check Org', leader_name: 'A B', leader_username: 'type.check', org_type: 'gaming' } })).status === 400)

console.log(fails ? `\n${fails} check(s) failed` : '\nAll checks passed')
process.exit(fails ? 1 : 0)
