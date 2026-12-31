/* dsh-task-pacing client: visible controls in DSH's own composer dock. */
window.__ModuleLoader__.load({
  id: 'dsh-task-pacing',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useCallback } = React

    function PacingDock(props) {
      const sid = String(props.sessionId || '')
      const [st, setSt] = useState(null)
      const [open, setOpen] = useState(false)
      const [busy, setBusy] = useState(false)
      const [note, setNote] = useState('')
      const [items, setItems] = useState('32')
      const [minutes, setMinutes] = useState('120')

      const refresh = useCallback(() => {
        if (!sid) return
        fetch('/task-pacing/api/status?sessionId=' + encodeURIComponent(sid), { cache: 'no-store', credentials: 'same-origin' })
          .then(r => r.json()).then(j => setSt(j && j.ok ? j.state : { error: j && j.error || '读取失败' }))
          .catch(e => setSt(old => old || { error: String(e && e.message || e) }))
      }, [sid])
      useEffect(() => {
        refresh()
        const t = setInterval(() => { if (typeof document === 'undefined' || document.visibilityState !== 'hidden') refresh() }, 2500)
        return () => clearInterval(t)
      }, [refresh])

      const continuous = Boolean(st && st.mode === 'continue' && !st.closed)
      const exhausted = Boolean(continuous && st.episode && st.episode.exhausted)
      const running = continuous && !exhausted
      const maxItems = st && st.limits ? st.limits.maxItems : 32
      const maxMinutes = st && st.limits ? st.limits.maxMinutes : 120
      const count = st && st.episode ? st.episode.count || 0 : 0
      const statusText = !st ? '读取中…' : st.error ? '未连接' : running ? '连续长任务 · 自动续步' : exhausted ? '连续长任务 · 本轮已收束' : '逐步停下待审'
      const tone = running ? '#63d6a3' : '#efc37a'
      const small = { fontSize: '12px', lineHeight: 1.45, fontFamily: 'inherit' }
      const choice = (label, kind, disabled, fn) => h('button', {
        type: 'button', disabled, onClick: fn,
        style: { ...small, borderRadius: '8px', padding: '5px 10px', cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.45 : 1,
          color: kind === 'primary' ? '#1a160d' : 'inherit', background: kind === 'primary' ? tone : 'transparent',
          border: kind === 'primary' ? '1px solid transparent' : '1px solid rgba(255,255,255,.16)', fontWeight: kind === 'primary' ? 650 : 400 },
      }, label)

      const act = async (mode) => {
        if (busy) return
        setBusy(true); setNote('')
        try {
          const r = await fetch('/task-pacing/api/mode', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', 'x-task-pacing': '1' }, body: JSON.stringify({ sessionId: sid, mode }) })
          const j = await r.json(); if (!j || !j.ok) throw new Error(j && j.error || '保存失败')
          setSt(j.state); setOpen(false); setNote(mode === 'continue' ? '已切到连续长任务：阶段完成会自动续下一步，达到上限时做完当前这条停下。' : '已切到逐步停下待审：每完成一个阶段就停下，等你审核。')
        } catch (e) { setNote('没切成：' + String(e && e.message || e)) } finally { setBusy(false) }
      }
      const openSettings = () => { setItems(String(maxItems)); setMinutes(String(maxMinutes)); setNote(''); setOpen(!open) }
      const save = async () => {
        if (busy) return
        setBusy(true); setNote('')
        try {
          const r = await fetch('/task-pacing/api/limits', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', 'x-task-pacing': '1' }, body: JSON.stringify({ sessionId: sid, maxItems: Number(items), maxMinutes: Number(minutes) }) })
          const j = await r.json(); if (!j || !j.ok) throw new Error(j && j.error || '保存失败')
          setSt(j.state); setOpen(false); setNote('上限已保存：' + j.state.limits.maxItems + ' 条 / ' + j.state.limits.maxMinutes + ' 分钟。')
        } catch (e) { setNote('没保存：' + String(e && e.message || e)) } finally { setBusy(false) }
      }
      const waitInvite = () => act('continue')
      const inputStyle = { width: '72px', padding: '4px 7px', borderRadius: '7px', border: '1px solid rgba(255,255,255,.16)', background: 'rgba(0,0,0,.22)', color: 'inherit', font: 'inherit' }
      return h('div', { 'data-dsh-task-pacing': 'dock', style: { ...small, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '7px', padding: '4px 2px', color: 'inherit', position: 'relative' } },
        h('button', { type: 'button', onClick: () => setOpen(!open), title: '任务推进方式与额度', style: { ...small, display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '4px 9px', borderRadius: '999px', color: 'inherit', background: 'rgba(255,255,255,.045)', border: '1px solid rgba(255,255,255,.10)', cursor: 'pointer' } },
          h('span', { style: { width: '7px', height: '7px', borderRadius: '50%', background: tone, display: 'inline-block' } }),
          h('span', { style: { opacity: 0.68 } }, '任务推进方式'), h('span', { style: { color: tone, fontWeight: 600 } }, statusText), running ? h('span', { style: { opacity: 0.58 } }, count + '/' + maxItems + ' 条') : null),
        !st || st.error ? null : h('span', { style: { fontSize: '11.5px', opacity: 0.58 } }, '本轮上限 ' + maxItems + ' 条 / ' + maxMinutes + ' 分钟'),
        h('button', { type: 'button', onClick: openSettings, disabled: !st || Boolean(st.error) || busy, style: { ...small, background: 'none', border: 0, color: tone, opacity: 0.82, cursor: 'pointer', padding: '3px 5px' } }, open ? '收起' : '修改上限'),
        note ? h('span', { role: 'status', style: { flexBasis: '100%', color: tone, fontSize: '11.5px', opacity: 0.9 } }, note) : null,
        open && st && !st.error ? h('div', { style: { flexBasis: '100%', marginTop: '2px', padding: '11px 13px', border: '1px solid rgba(255,255,255,.12)', borderRadius: '12px', background: 'rgba(20,24,32,.96)', boxShadow: '0 10px 28px rgba(0,0,0,.24)', display: 'grid', gap: '9px' } },
          h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '7px', alignItems: 'center' } },
            choice('连续长任务', 'primary', busy || running, waitInvite),
            choice('逐步停下待审', 'plain', busy || (!running && !exhausted), () => act('stopped'))),
          h('div', { style: { fontSize: '11.5px', opacity: 0.68 } }, exhausted ? '本轮已到上限并停止自动续步；再点连续长任务或发新消息会开新一段额度。' : running ? '阶段完成会自动接着做；到任一上限时只做完当前这条就停。' : '每完成一个阶段就交回给你审核，不自动续下一步。'),
          h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '9px', alignItems: 'center', fontSize: '12px' } },
            h('span', null, '条数上限'), h('input', { 'aria-label': '条数上限', type: 'number', min: 1, max: 999, step: 1, value: items, onChange: e => setItems(e.target.value), style: inputStyle }),
            h('span', null, '分钟上限'), h('input', { 'aria-label': '分钟上限', type: 'number', min: 1, max: 1440, step: 1, value: minutes, onChange: e => setMinutes(e.target.value), style: inputStyle }),
            choice('保存上限', 'primary', busy, () => { void save() })),
          h('div', { style: { fontSize: '11px', opacity: 0.52 } }, '只控制当前会话的推进节奏，不改变任务内容。到点只停止自动续步，不打断正在完成的这条。')) : null)
    }
    return {
      inject: ['slots'],
      apply(ctx) { ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({ name: 'conversation.composer.dock', id: 'task-pacing', order: 40 }, PacingDock)) },
    }
  },
})
