import mysql from 'mysql2/promise'
import { scryptSync, timingSafeEqual } from 'node:crypto'
import { AsyncLocalStorage } from 'node:async_hooks'
import bcrypt from 'bcryptjs'

// Credentials live in .env only (see .env.example); .env is git-ignored.
try { process.loadEnvFile(new URL('../.env', import.meta.url)) } catch (e) { if (e.code !== 'ENOENT') throw e }
const env = process.env
export const DB_NAME = env.DB_NAME || 'osa_portal'
const server = { host: env.DB_HOST || '127.0.0.1', port: +(env.DB_PORT || 3306) }

// The app connects as a least-privilege user (data only, no schema rights). Never root.
if (!env.DB_USER || env.DB_USER === 'root') throw new Error('Set DB_USER (not root) and DB_PASSWORD in .env. See README "Database".')
export const pool = mysql.createPool({ ...server, user: env.DB_USER, password: env.DB_PASSWORD, database: DB_NAME, dateStrings: true, connectionLimit: 10 })

// Migrations and seeds need schema rights, so they use a separate admin login (XAMPP default: root, no password).
export const adminConfig = { ...server, user: env.DB_ADMIN_USER || 'root', password: env.DB_ADMIN_PASSWORD || '' }

export const q = async (sql, params) => (await pool.query(sql, params))[0]
export const one = async (sql, params) => (await q(sql, params))[0]

// Passwords: bcrypt, cost 12. Hashes made before bcrypt (salted scrypt, "salt:hash") still verify,
// and are re-hashed with bcrypt on the next successful sign-in (see /login).
export const hashPassword = (pw) => bcrypt.hashSync(pw, 12)
export const isLegacyHash = (stored) => !!stored && !stored.startsWith('$2')
export function checkPassword(pw, stored) {
  if (!stored) return false
  if (!isLegacyHash(stored)) return bcrypt.compareSync(pw, stored)
  const [salt, hash] = stored.split(':')
  const got = scryptSync(pw, salt, 64)
  return got.length === Buffer.from(hash, 'hex').length && timingSafeEqual(got, Buffer.from(hash, 'hex'))
}

// Request context (who, which role, from which IP) for the change log, set once per request in server/index.js
export const requestContext = new AsyncLocalStorage()

// Change log. scope 'admin' = system-level (admin dashboard); 'org' = that organization's own log.
// OSA actions on one organization (create, status, leader reset, moderation) are system-level but keep the org_id,
// so the org log can still show the outcomes that affect it. Never put passwords or personal data in details.
const ADMIN_ON_ORG = ['org.create', 'org.status', 'org.password', 'moderation.', 'post.hide', 'post.restore']
export function log(org_id, actor, action, details, target_id) {
  const ctx = requestContext.getStore() || {}
  const scope = org_id == null || ADMIN_ON_ORG.some((p) => action.startsWith(p)) ? 'admin' : 'org'
  return q('INSERT INTO change_log SET ?', [{ org_id: org_id ?? null, scope, actor, actor_role: ctx.role ?? null, action, target_type: action.split('.')[0], target_id: target_id ?? null, details: details ?? null, ip: ctx.ip ?? null }])
}

export const notify = (org_id, message, link) =>
  q('INSERT INTO notification (org_id, message, link) VALUES (?,?,?)', [org_id, message, link ?? null])
