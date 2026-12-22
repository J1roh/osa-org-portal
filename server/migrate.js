// Schema migrations. Each file in database/migrations/ is NNN_name.sql with a "-- migrate:up" and a "-- migrate:down" section.
//   node server/migrate.js          apply every pending migration (creates the database if it is missing)
//   node server/migrate.js down     roll back the last applied migration (down all: every one)
//   node server/migrate.js status   list applied and pending migrations
//   node server/migrate.js user     create the app's least-privilege DB user from DB_USER / DB_PASSWORD in .env
// Runs as DB_ADMIN_USER (schema rights). The app itself connects as DB_USER, which only gets SELECT/INSERT/UPDATE/DELETE/EXECUTE.
import mysql from 'mysql2/promise'
import { readFileSync, readdirSync } from 'node:fs'
import { adminConfig, DB_NAME } from './db.js'

const DIR = new URL('../database/migrations/', import.meta.url)
const files = readdirSync(DIR).filter((f) => /^\d{3}_.+\.sql$/.test(f)).sort()
const parse = (f) => {
  const sql = readFileSync(new URL(f, DIR), 'utf8')
  const [up, down] = sql.split(/^-- migrate:down\s*$/m)
  if (!up.includes('-- migrate:up') || !down?.trim()) throw new Error(`${f}: needs "-- migrate:up" and "-- migrate:down" sections`)
  return { version: f.replace(/\.sql$/, ''), up: up.split(/^-- migrate:up\s*$/m)[1], down }
}

const c = await mysql.createConnection({ ...adminConfig, multipleStatements: true })
await c.query(`CREATE DATABASE IF NOT EXISTS \`${DB_NAME}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`)
await c.query(`USE \`${DB_NAME}\``)
const [[{ fresh }]] = await c.query("SELECT COUNT(*) = 0 fresh FROM information_schema.tables WHERE table_schema = ? AND table_name = 'schema_migrations'", [DB_NAME])
await c.query('CREATE TABLE IF NOT EXISTS schema_migrations (version VARCHAR(190) PRIMARY KEY, applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)')
// A database built by the old `npm run db` (before migrations) already has the 001 tables: record 001 instead of re-running it.
if (fresh) {
  const [[{ n }]] = await c.query("SELECT COUNT(*) n FROM information_schema.tables WHERE table_schema = ? AND table_name = 'organization'", [DB_NAME])
  if (n) { await c.query("INSERT INTO schema_migrations (version) VALUES ('001_initial_schema')"); console.log('baseline  001_initial_schema (tables already existed)') }
}
const applied = new Set((await c.query('SELECT version FROM schema_migrations'))[0].map((r) => r.version))

const [cmd = 'up', arg] = process.argv.slice(2)
if (cmd === 'up') {
  const pending = files.map(parse).filter((m) => !applied.has(m.version))
  for (const m of pending) {
    await c.query(m.up)
    await c.query('INSERT INTO schema_migrations (version) VALUES (?)', [m.version])
    console.log(`up        ${m.version}`)
  }
  if (!pending.length) console.log('Schema is up to date.')
} else if (cmd === 'down') {
  const done = files.filter((f) => applied.has(f.replace(/\.sql$/, ''))).reverse()
  for (const f of arg === 'all' ? done : done.slice(0, 1)) {
    const m = parse(f)
    await c.query(m.down)
    await c.query('DELETE FROM schema_migrations WHERE version = ?', [m.version])
    console.log(`down      ${m.version}`)
  }
  if (!done.length) console.log('Nothing to roll back.')
} else if (cmd === 'status') {
  for (const f of files) console.log(`${applied.has(f.replace(/\.sql$/, '')) ? 'applied ' : 'pending '}  ${f}`)
} else if (cmd === 'user') {
  const { DB_USER: user, DB_PASSWORD: pw, DB_USER_HOST: host = 'localhost' } = process.env
  if (!user || !pw || user === 'root') throw new Error('Set DB_USER (not root) and DB_PASSWORD in .env first')
  await c.query('CREATE USER IF NOT EXISTS ?@? IDENTIFIED BY ?', [user, host, pw])
  await c.query('ALTER USER ?@? IDENTIFIED BY ?', [user, host, pw])
  // Data and stored routines only (EXECUTE): no CREATE/ALTER/DROP/GRANT, and nothing outside this database.
  await c.query(`GRANT SELECT, INSERT, UPDATE, DELETE, EXECUTE ON \`${DB_NAME}\`.* TO ?@?`, [user, host])
  console.log(`DB user ${user}@${host}: SELECT, INSERT, UPDATE, DELETE, EXECUTE on ${DB_NAME}.*`)
} else throw new Error(`Unknown command "${cmd}". Use up, down [all], status or user.`)
await c.end()
