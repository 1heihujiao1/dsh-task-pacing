#!/usr/bin/env node
/** One-shot agent yield. Usage: node yield-review.mjs <sessionId> "<reason>" */
import { mkdirSync, writeFileSync, appendFileSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { dataDirFor, getSession, GLOBAL_SESSION } from '../index.js'

const [sessionId, ...rest] = process.argv.slice(2)
if (!sessionId) { console.error('usage: node yield-review.mjs <sessionId> "reason"'); process.exit(2) }
const reason = rest.join(' ').trim() || '当前阶段完成，交给用户审核'
const dir = dataDirFor(), s = getSession(dir, GLOBAL_SESSION)
if (s.mode !== 'continue' || s.closed || s.episode?.exhausted) {
  console.error('当前会话没有处于可续步的连续长任务状态，无需交审让行。'); process.exit(1)
}
mkdirSync(dir, { recursive: true })
const req = { requestedAt: new Date().toISOString(), sessionId, reason }
writeFileSync(path.join(dir, 'review-yield.json'), JSON.stringify(req, null, 2) + '\n', 'utf8')
appendFileSync(path.join(dir, 'audit.jsonl'), JSON.stringify({ at: new Date().toISOString(), plugin: 'dsh-task-pacing@0.1.0', status: 'agent-requested-review-yield', visibleMode: s.mode, reason }) + '\n', 'utf8')
console.log(JSON.stringify({ ok: true, visibleMode: s.mode, action: '当前回复结束后交审；不改可见推进方式' }))
