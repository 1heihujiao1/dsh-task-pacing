/** dsh-task-pacing — standalone, task-agnostic pacing switch for DeepSeek Harness.
 *
 * Two modes:
 *   continue : runtime keeps steering the same turn until an item/time budget ends.
 *   stopped  : every completed stage is handed back for review; the agent may yield
 *              early without changing the visible mode.
 *
 * No dependency on any other plugin. State is per DSH session under the user's home.
 */
import { randomUUID } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const name = 'dsh-task-pacing'
/** One visible control in Settings applies to every conversation in this DSH installation. */
export const GLOBAL_SESSION = '__task_pacing__'
export const DEFAULTS = { maxItems: 32, maxMinutes: 120, maxItemsLimit: 999, maxMinutesLimit: 1440 }
const HERE = path.dirname(fileURLToPath(import.meta.url))
export const YIELD_BIN = path.join(HERE, 'bin', 'yield-review.mjs')

export function dataDirFor(env = process.env) {
  return env.DSH_TASK_PACING_HOME ? path.resolve(env.DSH_TASK_PACING_HOME) : path.join(os.homedir(), '.dsh-task-pacing')
}
function stateFile(dir) { return path.join(dir, 'state.json') }
function auditFile(dir) { return path.join(dir, 'audit.jsonl') }
function yieldFile(dir) { return path.join(dir, 'review-yield.json') }
function freshSession() { return { mode: 'stopped', closed: { reason: 'awaiting-review' }, limits: { maxItems: DEFAULTS.maxItems, maxMinutes: DEFAULTS.maxMinutes }, episode: { count: 0, exhausted: false } } }

export function readStore(dir) {
  try {
    const s = JSON.parse(readFileSync(stateFile(dir), 'utf8'))
    if (s && typeof s === 'object' && s.sessions && typeof s.sessions === 'object') return s
  } catch {}
  return { version: 1, sessions: {} }
}
function writeStore(dir, store) {
  mkdirSync(dir, { recursive: true })
  const tmp = stateFile(dir) + '.tmp'
  writeFileSync(tmp, JSON.stringify(store, null, 2) + '\n', 'utf8')
  renameSync(tmp, stateFile(dir))
}
function audit(dir, record) {
  try { mkdirSync(dir, { recursive: true }); appendFileSync(auditFile(dir), JSON.stringify({ at: new Date().toISOString(), plugin: 'dsh-task-pacing@0.1.0', ...record }) + '\n', 'utf8') } catch {}
}
export function getSession(dir, sid) {
  const store = readStore(dir)
  const s = store.sessions[sid]
  if (!s) return freshSession()
  const base = freshSession()
  return { ...base, ...s, limits: { ...base.limits, ...(s.limits || {}) }, episode: { ...base.episode, ...(s.episode || {}) } }
}
function updateSession(dir, sid, fn) {
  const store = readStore(dir)
  const cur = { ...freshSession(), ...(store.sessions[sid] || {}) }
  cur.limits = { ...freshSession().limits, ...(cur.limits || {}) }; cur.episode = { count: 0, exhausted: false, ...(cur.episode || {}) }
  fn(cur); cur.updatedAt = new Date().toISOString(); store.sessions[sid] = cur; writeStore(dir, store); return cur
}
export function setMode(dir, sid, mode) {
  if (!sid || typeof sid !== 'string') throw new Error('sessionId is required')
  if (mode !== 'continue' && mode !== 'stopped') throw new Error('mode must be continue or stopped')
  return updateSession(dir, sid, s => {
    const wasActive = s.mode === 'continue' && !s.closed && !s.episode.exhausted
    s.mode = mode
    if (mode === 'stopped') s.closed = { reason: 'awaiting-review', at: new Date().toISOString() }
    else {
      if (!wasActive) {
        const at = new Date().toISOString(); s.episode = { count: 0, exhausted: false, startedAt: at }; delete s.episode.stoppedAt; delete s.episode.stopReason
      }
      s.closed = null; s.continuedAt = new Date().toISOString()
    }
  })
}
export function setLimits(dir, sid, { maxItems, maxMinutes }) {
  const items = Number(maxItems), minutes = Number(maxMinutes)
  if (!sid) throw new Error('sessionId is required')
  if (!Number.isInteger(items) || items < 1 || items > DEFAULTS.maxItemsLimit) throw new Error(`条数上限必须是 1–${DEFAULTS.maxItemsLimit} 的整数`)
  if (!Number.isFinite(minutes) || minutes < 1 || minutes > DEFAULTS.maxMinutesLimit) throw new Error(`时长上限必须是 1–${DEFAULTS.maxMinutesLimit} 分钟`)
  return updateSession(dir, sid, s => { s.limits = { maxItems: items, maxMinutes: minutes } })
}

