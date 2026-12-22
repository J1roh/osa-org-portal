// Posts API end-to-end check against a running server on a fresh seed (npm run db first, on a scratch DB_NAME). Leaves a test post behind; reseed after.
import assert from 'node:assert/strict'
process.loadEnvFile(new URL('../.env', import.meta.url))
import { readFileSync } from 'node:fs'
const B = process.env.BASE || 'http://localhost:5173/api'
const login = async (username, password) => {
  const r = await fetch(B + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password }) })
  assert.equal(r.status, 200, 'login ' + username)
  const sid = r.headers.get('set-cookie').split(';')[0]
  return async (path, { method = 'GET', body, form } = {}) => {
    const res = await fetch(B + path, { method, headers: { cookie: sid, ...(body ? { 'content-type': 'application/json' } : {}) }, body: form || (body ? JSON.stringify(body) : undefined) })
    return { status: res.status, data: await res.json().catch(() => null) }
  }
}
const anon = async (path) => { const r = await fetch(B + path); return { status: r.status, data: await r.json().catch(() => null) } }
const cs3 = await login('2023300101', process.env.SEED_DEMO_PASSWORD), kdt = await login('2023300111', process.env.SEED_DEMO_PASSWORD), osa = await login('superadmin', process.env.SEED_ADMIN_PASSWORD)
const cff = await login('2023300121', process.env.SEED_DEMO_PASSWORD) // pending org

// seeded post shows publicly with photos, reactions, comment thread; no actor ids leak
let pub = await anon('/posts?org=1')
// other check scripts may add posts first, so find the seeded one by its text and compare counts with this starting point
const publicCount = pub.data.length, seed = pub.data.find((p) => p.body.startsWith('Freshmen Coding Bootcamp'))
assert.ok(seed && publicCount >= 2, 'seeded CS3 posts are public')
assert.equal(seed.photos.length, 2); assert.equal(seed.reactions.length, 2); assert.equal(seed.comments.length, 2)
assert.ok(!JSON.stringify(pub.data).includes('"actor"'), 'actor ids hidden')
assert.equal(seed.can.interact, false)
assert.equal((await fetch(B + '/posts/photo/' + seed.photos[0])).status, 200)

// create with photo; non-image rejected
const form = new FormData(); form.append('body', 'Test post https://ustp.edu.ph'); form.append('photos', new Blob([readFileSync(new URL('./seed-media/cs3-logo.png', import.meta.url))], { type: 'image/png' }), 'a.png')
const made = await cs3('/posts', { method: 'POST', form }); assert.equal(made.status, 200, JSON.stringify(made.data))
const bad = new FormData(); bad.append('body', 'x'); bad.append('photos', new Blob(['%PDF-1'], { type: 'application/pdf' }), 'a.pdf')
assert.equal((await cs3('/posts', { method: 'POST', form: bad })).status, 400)

// site-wide upload rules: fake bytes, wrong extension, mime that disagrees, oversize; rejected files are not kept
const { readdirSync } = await import('node:fs')
const kept = () => readdirSync(new URL('../uploads/', import.meta.url)).length, before = kept()
const tryPhoto = async (blob, name) => { const f = new FormData(); f.append('body', 'x'); f.append('photos', blob, name); return cs3('/posts', { method: 'POST', form: f }) }
let r = await tryPhoto(new Blob(['%PDF-1.4 not a picture'], { type: 'image/png' }), 'fake.png'); assert.equal(r.status, 400); assert.match(r.data.error, /not a real PNG/)
r = await tryPhoto(new Blob(['GIF89a'], { type: 'image/gif' }), 'a.gif'); assert.equal(r.status, 400); assert.match(r.data.error, /not allowed/)
r = await tryPhoto(new Blob([readFileSync(new URL('./seed-media/cs3-logo.png', import.meta.url))], { type: 'image/jpeg' }), 'a.png'); assert.equal(r.status, 400); assert.match(r.data.error, /doesn't match/)
r = await tryPhoto(new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), new Uint8Array(6 * 1024 * 1024)], { type: 'image/png' }), 'big.png'); assert.equal(r.status, 400); assert.match(r.data.error, /too big/)
r = await tryPhoto(new Blob([new Uint8Array(11 * 1024 * 1024)], { type: 'image/png' }), 'huge.png'); assert.equal(r.status, 400); assert.match(r.data.error, /up to 5 MB/)
assert.equal(kept(), before, 'rejected uploads are deleted')
assert.equal((await kdt(`/posts/${made.data.id}`, { method: 'PUT', body: { body: 'hijack' } })).status, 403, 'other org cannot edit')

