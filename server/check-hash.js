// Password hashing: bcrypt for new hashes; hashes made before bcrypt (salted scrypt "salt:hash") still verify,
// so /login can upgrade them. No database needed: node server/check-hash.js
import assert from 'node:assert/strict'
import { scryptSync } from 'node:crypto'
import { pool, hashPassword, checkPassword, isLegacyHash } from './db.js'
const salt = 'ab'.repeat(16), legacy = `${salt}:${scryptSync('Old-pass-2025!', salt, 64).toString('hex')}`
assert.ok(isLegacyHash(legacy) && checkPassword('Old-pass-2025!', legacy) && !checkPassword('wrong', legacy), 'legacy scrypt hash verifies')
const h = hashPassword('New-pass-2026!')
assert.ok(h.startsWith('$2') && !isLegacyHash(h) && checkPassword('New-pass-2026!', h) && !checkPassword('wrong', h), 'bcrypt hash verifies')
assert.ok(!checkPassword('x', null) && !checkPassword('x', ''), 'missing hash never matches')
await pool.end()
console.log('hash checks passed')
