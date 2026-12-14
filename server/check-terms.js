// School years and accreditation terms, end to end, against a running server on a fresh scratch seed:
//   set DB_NAME=osa_scratch&& npm run db && set PORT=5181&& node server/index.js
//   set BASE=http://localhost:5181/api&& node server/check-terms.js
// Adds the next school year and terms, and puts the current year back at the end.
import assert from 'node:assert/strict'
process.loadEnvFile(new URL('../.env', import.meta.url))
const B = process.env.BASE || 'http://localhost:5181/api'
const login = async (username, password) => {
  const r = await fetch(B + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password }) })
  assert.equal(r.status, 200, 'login ' + username)
  const sid = r.headers.get('set-cookie').split(';')[0]
  return async (path, { method = 'GET', body, form } = {}) => {
    const res = await fetch(B + path, { method, headers: { cookie: sid, ...(body ? { 'content-type': 'application/json' } : {}) }, body: form || (body ? JSON.stringify(body) : undefined) })
    return { status: res.status, data: await res.json().catch(() => null) }
  }
}
const pdf = (name, extra = {}) => { const f = new FormData(); f.append('file', new Blob(['%PDF-1.4 test'], { type: 'application/pdf' }), 'a.pdf'); f.append('requirement_name', name); for (const [k, v] of Object.entries(extra)) f.append(k, v); return f }
const cs3 = await login('2023300101', process.env.SEED_DEMO_PASSWORD), kdt = await login('2023300111', process.env.SEED_DEMO_PASSWORD), cff = await login('2023300121', process.env.SEED_DEMO_PASSWORD)
const osa = await login('superadmin', process.env.SEED_ADMIN_PASSWORD)

// seeded history: last year (new, accredited) and this year (renew, accredited)
const t0 = (await cs3('/org/terms')).data
const cur = t0.years.find((y) => y.is_current).id, [y1] = cur.split('-').map(Number), next = `${y1 + 1}-${y1 + 2}`, last = `${y1 - 1}-${y1}`
assert.deepEqual(t0.terms.map((t) => [t.school_year, t.track, t.status]), [[cur, 'renew', 'accredited'], [last, 'new', 'accredited']])
assert.equal(t0.terms[0].required, 14)
const lastTerm = t0.terms[1].id, curTerm = t0.terms[0].id

// checklist follows the track; closed years are read-only; another org's term is refused
assert.match((await cs3('/org/submissions', { method: 'POST', form: pdf('Concept Paper') })).data.error, /not on this year's checklist/)
assert.match((await cs3('/org/submissions', { method: 'POST', form: pdf('CBL', { term_id: lastTerm }) })).data.error, /is closed/)
assert.equal((await kdt('/org/submissions', { method: 'POST', form: pdf('CBL', { term_id: curTerm }) })).status, 400)
const sub = await cs3('/org/submissions', { method: 'POST', form: pdf('CBL', { term_id: curTerm }) }); assert.equal(sub.status, 200)
assert.ok((await cs3(`/org/submissions?year=${cur}`)).data.some((s) => s.id === sub.data.id && s.school_year === cur))
assert.ok(!(await cs3(`/org/submissions?year=${last}`)).data.some((s) => s.id === sub.data.id))
assert.equal((await cs3(`/org/overview?year=${last}`)).data.year, last)

// re-accreditation waits for OSA
assert.equal((await cs3('/org/terms', { method: 'POST', body: { school_year: next } })).status, 400)
assert.equal((await osa('/admin/years', { method: 'POST', body: { id: '2030-2032' } })).status, 400, 'year must span one year')
assert.equal((await osa('/admin/years', { method: 'POST', body: { id: next } })).status, 200)
assert.equal((await osa(`/admin/years/${next}`, { method: 'PUT', body: { renewal_open: true } })).status, 200)
assert.ok((await cs3('/org/overview')).data.notifications.some((n) => n.message.includes(`Re-accreditation for A.Y. ${next} is open`)))
assert.equal((await cff('/org/terms', { method: 'POST', body: { school_year: next } })).status, 400, 'pending new org cannot renew')
const started = await cs3('/org/terms', { method: 'POST', body: { school_year: next } }); assert.equal(started.status, 200)
assert.equal((await cs3('/org/terms', { method: 'POST', body: { school_year: next } })).status, 400, 'only once')
assert.equal((await cs3('/org/submissions', { method: 'POST', form: pdf('CBL', { term_id: started.data.id }) })).status, 200, 'open year takes files')

// OSA view of the year, a hand-added term, and decisions
let rows = (await osa(`/admin/terms?year=${next}`)).data
const row = rows.find((r) => r.acronym === 'CS3'); assert.equal(row.status, 'pending'); assert.equal(row.submitted, 1); assert.equal(row.last_accredited, cur)
assert.equal(rows.find((r) => r.acronym === 'KDT').id, null)
const cffId = rows.find((r) => r.acronym === 'CFF').org_id
assert.equal((await osa('/admin/terms', { method: 'POST', body: { org_id: cffId, school_year: next, track: 'new' } })).status, 200)
assert.equal((await osa('/admin/terms', { method: 'POST', body: { org_id: cffId, school_year: next, track: 'new' } })).status, 400, 'one term per year')
assert.equal((await osa(`/admin/terms/${started.data.id}`, { method: 'PUT', body: { status: 'accredited' } })).status, 200)
assert.equal((await osa('/admin/orgs')).data.find((o) => o.acronym === 'CFF').status, 'pending', 'next-year decision leaves standing alone')
assert.equal((await kdt(`/admin/terms/${started.data.id}`, { method: 'PUT', body: { status: 'inactive' } })).status, 401, 'org accounts cannot decide')

// current-year decision is the standing; switching the current year keeps one current
const cffCur = (await osa(`/admin/terms?year=${cur}`)).data.find((r) => r.acronym === 'CFF')
assert.equal((await osa(`/admin/terms/${cffCur.id}`, { method: 'PUT', body: { status: 'accredited' } })).status, 200)
assert.equal((await osa('/admin/orgs')).data.find((o) => o.acronym === 'CFF').status, 'accredited')
assert.equal((await osa(`/admin/terms/${cffCur.id}`, { method: 'PUT', body: { status: 'pending' } })).status, 200)
assert.equal((await osa(`/admin/years/${next}`, { method: 'PUT', body: { is_current: true } })).status, 200)
assert.deepEqual((await osa('/admin/years')).data.filter((y) => y.is_current).map((y) => y.id), [next])
assert.equal((await osa(`/admin/years/${cur}`, { method: 'PUT', body: { is_current: true } })).status, 200)
assert.equal((await osa(`/admin/years/${next}`, { method: 'PUT', body: { renewal_open: false } })).status, 200)
assert.match((await cs3('/org/submissions', { method: 'POST', form: pdf('CBL', { term_id: started.data.id }) })).data.error, /is closed/, 'closing the year locks it')
console.log('terms: all checks passed')
