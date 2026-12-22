// Post moderation, modelled on Reddit's modqueue + AutoModerator and Discourse's review queue:
// automatic rules and user reports raise flags; flags stay open until a moderator resolves them;
// every decision is kept in moderation_actions and the admin change log.
import { q, one, log, notify } from './db.js'

export const REPORT_REASONS = ['spam', 'harassment', 'inappropriate', 'misinformation', 'impersonation', 'other']
const SEVERITY = ['low', 'medium', 'high']
const URL_RE = /https?:\/\/[^\s<>"]+/gi
const host = (u) => { try { return new URL(u).hostname.toLowerCase() } catch { return '' } }
const snippet = (s) => (s.length > 60 ? s.slice(0, 57) + '...' : s)
const reportThreshold = async () => +((await one("SELECT value FROM app_setting WHERE name = 'report_threshold'"))?.value || 3)

// Does a rule fire on this post? Returns a short note, or '' when it doesn't.
async function fires(rule, { post_id, org_id, body, member_created_at }) {
  const c = JSON.parse(rule.config || '{}'), links = body.match(URL_RE) || []
  switch (rule.kind) {
    case 'words': {
      const hit = (c.words || []).find((w) => new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(body))
        || (c.patterns || []).find((p) => { try { return new RegExp(p, 'i').test(body) } catch { return false } })
      return hit ? `matched "${hit}"` : ''
    }
    case 'links': return links.length > (c.max ?? 3) ? `${links.length} links (max ${c.max ?? 3})` : ''
    case 'external_links': {
      const allow = c.allow || []
      const ext = links.map(host).find((h) => h && !allow.some((a) => h === a || h.endsWith('.' + a)))
      return ext ? `links to ${ext}` : ''
    }
    case 'repeat': {
      const dup = await one("SELECT id FROM post WHERE org_id = ? AND id <> ? AND body = ? AND body <> '' AND created_at > NOW() - INTERVAL ? HOUR", [org_id, post_id, body, c.hours ?? 24])
      return dup ? `same text as post #${dup.id}` : ''
    }
    case 'new_account': return member_created_at && Date.now() - new Date(member_created_at) < (c.days ?? 7) * 864e5 ? `author account is under ${c.days ?? 7} days old` : ''
    case 'rate': {
      const { n } = await one('SELECT COUNT(*) n FROM post WHERE org_id = ? AND created_at > NOW() - INTERVAL ? MINUTE', [org_id, c.minutes ?? 10])
      return n > (c.max ?? 5) ? `${n} posts in ${c.minutes ?? 10} min` : ''
    }
  }
  return ''
}

// Run every enabled rule on a post after it is created or edited. Posts go live; "flag" rules queue them for OSA review, "hold" rules (opt-in) hide them until reviewed.
export async function checkPost(req, post_id) {
  // captions are part of what the rules read
  const p = await one(`SELECT id, org_id, CONCAT_WS('\n', body, (SELECT GROUP_CONCAT(caption SEPARATOR '\n') FROM post_photo WHERE post_id = post.id)) body FROM post WHERE id = ?`, [post_id])
  const author = req.user.kind === 'member' ? await one('SELECT created_at FROM organization_member WHERE id = ?', [req.user.id]) : null
  const fired = []
  for (const rule of await q('SELECT id, name, kind, config, severity, action FROM moderation_rules WHERE enabled')) {
    const note = await fires(rule, { post_id, org_id: p.org_id, body: p.body, member_created_at: author?.created_at })
    if (!note) continue
    fired.push(rule)
    if (!(await one("SELECT id FROM post_flags WHERE post_id = ? AND rule_id = ? AND status = 'open'", [post_id, rule.id])))
      await q('INSERT INTO post_flags SET ?', [{ post_id, source: 'auto', rule_id: rule.id, reason: 'rule', note: `${rule.name}: ${note}` }])
  }
  if (!fired.length) return
  const hold = fired.some((r) => r.action === 'hold')
  if (hold) {
    await q('UPDATE post SET held = TRUE WHERE id = ?', [post_id])
    await notify(p.org_id, `Your post "${snippet(p.body)}" is held for review by OSA`, `/org/moderation`)
  }
  await log(p.org_id, 'AutoModerator', 'moderation.auto_flag', `Post #${post_id}: ${fired.map((r) => `${r.name} (${r.action})`).join(', ')}`, post_id)
}

export default function mountModeration({ api, adm, org, auth, need, can, must, text, visiblePost }) {
  // ---- user reports ----
  api.post('/posts/:id/report', auth(), async (req, res) => {
    const p = await visiblePost(req, req.params.id)
    must(!(req.user.kind === 'member' && req.user.org_id === p.org_id), 'You cannot report your own organization\'s post')
    const reason = req.body.reason, note = text(req.body.note).slice(0, 500) || null
    must(REPORT_REASONS.includes(reason), 'Pick a reason')
    const reporter_id = (req.user.kind === 'admin' ? 'a' : 'm') + req.user.id
    must(!(await one('SELECT id FROM post_flags WHERE post_id = ? AND reporter_id = ?', [p.id, reporter_id])), 'You already reported this post', 409)
    await q('INSERT INTO post_flags SET ?', [{ post_id: p.id, source: 'report', reporter_id, reason, note }])
    // Threshold: hide automatically once N open reports pile up, before anyone reviews it
    const { n } = await one("SELECT COUNT(*) n FROM post_flags WHERE post_id = ? AND source = 'report' AND status = 'open'", [p.id])
    if (n >= (await reportThreshold()) && !(await one('SELECT held FROM post WHERE id = ?', [p.id])).held) {
      await q('UPDATE post SET held = TRUE WHERE id = ?', [p.id])
      await q('INSERT INTO moderation_actions SET ?', [{ post_id: p.id, org_id: p.org_id, action: 'auto_hide', reason: `${n} reports`, actor: 'System' }])
      await notify(p.org_id, `Your post "${snippet(p.body)}" is hidden while OSA reviews reports on it`, '/org/moderation')
      await log(p.org_id, 'System', 'moderation.auto_hide', `Post #${p.id} hidden after ${n} reports`, p.id)
    }
    res.json({ ok: true })
  })

  // ---- queue ----
  // One row per post with open flags (or all flagged posts for status=resolved), newest first, 20 a page
  adm.get('/moderation/queue', need('view.posts'), async (req, res) => {
    const f = req.query, where = ['1=1'], args = []
    const status = f.status === 'resolved' ? 'resolved' : 'open'
    where.push('fl.status = ?'); args.push(status)
    if (['auto', 'report'].includes(f.source)) { where.push('fl.source = ?'); args.push(f.source) }
    if (f.reason) { where.push('fl.reason = ?'); args.push(f.reason) }
    if (SEVERITY.includes(f.severity)) { where.push('r.severity = ?'); args.push(f.severity) }
    if (+f.org) { where.push('p.org_id = ?'); args.push(+f.org) }
    if (/^\d{4}-\d{2}-\d{2}$/.test(f.from || '')) { where.push('fl.created_at >= ?'); args.push(f.from) }
    if (/^\d{4}-\d{2}-\d{2}$/.test(f.to || '')) { where.push('fl.created_at < ? + INTERVAL 1 DAY'); args.push(f.to) }
    const page = Math.max(1, Math.floor(+f.page) || 1)
    const posts = await q(`SELECT p.id, p.org_id, p.author_name, p.body, p.held, p.hidden_reason, p.created_at, o.name org_name, o.acronym, o.logo_file,
        MAX(fl.created_at) last_flag
      FROM post_flags fl JOIN post p ON p.id = fl.post_id JOIN organization o ON o.id = p.org_id LEFT JOIN moderation_rules r ON r.id = fl.rule_id
      WHERE ${where.join(' AND ')} GROUP BY p.id ORDER BY last_flag DESC LIMIT 21 OFFSET ${(page - 1) * 20}`, args)
    const more = posts.length > 20, list = posts.slice(0, 20)
    if (!list.length) return res.json({ items: [], more: false })
    const ids = list.map((p) => p.id), orgs = [...new Set(list.map((p) => p.org_id))]
    const [flags, photos, history, escalated] = await Promise.all([
      q(`SELECT fl.id, fl.post_id, fl.source, fl.reason, fl.note, fl.status, fl.resolution, fl.created_at, r.name rule_name, r.severity, r.action rule_action
        FROM post_flags fl LEFT JOIN moderation_rules r ON r.id = fl.rule_id WHERE fl.post_id IN (?) AND fl.status = ? ORDER BY fl.id`, [ids, status]),
      q('SELECT post_id, stored_name FROM post_photo WHERE post_id IN (?) ORDER BY sort_no', [ids]),
      q(`SELECT o.id org_id,
          (SELECT COUNT(*) FROM moderation_actions a WHERE a.org_id = o.id AND a.action = 'remove') removals,
          (SELECT COUNT(*) FROM moderation_actions a WHERE a.org_id = o.id AND a.action = 'warn') warnings,
          (SELECT COUNT(*) FROM moderation_actions a WHERE a.org_id = o.id AND a.action = 'restrict') restrictions,
          (SELECT COUNT(*) FROM post_flags x JOIN post y ON y.id = x.post_id WHERE y.org_id = o.id) flags
        FROM organization o WHERE o.id IN (?)`, [orgs]),
      q("SELECT DISTINCT post_id FROM moderation_actions WHERE action = 'escalate' AND post_id IN (?)", [ids]),
    ])
    res.json({
      more,
      items: list.map((p) => {
        const mine = flags.filter((x) => x.post_id === p.id), reports = mine.filter((x) => x.source === 'report')
        return {
          ...p,
          photos: photos.filter((x) => x.post_id === p.id).map((x) => x.stored_name),
          rules: mine.filter((x) => x.source === 'auto').map(({ id, rule_name, severity, rule_action, note, created_at }) => ({ id, rule_name, severity, action: rule_action, note, created_at })),
          reports: { count: reports.length, reasons: Object.entries(reports.reduce((m, r) => ({ ...m, [r.reason]: (m[r.reason] || 0) + 1 }), {})), notes: reports.map((r) => r.note).filter(Boolean).slice(0, 5) },
          history: history.find((h) => h.org_id === p.org_id) || { removals: 0, warnings: 0, restrictions: 0, flags: 0 },
          escalated: escalated.some((e) => e.post_id === p.id),
        }
      }),
    })
  })

  // ---- moderator actions ----
  const ACTIONS = ['approve', 'remove', 'warn', 'restrict', 'escalate', 'false_positive']
  adm.post('/moderation/posts/:id/:action', need('act.posts_moderate'), async (req, res) => {
    const action = req.params.action, reason = text(req.body.reason).slice(0, 500)
    must(ACTIONS.includes(action), 'Unknown action', 404)
    const p = await one('SELECT id, org_id, body FROM post WHERE id = ?', [req.params.id])
    must(p, 'Post not found', 404)
    const resolve = (resolution, extra = '') => q(`UPDATE post_flags SET status = 'resolved', resolution = ?, resolved_by = ?, resolved_at = NOW() WHERE post_id = ? AND status = 'open' ${extra}`, [resolution, req.user.name, p.id])
    let restrict_until = null, msg
    if (action === 'approve') {
      await resolve('approved'); await q('UPDATE post SET held = FALSE WHERE id = ?', [p.id])
      msg = `OSA reviewed your post "${snippet(p.body)}" and kept it up`
    } else if (action === 'remove') {
      must(reason, 'Give the reason the organization will see')
      await resolve('removed'); await q('UPDATE post SET held = FALSE, hidden_reason = ?, hidden_by = ? WHERE id = ?', [reason, req.user.name, p.id])
      msg = `OSA removed your post "${snippet(p.body)}". Reason: ${reason}. Your president can appeal once.`
    } else if (action === 'warn') {
      must(reason, 'Write the warning the organization will see')
      await resolve('warned')
      msg = `Warning from OSA about "${snippet(p.body)}": ${reason}`
    } else if (action === 'restrict') {
      const days = Math.floor(+req.body.days)
      must(days >= 1 && days <= 90, 'Restrict for 1 to 90 days')
      must(reason, 'Give the reason the organization will see')
      restrict_until = new Date(Date.now() + days * 864e5)
      await q('UPDATE organization SET posting_restricted_until = ? WHERE id = ?', [restrict_until, p.org_id])
      await resolve('restricted')
      msg = `OSA paused your organization's posting for ${days} day(s). Reason: ${reason}`
    } else if (action === 'escalate') {
      msg = null // stays open in the queue, marked escalated for a senior moderator
    } else {
      // false positive: clear the automatic flags and count it against each rule, so rules can be tuned
      const rules = await q("SELECT DISTINCT rule_id FROM post_flags WHERE post_id = ? AND status = 'open' AND source = 'auto' AND rule_id IS NOT NULL", [p.id])
      for (const r of rules) await q('UPDATE moderation_rules SET false_positives = false_positives + 1 WHERE id = ?', [r.rule_id])
      await resolve('false_positive', "AND source = 'auto'")
      if (!(await one("SELECT id FROM post_flags WHERE post_id = ? AND status = 'open'", [p.id]))) await q('UPDATE post SET held = FALSE WHERE id = ?', [p.id])
      msg = null
    }
    const { insertId } = await q('INSERT INTO moderation_actions SET ?', [{ post_id: p.id, org_id: p.org_id, action, reason: reason || null, restrict_until, actor: req.actor }])
    if (msg) await notify(p.org_id, msg, '/org/moderation')
    await log(p.org_id, req.actor, `moderation.${action}`, `Post #${p.id} "${snippet(p.body)}"${reason ? `: ${reason}` : ''}`, p.id)
    res.json({ ok: true, id: insertId })
  })

  // ---- rules and threshold ----
  adm.get('/moderation/rules', need('view.posts'), async (req, res) => res.json({
    rules: await q('SELECT id, name, kind, config, severity, action, enabled, false_positives, updated_at FROM moderation_rules ORDER BY name'),
    threshold: await reportThreshold(),
  }))
  const ruleFields = (b) => {
    const f = { name: text(b.name), kind: b.kind, severity: b.severity, action: b.action, enabled: b.enabled !== false }
    must(f.name && f.name.length <= 80, 'Give the rule a name')
    must(['words', 'links', 'external_links', 'repeat', 'new_account', 'rate'].includes(f.kind), 'Pick a rule type')
    must(SEVERITY.includes(f.severity), 'Pick a severity')
    must(['flag', 'hold'].includes(f.action), 'Pick flag or hold')
    let config
    try { config = typeof b.config === 'string' ? JSON.parse(b.config) : b.config || {} } catch { must(false, 'Rule settings must be valid JSON') }
    for (const p of config.patterns || []) try { new RegExp(p) } catch { must(false, `Invalid pattern: ${p}`) }
    f.config = JSON.stringify(config)
    return f
  }
  adm.post('/moderation/rules', need('act.posts_moderate'), async (req, res) => {
    const f = ruleFields(req.body)
    const { insertId } = await q('INSERT INTO moderation_rules SET ?', [f])
    await log(null, req.actor, 'moderation.rule_create', `Rule "${f.name}" (${f.kind}, ${f.severity}, ${f.action})`, insertId)
    res.json({ id: insertId })
  })
  adm.put('/moderation/rules/:id', need('act.posts_moderate'), async (req, res) => {
    const r = await one('SELECT id, name, enabled, severity, action FROM moderation_rules WHERE id = ?', [req.params.id])
    must(r, 'Rule not found', 404)
    const f = 'name' in req.body ? ruleFields(req.body) : { enabled: !!req.body.enabled }
    await q('UPDATE moderation_rules SET ? WHERE id = ?', [f, r.id])
    const changes = Object.keys(f).filter((k) => k !== 'config' && f[k] !== undefined && String(f[k]) !== String(r[k])).map((k) => `${k}: ${r[k]} -> ${f[k]}`)
    await log(null, req.actor, 'moderation.rule_update', `Rule "${r.name}": ${changes.join(', ') || 'settings changed'}`, r.id)
    res.json({ ok: true })
  })
  adm.put('/moderation/threshold', need('act.posts_moderate'), async (req, res) => {
    const n = Math.floor(+req.body.threshold)
    must(n >= 1 && n <= 100, 'Pick 1 to 100 reports')
    const before = await reportThreshold()
    await q("INSERT INTO app_setting (name, value) VALUES ('report_threshold', ?) ON DUPLICATE KEY UPDATE value = VALUES(value)", [String(n)])
    await log(null, req.actor, 'moderation.threshold', `Auto-hide threshold: ${before} -> ${n} reports`)
    res.json({ ok: true })
  })

  // ---- appeals ----
  adm.get('/moderation/appeals', need('view.posts'), async (req, res) => res.json(await q(`SELECT ap.id, ap.body, ap.status, ap.created_at, ap.decided_by, a.reason removal_reason, a.post_id,
      p.body post_body, o.name org_name FROM post_appeals ap JOIN moderation_actions a ON a.id = ap.action_id JOIN organization o ON o.id = ap.org_id
      LEFT JOIN post p ON p.id = a.post_id ORDER BY ap.status = 'open' DESC, ap.id DESC LIMIT 100`)))
  adm.post('/moderation/appeals/:id', need('act.posts_moderate'), async (req, res) => {
    const ap = await one("SELECT ap.id, ap.org_id, a.post_id FROM post_appeals ap JOIN moderation_actions a ON a.id = ap.action_id WHERE ap.id = ? AND ap.status = 'open'", [req.params.id])
    must(ap, 'Appeal not found or already decided', 404)
    const overturn = req.body.decision === 'overturned'
    must(overturn || req.body.decision === 'upheld', 'Pick uphold or overturn')
    await q('UPDATE post_appeals SET status = ?, decided_by = ? WHERE id = ?', [req.body.decision, req.user.name, ap.id])
    if (overturn && ap.post_id) await q('UPDATE post SET hidden_reason = NULL, hidden_by = NULL, dismissed_at = NULL WHERE id = ?', [ap.post_id])
    await q('INSERT INTO moderation_actions SET ?', [{ post_id: ap.post_id, org_id: ap.org_id, action: `appeal_${req.body.decision}`, actor: req.actor }])
    await notify(ap.org_id, overturn ? 'OSA accepted your appeal and restored your post' : 'OSA reviewed your appeal and kept the removal', '/org/moderation')
    await log(ap.org_id, req.actor, `moderation.appeal_${req.body.decision}`, `Appeal #${ap.id}`, ap.post_id)
    res.json({ ok: true })
  })

  // ---- org side: read-only view of its own flagged posts and outcomes; the head can appeal each removal once ----
  org.get('/moderation', async (req, res) => {
    must(can(req, 'view.posts'), 'Your role cannot see posts', 403)
    const id = req.user.org_id
    res.json({
      restricted_until: (await one('SELECT posting_restricted_until r FROM organization WHERE id = ? AND posting_restricted_until > NOW()', [id]))?.r || null,
      posts: await q(`SELECT p.id, p.body, p.held, p.hidden_reason, p.created_at,
          (SELECT COUNT(*) FROM post_flags f WHERE f.post_id = p.id AND f.status = 'open') open_flags
        FROM post p WHERE p.org_id = ? AND (p.held OR p.hidden_reason IS NOT NULL OR EXISTS (SELECT 1 FROM post_flags f WHERE f.post_id = p.id)) ORDER BY p.id DESC LIMIT 50`, [id]),
      actions: await q(`SELECT a.id, a.post_id, a.action, a.reason, a.restrict_until, a.created_at, ap.status appeal_status
        FROM moderation_actions a LEFT JOIN post_appeals ap ON ap.action_id = a.id WHERE a.org_id = ? ORDER BY a.id DESC LIMIT 100`, [id]),
      can_appeal: !!req.user.is_system,
    })
  })
  org.post('/moderation/appeal', async (req, res) => {
    must(req.user.is_system, 'Only the head of the organization can appeal', 403)
    const a = await one("SELECT id, post_id FROM moderation_actions WHERE id = ? AND org_id = ? AND action = 'remove'", [+req.body.action_id, req.user.org_id])
    must(a, 'Removal not found', 404)
    const body = text(req.body.body)
    must(body && body.length <= 1000, 'Explain the appeal (up to 1000 characters)')
    must(!(await one('SELECT id FROM post_appeals WHERE action_id = ?', [a.id])), 'This removal was already appealed', 409)
    await q('INSERT INTO post_appeals SET ?', [{ action_id: a.id, org_id: req.user.org_id, body }])
    await q('INSERT INTO moderation_actions SET ?', [{ post_id: a.post_id, org_id: req.user.org_id, action: 'appeal', reason: body.slice(0, 500), actor: req.actor }])
    await log(req.user.org_id, req.actor, 'moderation.appeal', `Appealed the removal of post #${a.post_id}`, a.post_id)
    res.json({ ok: true })
  })
}