// photo layout preset and per-photo captions: saved, reordered, validated
const png = () => new Blob([readFileSync(new URL('./seed-media/cs3-logo.png', import.meta.url))], { type: 'image/png' })
const two = new FormData(); two.append('body', 'Two photos'); two.append('photos', png(), 'a.png'); two.append('photos', png(), 'b.png')
two.append('layout', 'left'); two.append('captions', JSON.stringify(['First caption', '']))
const duo = await cs3('/posts', { method: 'POST', form: two }); assert.equal(duo.status, 200, JSON.stringify(duo.data))
let dp = (await cs3('/posts?org=1')).data.find((p) => p.id === duo.data.id)
assert.equal(dp.layout, 'left'); assert.deepEqual(dp.captions, ['First caption', ''])
assert.equal((await cs3(`/posts/${dp.id}`, { method: 'PUT', body: { layout: 'grid', photos: [{ name: dp.photos[1], caption: 'Now first' }, { name: dp.photos[0], caption: 'First caption' }] } })).status, 200)
const dp2 = (await cs3('/posts?org=1')).data.find((p) => p.id === dp.id)
assert.equal(dp2.layout, 'grid'); assert.deepEqual(dp2.photos, [dp.photos[1], dp.photos[0]]); assert.deepEqual(dp2.captions, ['Now first', 'First caption'])
assert.equal((await cs3(`/posts/${dp.id}`, { method: 'PUT', body: { layout: 'diagonal' } })).status, 400, 'unknown layout refused')
assert.equal((await cs3(`/posts/${dp.id}`, { method: 'PUT', body: { photos: [{ name: dp.photos[0], caption: 'x' }] } })).status, 400, 'photo list must match')
assert.equal((await kdt(`/posts/${dp.id}`, { method: 'PUT', body: { layout: 'top' } })).status, 403, 'other org cannot change layout')
// each photo has its own reactions, apart from the post's; they follow the photo when reordered; anonymous gets 401
assert.equal((await kdt(`/posts/${dp.id}/photos/${dp.photos[1]}/react`, { method: 'POST', body: { kind: 'love' } })).status, 200)
let dp3 = (await anon('/posts?org=1')).data.find((p) => p.id === dp.id)
assert.deepEqual(dp3.photo_reactions.map((l) => l.map((r) => r.kind)), [['love'], []]); assert.equal(dp3.reactions.length, 0)
assert.equal((await kdt(`/posts/${dp.id}/photos/nope.png/react`, { method: 'POST', body: { kind: 'love' } })).status, 404)
assert.equal((await fetch(B + `/posts/${dp.id}/photos/${dp.photos[1]}/react`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"kind":"like"}' })).status, 401)
assert.equal((await kdt(`/posts/${dp.id}/photos/${dp.photos[1]}/react`, { method: 'POST', body: { kind: null } })).status, 200)
dp3 = (await anon('/posts?org=1')).data.find((p) => p.id === dp.id); assert.deepEqual(dp3.photo_reactions, [[], []])
await cs3(`/posts/${dp.id}`, { method: 'DELETE' })

// reactions: set, change, remove
const id = made.data.id
assert.equal((await kdt(`/posts/${id}/react`, { method: 'POST', body: { kind: 'love' } })).status, 200)
assert.equal((await kdt(`/posts/${id}/react`, { method: 'POST', body: { kind: 'wow' } })).status, 200)
assert.equal((await kdt(`/posts/${id}/react`, { method: 'POST', body: { kind: 'angry' } })).status, 400)
let mineView = (await kdt('/posts?org=1')).data.find((p) => p.id === id)
assert.deepEqual(mineView.reactions.map((r) => [r.kind, r.mine]), [['wow', true]])

// comment + reply + notifications
const c1 = await kdt(`/posts/${id}/comments`, { method: 'POST', body: { body: 'Nice one!' } }); assert.equal(c1.status, 200)
const r1 = await osa(`/posts/${id}/comments`, { method: 'POST', body: { body: 'Great work.', parent_id: c1.data.id } }); assert.equal(r1.status, 200)
assert.equal((await osa(`/posts/${id}/comments`, { method: 'POST', body: { body: 'deep', parent_id: r1.data.id } })).status, 400, 'no reply to a reply')
const notes = (await cs3('/org/overview')).data.notifications.map((n) => n.message)
assert.ok(notes.some((m) => m.startsWith('Kalambuan Dance Troupe commented')), 'cs3 notified')
assert.ok((await kdt('/org/overview')).data.notifications.some((n) => n.message.startsWith('Office of Student Affairs replied')), 'kdt notified of reply')
// comment rights: author edits, other org cannot delete, post org can
assert.equal((await cs3(`/comments/${c1.data.id}`, { method: 'PUT', body: { body: 'x' } })).status, 403)
assert.equal((await kdt(`/comments/${c1.data.id}`, { method: 'PUT', body: { body: 'Nice one!!' } })).status, 200)
assert.equal((await cff(`/comments/${c1.data.id}`, { method: 'DELETE' })).status, 403)
assert.equal((await cs3(`/comments/${r1.data.id}`, { method: 'DELETE' })).status, 200)

// OSA hides: gone publicly, org still sees it with reason, no interaction while hidden, restore brings it back
assert.equal((await kdt(`/posts/${id}/hide`, { method: 'POST', body: { reason: 'x' } })).status, 401)
assert.equal((await osa(`/posts/${id}/hide`, { method: 'POST', body: {} })).status, 400)
assert.equal((await osa(`/posts/${id}/hide`, { method: 'POST', body: { reason: 'Contains private info' } })).status, 200)
assert.ok(!(await anon('/posts?org=1')).data.some((p) => p.id === id), 'hidden from public')
assert.equal((await cs3('/posts?org=1')).data.find((p) => p.id === id).hidden_reason, 'Contains private info')
assert.equal((await kdt(`/posts/${id}/react`, { method: 'POST', body: { kind: 'like' } })).status, 404)
assert.ok((await osa('/posts?hidden=1')).data.some((p) => p.id === id), 'OSA sees the removed post')
assert.ok(!(await osa('/posts?org=1')).data.some((p) => p.id === id), 'removed post off OSA feed')
assert.ok((await cs3('/org/overview')).data.notifications.some((n) => n.message.includes('Reason: Contains private info')))
// org hides the removed post from its own feed; OSA still sees it; restore clears the dismissal
assert.equal((await cs3(`/posts/${id}`, { method: 'PUT', body: { dismissed: true } })).status, 200)
assert.ok(!(await cs3('/posts?org=1')).data.some((p) => p.id === id), 'dismissed post leaves org feed')
assert.ok((await osa('/posts?hidden=1')).data.some((p) => p.id === id), 'OSA still sees dismissed post')
assert.equal((await osa(`/posts/${id}/hide`, { method: 'POST', body: { restore: true } })).status, 200)
assert.ok((await anon('/posts?org=1')).data.some((p) => p.id === id))
assert.ok((await cs3('/posts?org=1')).data.some((p) => p.id === id), 'restored post back in org feed')
assert.equal((await cs3(`/posts/${id}`, { method: 'PUT', body: { dismissed: true } })).status, 400, 'only removed posts can be dismissed')

// pending org: its posts stay off the public feed
const f2 = new FormData(); f2.append('body', 'Pending org post')
const pend = await cff('/posts', { method: 'POST', form: f2 }); assert.equal(pend.status, 200)
assert.ok(!(await anon('/posts')).data.some((p) => p.id === pend.data.id))
assert.ok((await cff('/posts?org=3')).data.some((p) => p.id === pend.data.id))
assert.equal((await kdt(`/posts/${pend.data.id}/react`, { method: 'POST', body: { kind: 'like' } })).status, 404)

// pin + delete
assert.equal((await cs3(`/posts/${id}`, { method: 'PUT', body: { pinned: true } })).status, 200)
assert.equal((await anon('/posts?org=1')).data[0].id, id)
assert.equal((await cs3(`/posts/${id}`, { method: 'DELETE' })).status, 200)
assert.equal((await anon('/posts?org=1')).data.length, publicCount, 'deleted post is gone')
// reposts: OSA and other orgs share a public post into their own page; the org hears about it
const share = (who, shared_post_id, body = '') => { const f = new FormData(); f.append('body', body); f.append('shared_post_id', shared_post_id); return who('/posts', { method: 'POST', form: f }) }
const byOsa = await share(osa, seed.id, 'Great work, CS3!'); assert.equal(byOsa.status, 200, JSON.stringify(byOsa.data))
let rp = (await anon('/posts?org=osa')).data.find((p) => p.id === byOsa.data.id)
assert.equal(rp.shared.id, seed.id); assert.equal(rp.shared.org_name, seed.org_name); assert.equal(rp.shared.photos.length, 2, 'repost carries the original')
assert.ok((await cs3('/org/overview')).data.notifications.some((n) => n.message.startsWith('OSA reposted your post')), 'original org notified')
const again = await share(kdt, byOsa.data.id); assert.equal(again.status, 200, 'repost with no note')
assert.equal((await anon('/posts?org=2')).data.find((p) => p.id === again.data.id).shared.id, seed.id, 'a repost of a repost shares the original')
assert.equal((await share(kdt, 999999)).status, 404, 'missing post cannot be shared')
const tmp = await (async () => { const f = new FormData(); f.append('body', 'short-lived'); return (await cs3('/posts', { method: 'POST', form: f })).data.id })()
const onTmp = await share(kdt, tmp)
await cs3(`/posts/${tmp}`, { method: 'DELETE' })
assert.deepEqual((await anon('/posts?org=2')).data.find((p) => p.id === onTmp.data.id).shared, { gone: true }, 'deleted original shows as unavailable')
for (const [who, x] of [[osa, byOsa], [kdt, again], [kdt, onTmp]]) assert.equal((await who(`/posts/${x.data.id}`, { method: 'DELETE' })).status, 200)
console.log('posts API: all checks passed')
