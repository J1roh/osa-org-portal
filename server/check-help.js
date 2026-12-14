// Help center checks: public reads, staff-only writes, sanitizing, unique links, permission gate. Run against a scratch DB.
//   BASE=http://localhost:5181 node server/check-help.js
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const BASE = process.env.BASE || 'http://localhost:5173'
const env = Object.fromEntries(readFileSync(new URL('../.env', import.meta.url), 'utf8').split(/\r?\n/).filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]))
async function session(username, password) {
  const r = await fetch(`${BASE}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password }) })
  assert.equal(r.status, 200, `login ${username}`)
  const cookie = r.headers.get('set-cookie').split(';')[0]
  return (path, method = 'GET', body) => fetch(`${BASE}/api${path}`, { method, headers: { cookie, 'content-type': 'application/json' }, body: body && JSON.stringify(body) })
}
const guest = (path, method = 'GET', body) => fetch(`${BASE}/api${path}`, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) })

// public
const list = await (await guest('/help')).json()
assert.ok(list.length >= 10 && list.every((a) => a.section && a.slug && a.title && !('body' in a)), 'public list')
assert.equal((await guest('/help/accounts/get-an-account')).status, 200)
assert.equal((await guest('/help/accounts/nope')).status, 404)
// guests and org members cannot write
assert.equal((await guest('/admin/help', 'POST', { section: 'accounts', title: 'x', body: 'y' })).status, 401)
const member = await session('2023300101', env.SEED_DEMO_PASSWORD)
assert.equal((await member('/admin/help', 'POST', { section: 'accounts', title: 'x', body: 'y' })).status, 401)

const admin = await session('superadmin', env.SEED_ADMIN_PASSWORD)
// create: scripts and handlers stripped, safe links kept, javascript: links dropped
let r = await admin('/admin/help', 'POST', { section: 'accounts', title: 'Check article', body: '<h2>Hi</h2><p onclick="x()">Text <a href="/help">in</a> <a href="javascript:alert(1)">bad</a></p><script>alert(1)</script>' })
assert.equal(r.status, 200, await r.clone().text())
const made = await r.json()
assert.equal(made.slug, 'check-article')
const got = await (await guest('/help/accounts/check-article')).json()
assert.ok(got.body.includes('<h2>Hi</h2>') && got.body.includes('<a href="/help">in</a>'), 'keeps headings and site links')
assert.ok(!/script|onclick|javascript/.test(got.body), 'strips scripts, handlers and javascript: links')
// duplicate link name in the same topic is refused; bad topic refused
assert.equal((await admin('/admin/help', 'POST', { section: 'accounts', title: 'Check article', body: '<p>x</p>' })).status, 400)
assert.equal((await admin('/admin/help', 'POST', { section: 'nope', title: 'Other', body: '<p>x</p>' })).status, 400)
// edit, then delete; both land in the admin log
assert.equal((await admin(`/admin/help/${made.id}`, 'PUT', { ...made, title: 'Check article edited', body: '<p>New</p>' })).status, 200)
assert.equal((await guest('/help/accounts/check-article')).status, 200, 'link name kept on edit')
assert.equal((await admin(`/admin/help/${made.id}`, 'DELETE')).status, 200)
assert.equal((await guest('/help/accounts/check-article')).status, 404)
const logs = await (await admin('/admin/logs?action=help')).json()
assert.deepEqual(logs.items.slice(0, 3).map((l) => l.action), ['help.delete', 'help.edit', 'help.create'])
// the dedicated staff role exists with the edit permission
const roles = await (await admin('/admin/roles')).json()
assert.ok(roles.some((x) => x.name === 'Help editor' && x.perms.includes('act.help_edit')), 'Help editor role exists')
// the editor's richer formats survive; outside links open safely in a new tab
r = await admin('/admin/help', 'POST', { section: 'accounts', title: 'Format check', body: '<blockquote class="callout">Note</blockquote><pre>x  y</pre><p class="subtext">s</p><span class="spoiler">x</span><span class="evil">e</span><a href="https://ex.com">o</a>' })
const fmt = await (await guest('/help/accounts/format-check')).json()
assert.ok(fmt.body.includes('<blockquote class="callout">') && fmt.body.includes('<pre>x  y</pre>') && fmt.body.includes('class="subtext"') && fmt.body.includes('class="spoiler"'), 'keeps callout, code block, small text, spoiler')
assert.ok(!fmt.body.includes('evil') && fmt.body.includes('rel="noopener nofollow ugc"'), 'drops unknown classes, outside links get rel')
await admin(`/admin/help/${(await r.json()).id}`, 'DELETE')
// related articles: picked ids are kept (unknown ids dropped), empty means automatic
const [one, two] = await (await guest("/help")).json()
const rel = await admin(`/admin/help/${one.id}`, 'PUT', { ...(await (await admin(`/admin/help/${one.id}`)).json()), related: `${two.id},999999,${one.id}` })
assert.equal(rel.status, 200); assert.equal((await rel.json()).related, String(two.id), 'keeps real ids, drops unknown and itself')
assert.equal((await (await guest(`/help/${one.section}/${one.slug}`)).json()).related, String(two.id))
await admin(`/admin/help/${one.id}`, 'PUT', { ...(await (await admin(`/admin/help/${one.id}`)).json()), related: '' })

// checklists: add, rename carries submissions' name, move, delete; settings permission needed
const req = (await (await admin('/lookups')).json()).requirements
const cnt = req.filter((r) => r.category === 'activity_in').length
assert.equal((await admin('/admin/requirements', 'POST', { name: 'Check req', category: 'activity_in' })).status, 200)
assert.equal((await admin('/admin/requirements', 'POST', { name: 'Check req', category: 'activity_in' })).status, 400, 'no duplicates in one checklist')
assert.equal((await admin('/admin/requirements', 'POST', { name: 'x', category: 'nope' })).status, 400)
let rows = (await (await admin('/lookups')).json()).requirements.filter((r) => r.category === 'activity_in')
assert.equal(rows.length, cnt + 1); const added = rows.at(-1); assert.equal(added.name, 'Check req')
assert.equal((await admin(`/admin/requirements/${added.id}`, 'PUT', { move: -1 })).status, 200)
rows = (await (await admin('/lookups')).json()).requirements.filter((r) => r.category === 'activity_in')
assert.equal(rows.at(-2).id, added.id, 'moved up one')
assert.equal((await admin(`/admin/requirements/${added.id}`, 'PUT', { name: 'Check req 2' })).status, 200)
assert.equal((await admin(`/admin/requirements/${added.id}`, 'DELETE')).status, 200)
assert.equal((await (await admin('/lookups')).json()).requirements.filter((r) => r.category === 'activity_in').length, cnt)
assert.equal((await guest('/admin/requirements', 'POST', { name: 'y', category: 'activity_in' })).status, 401)

console.log('help checks passed')
