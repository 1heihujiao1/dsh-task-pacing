import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { apply, continuationPrompt, getSession, readStore, reviewPrompt, setLimits, setMode, YIELD_BIN, GLOBAL_SESSION } from '../index.js'

function harness(sid = 's1') {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'dsh-task-pacing-test-'))
  const listeners = {}, options = {}, routes = [], steered = []
  const ctx = {
    on(n, f, o) { listeners[n] = f; options[n] = o; return () => {} },
    effect(f) { f(); return () => {} },
    get(n) { return n === 'webServer' ? { register(r) { routes.push(r); return () => {} } } : undefined },
  }
  process.env.DSH_TASK_PACING_HOME = dir
  apply(ctx)
  return { dir, listeners, options, routes, steered, sid, payload(turn = 1) { return { turn, signal: { aborted: false }, agent: { id: sid, session: { header: { id: sid } }, steer: async m => { steered.push(m) } } } } }
}
const human = (id, text = '继续') => ({ id, role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text }] })
const enter = messages => async () => ({ kind: 'enter', messages })

test('review is the default and a new human message gets the one-stage rule once', async () => {
  const t = harness()
  assert.equal(getSession(t.dir, GLOBAL_SESSION).mode, 'stopped')
  const h = human('h1')
  const d = await t.listeners['agent/pre-step']({ turn: 1, step: 1, agent: t.payload().agent }, enter([h]))
  assert.deepEqual(d.messages.map(x => x.source.kind), ['user', 'plugin:task-pacing'])
  assert.match(d.messages[1].content[0].text, /只推进一个自包含阶段/)
  const again = await t.listeners['agent/pre-step']({ turn: 1, step: 2, agent: t.payload().agent }, enter(d.messages))
  assert.equal(again.messages.filter(x => x.source.kind === 'plugin:task-pacing').length, 1)
  await t.listeners['agent/turn-stopping'](t.payload())
  assert.equal(t.steered.length, 0)
})

test('continuous mode starts a fresh budget for a new human message and never changes mode at limit', async () => {
  const t = harness()
  setLimits(t.dir, GLOBAL_SESSION, { maxItems: 3, maxMinutes: 45 })
  setMode(t.dir, GLOBAL_SESSION, 'continue')
  const d = await t.listeners['agent/pre-step']({ turn: 1, step: 1, agent: t.payload().agent }, enter([human('h1')]))
  assert.ok(d.messages.some(x => /最多 3 条、最长 45 分钟/.test(JSON.stringify(x.content))))
  for (let i = 0; i < 6; i++) await t.listeners['agent/turn-stopping'](t.payload())
  assert.equal(t.steered.length, 2)
  let s = getSession(t.dir, GLOBAL_SESSION)
  assert.equal(s.mode, 'continue'); assert.equal(s.episode.count, 3); assert.equal(s.episode.exhausted, true)
  assert.equal(s.episode.stopReason, 'item-limit-3')
  await t.listeners['agent/pre-step']({ turn: 2, step: 1, agent: t.payload().agent }, enter([human('h2')]))
  s = getSession(t.dir, GLOBAL_SESSION)
  assert.equal(s.episode.count, 0); assert.equal(s.episode.exhausted, false)
})

test('two-hour wall-clock budget stops after finishing the current item', async () => {
  const t = harness()
  setLimits(t.dir, GLOBAL_SESSION, { maxItems: 32, maxMinutes: 120 })
  setMode(t.dir, GLOBAL_SESSION, 'continue')
  const store = readStore(t.dir)
  store.sessions[GLOBAL_SESSION].episode = { count: 4, exhausted: false, startedAt: new Date(Date.now() - 2 * 3600_000 - 1000).toISOString() }
  writeFileSync(path.join(t.dir, 'state.json'), JSON.stringify(store))
  await t.listeners['agent/turn-stopping'](t.payload())
  const s = getSession(t.dir, GLOBAL_SESSION)
  assert.equal(t.steered.length, 0); assert.equal(s.episode.count, 5); assert.equal(s.episode.exhausted, true)
  assert.equal(s.episode.stopReason, 'time-limit-120m'); assert.equal(s.mode, 'continue')
})

test('one-shot yield helper passes exactly one turn without changing visible mode', async () => {
  const t = harness('sess-yield')
  setMode(t.dir, GLOBAL_SESSION, 'continue')
  const r = spawnSync(process.execPath, [YIELD_BIN, t.sid, '阶段完成，交审'], { env: { ...process.env, DSH_TASK_PACING_HOME: t.dir }, encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  assert.equal(existsSync(path.join(t.dir, 'review-yield.json')), true)
  await t.listeners['agent/turn-stopping'](t.payload())
  assert.equal(t.steered.length, 0); assert.equal(getSession(t.dir, GLOBAL_SESSION).mode, 'continue')
  assert.equal(existsSync(path.join(t.dir, 'review-yield.json')), false)
  await t.listeners['agent/turn-stopping'](t.payload())
  assert.equal(t.steered.length, 1)
  assert.match(t.steered[0].content[0].text, new RegExp(t.sid))
  assert.doesNotMatch(t.steered[0].content[0].text, /CAD2BIM|memory-prefetch|大肥鱼/)
})

test('limits reject invalid numbers and API routes are registered behind host auth', async () => {
  const t = harness()
  assert.throws(() => setLimits(t.dir, GLOBAL_SESSION, { maxItems: 0, maxMinutes: 30 }), /条数上限/)
  assert.throws(() => setLimits(t.dir, GLOBAL_SESSION, { maxItems: 32, maxMinutes: 0 }), /时长上限/)
  assert.throws(() => setLimits(t.dir, GLOBAL_SESSION, { maxItems: 2.5, maxMinutes: 30 }), /条数上限/)
  assert.equal(t.routes.length, 1); assert.equal(t.routes[0].path, '/task-pacing'); assert.equal(t.routes[0].auth, 'required')
  assert.equal(t.options['agent/pre-step'].prepend, true); assert.equal(t.options['agent/turn-stopping'].prepend, true)
  assert.match(reviewPrompt(), /普通文字不改变模式/)
  assert.match(continuationPrompt(getSession(t.dir, GLOBAL_SESSION), t.sid), /YIELD_BIN|yield-review\.mjs|review-yield/)
})
