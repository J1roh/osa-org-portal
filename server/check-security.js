// Security check: no response carries a password hash, and Personal Data Sheets / personal details reach only authorized roles.
// Adds a test member with a PDS, so run it against a scratch database, e.g.:
//   set DB_NAME=osa_scratch&& npm run db && set PORT=5181&& node server/index.js   (then, in another terminal)
//   set BASE=http://localhost:5181&& node server/check-security.js
import assert from 'node:assert/strict'
process.loadEnvFile(new URL('../.env', import.meta.url))
const BASE = (process.env.BASE || 'http://localhost:5181') + '/api'
const HASH = /[0-9a-f]{32}:[0-9a-f]{128}|\$2[aby]\$\d\d\$[./A-Za-z0-9]{53}/ // scrypt (legacy) or bcrypt

async function session(username, password) {
  const r = await fetch(BASE + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password }) })
  assert.equal(r.status, 200, `login ${username}`)
  const sid = r.headers.get('set-cookie').split(';')[0]
  return async (path, opts = {}) => {
    const res = await fetch(BASE + path, { ...opts, headers: { cookie: sid, ...(opts.json ? { 'content-type': 'application/json' } : {}) }, body: opts.json ? JSON.stringify(opts.json) : opts.body })
    const body = await res.text()
    assert.ok(!body.includes('password_hash') && !body.includes('token_hash') && !HASH.test(body), `${path} leaks a password or token hash`)
    return { status: res.status, body: res.headers.get('content-type')?.includes('json') ? JSON.parse(body) : body }
  }
}
const { SEED_ADMIN_PASSWORD: adminPw, SEED_DEMO_PASSWORD: demoPw } = process.env
const leader = await session('2023300101', demoPw), superadmin = await session('superadmin', adminPw), vcsas = await session('vcsas', demoPw)

// Leader adds a plain Member with a PDS and issues them a sign-in
const form = new FormData()
form.append('full_name', `Security Check ${Date.now()}`)
form.append('student_id', String(Date.now()).slice(-10))
form.append('pds', new Blob(['%PDF-1.4 test'], { type: 'application/pdf' }), 'pds.pdf')
const { body: { id: memberId } } = await leader('/org/members', { method: 'POST', body: form })
const pdsId = (await leader('/org/members')).body.find((m) => m.id === memberId).pds_file_id
const creds = (await leader(`/org/members/${memberId}/login`, { method: 'POST', json: { username: `sec${memberId}` } })).body
// The leader gets a one-time link, never a password
assert.ok(!('password' in creds) && /\/set-password\/[\w-]{40,}$/.test(creds.link), 'sign-in issue returns a link, not a password')
const token = creds.link.split('/').pop(), pub = (p, o) => fetch(BASE + p, { ...o, headers: { 'content-type': 'application/json' } })
assert.equal((await pub('/password-link/' + token, { method: 'POST', body: JSON.stringify({ password: 'short' }) })).status, 400, 'weak password refused')
const pw1 = 'Check-pass-2026!'
assert.equal((await pub('/password-link/' + token, { method: 'POST', body: JSON.stringify({ password: pw1 }) })).status, 200, 'link sets the password')
assert.equal((await pub('/password-link/' + token)).status, 404, 'link is single-use')
const member = await session(creds.username, pw1)
// Self change: needs the current password, signs out other sessions
const other = await session(creds.username, pw1)
assert.equal((await member('/me/password', { method: 'PUT', json: { current: 'wrong', password: 'Another-pass-2026!' } })).status, 403, 'wrong current password refused')
assert.equal((await member('/me/password', { method: 'PUT', json: { current: pw1, password: 'Another-pass-2026!' } })).status, 200, 'own password changed')
assert.equal((await other('/me')).body.user, null, 'other session signed out after a change')
assert.ok((await member('/me')).body.user, 'current session kept')

assert.equal((await leader(`/files/${pdsId}`)).status, 200, 'leader (view.members) opens a PDS')
assert.equal((await member(`/files/${pdsId}`)).status, 200, 'a member opens their own PDS')
assert.equal((await member('/org/members')).status, 403, 'plain Member cannot list members')
assert.equal((await superadmin(`/files/${pdsId}`)).status, 200, 'Super Admin (view.pds) opens a PDS')
assert.equal((await vcsas(`/files/${pdsId}`)).status, 403, 'VCSAS (no view.pds) cannot open a PDS')
const seen = (await vcsas('/admin/orgs/1/members')).body
assert.ok(seen.length && seen.every((m) => !('student_id' in m || 'email' in m || 'pds_file_id' in m)), 'VCSAS sees no personal details')
assert.ok((await superadmin('/admin/orgs/1/members')).body.some((m) => 'student_id' in m), 'Super Admin sees personal details')

// A second member's PDS stays closed to the first
const form2 = new FormData()
form2.append('full_name', `Security Check B ${Date.now()}`)
form2.append('pds', new Blob(['%PDF-1.4 test'], { type: 'application/pdf' }), 'pds.pdf')
const otherId = (await leader('/org/members', { method: 'POST', body: form2 })).body.id
const otherPds = (await leader('/org/members')).body.find((m) => m.id === otherId).pds_file_id
assert.equal((await member(`/files/${otherPds}`)).status, 403, "a plain Member cannot open another member's PDS")

// Every read endpoint, for every kind of account: the hash check runs inside session()
for (const [who, paths] of [
  [leader, ['/me', '/org/overview', '/org/members', '/org/roles', '/org/logs', '/posts', '/lookups']],
  [member, ['/me', '/org/overview', '/posts']],
  [superadmin, ['/me', '/admin/overview', '/admin/orgs', '/admin/orgs/1/members', '/admin/staff', '/admin/roles', '/admin/logs', '/admin/announcements', '/admin/venues', '/posts']],
]) for (const p of paths) await who(p)
for (const p of ['/public', '/public/orgs/1', '/posts?public=1']) { const t = await (await fetch(BASE + p)).text(); assert.ok(!HASH.test(t) && !t.includes('password_hash'), p) }
console.log('security check passed')