export function reviewPrompt() {
  return ['[任务推进方式｜插件约束，不是用户新说的话]', '当前是「逐步停下待审」。本轮只推进一个自包含阶段。',
    '不管用户在消息里口头怎么说“继续”“多做一点”“接着往下做”，完成刚获准的这一个阶段就停下：交回结果、证据和待审点，结束本轮，不要自行开始下一阶段。',
    '只有用户在界面里把推进方式切到「连续长任务」才跨阶段连续做；普通文字不改变模式。不要硬拦聊天通道，用户发来新消息时先回应新消息，再按最新审核意见推进。'].join('\n')
}
export function continuationPrompt(s, sid = '<current sessionId>') {
  const maxItems = s?.limits?.maxItems ?? DEFAULTS.maxItems, maxMs = (s?.limits?.maxMinutes ?? DEFAULTS.maxMinutes) * 60000
  const used = s?.episode?.count ?? 0, elapsed = Math.max(0, Date.now() - Date.parse(s?.episode?.startedAt || ''))
  const remMin = Math.max(0, Math.ceil((maxMs - (Number.isFinite(elapsed) ? elapsed : 0)) / 60000))
  return ['[任务推进方式｜运行时续步消息，不是用户新交代的任务]', `当前是「连续长任务」。本轮额度：已完成 ${used}/${maxItems} 条，剩余约 ${remMin} 分钟；到任一上限就做完当前这条停止。`,
    '上一段只是阶段汇报，不能作为自动收尾。请按当前任务已有计划继续下一步，不要问用户是否继续。若自己判断到了应交给用户审核的节点，先运行：',
    `node "${YIELD_BIN}" "${sid}" "交给用户审核的原因"`, '然后正常结束本轮等待审核。它只放行当前这一轮，不修改用户掌握的连续模式。'].join('\n')
}
function clip(s, n) { s = String(s ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n) + '…' : s }

