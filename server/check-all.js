// Runs every check script, each on a freshly built scratch database, so no check depends on rows another one added.
//   npm run check:all            (scratch database: osa_check, port 5181; your osa_portal data is never touched)
// For each check: drop and rebuild the scratch database (migrations + seed), start the server on it, run the check, stop the server.
import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import mysql from 'mysql2/promise'
import { adminConfig } from './db.js'

const DB = process.env.CHECK_DB || 'osa_check', PORT = process.env.CHECK_PORT || '5181'
if (DB === 'osa_portal') throw new Error('check:all rebuilds its database; use a scratch name, not osa_portal')
const root = fileURLToPath(new URL('..', import.meta.url))
const env = { ...process.env, DB_NAME: DB, PORT }
const node = (args, extra = {}) => spawnSync(process.execPath, args, { cwd: root, env: { ...env, ...extra }, encoding: 'utf8' })

// [script, base URL it expects]
const CHECKS = [
  ['check-hash.js', null],
  ['check.js', '/api'],
  ['check-posts.js', '/api'],
  ['check-terms.js', '/api'],
  ['check-security.js', ''],
  ['check-features.js', ''],
  ['check-help.js', ''],
]

async function rebuild() {
  const c = await mysql.createConnection(adminConfig)
  await c.query(`DROP DATABASE IF EXISTS \`${DB}\``)
  await c.end()
  for (const step of [['server/migrate.js', 'up'], ['server/migrate.js', 'user'], ['server/seed.js']]) {
    const r = node(step)
    if (r.status !== 0) throw new Error(`${step.join(' ')} failed:\n${r.stdout}${r.stderr}`)
  }
}

async function startServer() {
  const srv = spawn(process.execPath, ['server/index.js'], { cwd: root, env, stdio: 'ignore' })
  for (let i = 0; i < 50; i++) {
    await new Promise((r) => setTimeout(r, 200))
    if (await fetch(`http://localhost:${PORT}/`).then(() => true, () => false)) return srv
  }
  srv.kill(); throw new Error('server did not start')
}

const results = []
for (const [script, base] of CHECKS) {
  let srv
  try {
    if (base !== null) { await rebuild(); srv = await startServer() }
    const r = node([`server/${script}`], base === null ? {} : { BASE: `http://localhost:${PORT}${base}` })
    const ok = r.status === 0
    results.push([script, ok])
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${script}`)
    if (!ok) console.log((r.stdout + r.stderr).split('\n').filter((l) => !l.startsWith('    at ')).slice(-12).join('\n'))
  } finally { srv?.kill() }
}
const failed = results.filter(([, ok]) => !ok).length
console.log(failed ? `\n${failed} of ${results.length} check scripts failed` : `\nAll ${results.length} check scripts passed`)
process.exit(failed ? 1 : 0)