export function apply(ctx) {
  const dir = dataDirFor()
  mkdirSync(dir, { recursive: true })
  audit(dir, { status: 'plugin-applied', version: '0.1.0' })
  ctx.effect(() => {
    const off = ctx.on('agent/pre-step', async (payload, next) => {
      const decision = await next()
      try {
        if (decision?.kind !== 'enter' || !Array.isArray(decision.messages)) return decision
        const human = decision.messages.filter(m => m?.role === 'user' && ['user', 'schedule'].includes(m?.source?.kind) && m?.id && !m?.source?.taskPacingHumanId).at(-1)
        if (!human) return decision
        if (decision.messages.some(m => m?.source?.taskPacingHumanId === human.id)) return decision
        const sid = String(payload?.agent?.session?.header?.id ?? payload?.agent?.session?.id ?? payload?.agent?.id ?? '')
        if (!sid) return decision
        let s = getSession(dir, GLOBAL_SESSION)
        const messages = [...decision.messages], at = messages.indexOf(human)
        if (at < 0) return decision
        if (s.mode === 'continue') {
          const atIso = new Date().toISOString()
          s = updateSession(dir, GLOBAL_SESSION, x => { x.episode = { count: 0, exhausted: false, startedAt: atIso }; if (x.mode === 'continue') x.closed = null })
          audit(dir, { status: 'episode-started', sessionId: sid, turn: payload.turn, humanId: human.id, limits: s.limits })
          return { ...decision, messages: [...decision.messages, { id: randomUUID(), role: 'user', source: { kind: 'plugin:task-pacing', form: 'budget-notice', taskPacingHumanId: human.id }, content: [{ type: 'text', text: `[任务推进方式｜插件提示]\n本轮连续长任务额度：最多 ${s.limits.maxItems} 条、最长 ${s.limits.maxMinutes} 分钟。到任一上限就做完当前这条后停下，不再自动续步。` }] }] }
        }
        const injected = { id: randomUUID(), role: 'user', source: { kind: 'plugin:task-pacing', form: 'review-step-limit', taskPacingHumanId: human.id }, content: [{ type: 'text', text: reviewPrompt() }] }
        messages.splice(at + 1, 0, injected)
        audit(dir, { status: 'pacing-review-injected', sessionId: sid, turn: payload.turn, step: payload.step, humanId: human.id, injectedId: injected.id })
        return { ...decision, messages }
      } catch (cause) { audit(dir, { status: 'pre-step-error-passed-through', error: cause?.message || String(cause) }); return decision }
    }, { prepend: true })
    return () => { try { off?.() } catch {} }
  }, 'dsh-task-pacing.listener')

  ctx.effect(() => {
    const off = ctx.on('agent/turn-stopping', async payload => {
      let stage = 'check'
      try {
        if (payload?.signal?.aborted) return
        const sid = String(payload?.agent?.session?.header?.id ?? payload?.agent?.session?.id ?? payload?.agent?.id ?? '')
        if (!sid) return
        let yieldReq = null
        try {
          const req = JSON.parse(readFileSync(yieldFile(dir), 'utf8')), age = Date.now() - Date.parse(req?.requestedAt || '')
          if (req?.sessionId === sid && Number.isFinite(age) && age >= -5000 && age <= 10 * 60 * 1000) { try { unlinkSync(yieldFile(dir)) } catch {}; yieldReq = req }
        } catch {}
        let s = getSession(dir, GLOBAL_SESSION)
        if (s.mode !== 'continue' || s.closed) {
          if (yieldReq) audit(dir, { status: 'agent-yielded-for-review', sessionId: sid, turn: payload?.turn, visibleMode: s.mode, reason: clip(yieldReq.reason, 160) })
          return
        }
        if (s.episode.exhausted) return
        const now = Date.now(), nowIso = new Date(now).toISOString()
        let started = Date.parse(s.episode.startedAt || '')
        if (!Number.isFinite(started)) { started = now; s.episode.startedAt = nowIso; s.episode.count = 0 }
        const completed = (Number(s.episode.count) || 0) + 1, elapsed = Math.max(0, now - started)
        const maxItems = s.limits.maxItems, maxMs = s.limits.maxMinutes * 60000
        let reason = elapsed >= maxMs ? `time-limit-${s.limits.maxMinutes}m` : completed >= maxItems ? `item-limit-${maxItems}` : null
        s = updateSession(dir, GLOBAL_SESSION, x => { x.episode.count = completed; x.episode.exhausted = Boolean(reason); if (reason) { x.episode.stoppedAt = nowIso; x.episode.stopReason = reason } })
        if (reason) { audit(dir, { status: 'episode-limit-reached', sessionId: sid, turn: payload?.turn, reason, completed, elapsedMs: elapsed, visibleMode: s.mode }); return }
        if (yieldReq) { audit(dir, { status: 'agent-yielded-for-review', sessionId: sid, turn: payload?.turn, visibleMode: s.mode, completed, elapsedMs: elapsed, reason: clip(yieldReq.reason, 160) }); return }
        if (typeof payload.agent?.steer !== 'function') { audit(dir, { status: 'steer-api-missing', sessionId: sid, turn: payload?.turn }); return }
        stage = 'steer'
        const msg = { id: randomUUID(), role: 'user', source: { kind: 'plugin:task-pacing', form: 'auto-continue', continuationTurn: payload?.turn }, content: [{ type: 'text', text: continuationPrompt(s, sid) }] }
        const r = await payload.agent.steer(msg)
        audit(dir, { status: 'steered-continue', sessionId: sid, turn: payload?.turn, messageId: msg.id, completed, elapsedMs: elapsed, remainingItems: maxItems - completed, remainingMs: Math.max(0, maxMs - elapsed), resultType: typeof r })
      } catch (cause) { audit(dir, { status: 'turn-stopping-error-passed-through', stage, error: cause?.message || String(cause), turn: payload?.turn }) }
    }, { prepend: true })
    return () => { try { off?.() } catch {} }
  }, 'dsh-task-pacing.continuation')

  const registerRoutes = (scope) => {
    const webServer = scope?.webServer ?? scope?.get?.('webServer') ?? ctx?.webServer ?? ctx?.get?.('webServer')
    if (!webServer || typeof webServer.register !== 'function') { audit(dir, { status: 'web-server-unavailable' }); return () => {} }
    const prefix = '/task-pacing'
    const send = (res, status, type, body) => { res.statusCode = status; res.setHeader('content-type', type); res.setHeader('cache-control', 'no-store'); res.setHeader('x-content-type-options', 'nosniff'); res.end(body) }
    const json = (res, status, obj) => send(res, status, 'application/json; charset=utf-8', JSON.stringify(obj))
    const readBody = async req => { let n = 0; const c = []; for await (const x of req) { n += x.length; if (n > 8192) throw new Error('body too large'); c.push(x) } return JSON.parse(Buffer.concat(c).toString('utf8')) }
    const guardWrite = req => String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase() === 'application/json' && String(req.headers['x-task-pacing'] || '') === '1' && (!req.headers['sec-fetch-site'] || ['same-origin', 'none'].includes(String(req.headers['sec-fetch-site']).toLowerCase()))
    const handler = async (req, res) => {
      try {
        const u = new URL(req.url || '/', 'http://127.0.0.1')
        // Some DSH versions pass the original URL; some strip the registered prefix first.
        const rawPath = u.pathname, relative = rawPath === prefix ? '/' : rawPath.startsWith(prefix + '/') ? rawPath.slice(prefix.length) : rawPath
        const sub = relative.replace(/\/+$/, '') || '/'
        if (req.method === 'GET' && sub === '/api/status') return json(res, 200, { ok: true, state: getSession(dir, GLOBAL_SESSION) })
        if (req.method === 'POST' && (sub === '/api/mode' || sub === '/api/limits')) {
          if (!guardWrite(req)) return json(res, 403, { ok: false, error: 'same-origin JSON with x-task-pacing: 1 required' })
          let body; try { body = await readBody(req) } catch (e) { return json(res, 400, { ok: false, error: e.message }) }
          try {
            const state = sub === '/api/mode' ? setMode(dir, GLOBAL_SESSION, body?.mode) : setLimits(dir, GLOBAL_SESSION, body)
            audit(dir, { status: sub === '/api/mode' ? 'mode-changed-from-ui' : 'limits-changed-from-ui', scope: 'installation', mode: state.mode, limits: state.limits })
            return json(res, 200, { ok: true, state })
          } catch (e) { return json(res, 400, { ok: false, error: e?.message || String(e) }) }
        }
        return json(res, 404, { ok: false, error: 'not found' })
      } catch (e) { return json(res, 500, { ok: false, error: e?.message || String(e) }) }
    }
    try { const d = webServer.register({ kind: 'prefix', path: prefix, auth: 'required', handler }); audit(dir, { status: 'route-registered', prefix }); return typeof d === 'function' ? d : () => { try { d?.dispose?.() } catch {} } } catch (e) { audit(dir, { status: 'route-register-failed', error: e?.message || String(e) }); return () => {} }
  }
  // webServer is created after plugins at a cold DSH start. Wait for that optional
  // service instead of probing it once during apply (works on HMR, fails cold boot).
  if (typeof ctx.inject === 'function') ctx.inject(['webServer'], registerRoutes)
  else ctx.effect(() => registerRoutes(ctx), 'dsh-task-pacing.routes')
}
