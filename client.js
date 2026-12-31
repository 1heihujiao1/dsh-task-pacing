/* dsh-task-pacing client — a first-class page in DSH Settings → sidebar. */
window.__ModuleLoader__.load({
  id: 'dsh-task-pacing',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useCallback } = React

    function TaskPacingSettings() {
      const [st, setSt] = useState(null)
      const [busy, setBusy] = useState(false)
      const [note, setNote] = useState('')
      const [items, setItems] = useState('32')
      const [minutes, setMinutes] = useState('120')
      const refresh = useCallback(() => {
        fetch('/task-pacing/api/status', { cache: 'no-store', credentials: 'same-origin' })
          .then(r => r.json()).then(j => setSt(j && j.ok ? j.state : { error: j && j.error || '读取失败' }))
          .catch(e => setSt(old => old || { error: String(e && e.message || e) }))
      }, [])
      useEffect(() => {
        refresh()
        const t = setInterval(() => { if (typeof document === 'undefined' || document.visibilityState !== 'hidden') refresh() }, 2000)
        return () => clearInterval(t)
      }, [refresh])

      const continuous = Boolean(st && st.mode === 'continue' && !st.closed)
      const exhausted = Boolean(continuous && st.episode && st.episode.exhausted)
      const running = continuous && !exhausted
      const maxItems = st && st.limits ? st.limits.maxItems : 32
      const maxMinutes = st && st.limits ? st.limits.maxMinutes : 120
      const count = st && st.episode ? Number(st.episode.count) || 0 : 0
      const statusText = !st ? '读取中…' : st.error ? '后端未连接' : running ? '连续长任务 · 自动续步' : exhausted ? '连续长任务 · 本轮已收束' : '逐步停下待审'
      const tone = running ? '#16875c' : exhausted ? '#9a6418' : '#b17420'
      const border = '1px solid rgba(127,127,127,.22)'
      const cardBg = 'rgba(127,127,127,.075)'
      const btn = (label, primary, disabled, fn) => h('button', {
        type: 'button', disabled, onClick: fn,
        style: { fontSize: '13px', lineHeight: 1.45, fontFamily: 'inherit', borderRadius: '9px', padding: '8px 15px', cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.45 : 1,
          color: primary ? '#fff' : 'inherit', background: primary ? tone : 'transparent', border: primary ? '1px solid transparent' : border, fontWeight: primary ? 650 : 450 },
      }, label)

      const changeMode = async mode => {
        if (busy) return
        setBusy(true); setNote('')
        try {
          const r = await fetch('/task-pacing/api/mode', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', 'x-task-pacing': '1' }, body: JSON.stringify({ mode }) })
          const j = await r.json(); if (!j || !j.ok) throw new Error(j && j.error || '保存失败')
          setSt(j.state); setItems(String(j.state.limits.maxItems)); setMinutes(String(j.state.limits.maxMinutes))
          setNote(mode === 'continue' ? '已切到连续长任务：阶段完成会自动续下一步，到上限时做完当前这条停下。' : '已切到逐步停下待审：每完成一个阶段就停下，等你审核。')
        } catch (e) { setNote('没切成：' + String(e && e.message || e)) } finally { setBusy(false) }
      }
      const saveLimits = async () => {
        if (busy) return
        setBusy(true); setNote('')
        try {
          const r = await fetch('/task-pacing/api/limits', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', 'x-task-pacing': '1' }, body: JSON.stringify({ maxItems: Number(items), maxMinutes: Number(minutes) }) })
          const j = await r.json(); if (!j || !j.ok) throw new Error(j && j.error || '保存失败')
          setSt(j.state); setItems(String(j.state.limits.maxItems)); setMinutes(String(j.state.limits.maxMinutes)); setNote('上限已保存：' + j.state.limits.maxItems + ' 条 / ' + j.state.limits.maxMinutes + ' 分钟。')
        } catch (e) { setNote('没保存：' + String(e && e.message || e)) } finally { setBusy(false) }
      }
      const input = { width: '88px', boxSizing: 'border-box', padding: '7px 9px', borderRadius: '8px', border, background: 'transparent', color: 'inherit', font: 'inherit', fontSize: '13px' }
      const labelStyle = { display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', color: 'inherit' }
      const percentItems = Math.min(100, Math.round(count / Math.max(1, maxItems) * 100))
      const bar = (value, color) => h('div', { style: { height: '5px', background: 'rgba(127,127,127,.18)', borderRadius: '99px', overflow: 'hidden', marginTop: '6px' } }, h('div', { style: { width: value + '%', height: '100%', background: color, borderRadius: '99px' } }))
      return h('section', { 'data-dsh-task-pacing': 'settings', style: { color: 'inherit', fontFamily: 'inherit', maxWidth: '760px', margin: '0 auto', padding: '28px 30px 40px', boxSizing: 'border-box' } },
        h('div', { style: { fontSize: '12px', opacity: 0.58, letterSpacing: '0.04em', marginBottom: '6px' } }, '独立插件 · dsh-task-pacing'),
        h('h1', { style: { fontSize: '24px', lineHeight: 1.3, fontWeight: 650, margin: '0 0 8px' } }, '任务推进方式'),
        h('p', { style: { fontSize: '13.5px', lineHeight: 1.7, opacity: 0.66, margin: '0 0 22px' } }, '只控制当前 DSH 的推进节奏，不限定任务内容。这里的设置对本机这个 DSH 的所有会话生效。'),
        h('div', { style: { border, borderRadius: '16px', padding: '20px 22px', background: cardBg } },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' } },
            h('span', { style: { display: 'inline-block', width: '9px', height: '9px', borderRadius: '50%', background: tone, boxShadow: running ? '0 0 0 4px rgba(22,135,92,.14)' : 'none' } }),
            h('strong', { style: { fontSize: '16px', fontWeight: 650, color: running ? '#16875c' : tone } }, statusText),
            h('span', { style: { marginLeft: 'auto', fontSize: '12.5px', opacity: 0.68 } }, '本轮 ' + count + ' / ' + maxItems + ' 条 · ' + maxMinutes + ' 分钟上限')),
          h('p', { style: { fontSize: '13.5px', lineHeight: 1.75, margin: '14px 0 4px', opacity: 0.86 } },
            running ? '阶段完成后不会自动停：运行时会把下一步送回同一轮。到任一上限时，只做完当前这条就停止自动续步。' : exhausted ? '本轮额度已经到点：当前这条已做完并停止自动续步。新的用户消息或重新选择连续长任务会开新一段额度。' : '每完成一个自包含阶段就交回给你审核，不自动开始下一步。无论你在消息里怎么口头催促，普通文字都不改变这个模式。'),
          h('div', { style: { marginTop: '16px', maxWidth: '460px' } },
            h('div', { style: { fontSize: '12px', opacity: 0.6 } }, '本轮已用条数'), bar(percentItems, tone),
            h('div', { style: { display: 'flex', gap: '10px', marginTop: '20px', flexWrap: 'wrap' } },
              btn('连续长任务', running, busy || !st || Boolean(st.error) || running, () => { void changeMode('continue') }),
              btn('逐步停下待审', false, busy || !st || Boolean(st.error) || (!running && !exhausted), () => { void changeMode('stopped') }))),
          h('div', { style: { height: '1px', background: 'rgba(127,127,127,.18)', margin: '22px 0 18px' } }),
          h('div', { style: { fontSize: '14px', fontWeight: 650, marginBottom: '4px' } }, '本轮额度'),
          h('p', { style: { fontSize: '12.5px', lineHeight: 1.65, opacity: 0.62, margin: '0 0 14px' } }, '条数与时长是两个独立上限，先到哪个算哪个。修改保存后立即生效，正在进行的这一轮也按新值判断。'),
          h('div', { style: { display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' } },
            h('label', { style: labelStyle }, '最多条数', h('input', { 'aria-label': '最多条数', type: 'number', min: 1, max: 999, step: 1, value: items, onChange: e => setItems(e.target.value), style: input }), '条'),
            h('label', { style: labelStyle }, '最长时长', h('input', { 'aria-label': '最长时长（分钟）', type: 'number', min: 1, max: 1440, step: 1, value: minutes, onChange: e => setMinutes(e.target.value), style: input }), '分钟'),
            btn('保存上限', true, busy || !st || Boolean(st.error), () => { void saveLimits() })),
          !st || st.error ? h('div', { role: 'alert', style: { fontSize: '12.5px', color: '#b23b3b', marginTop: '14px' } }, !st ? '正在读取插件状态…' : '读取失败：' + st.error) : null,
          note ? h('div', { role: 'status', style: { fontSize: '12.5px', lineHeight: 1.6, color: tone, marginTop: '15px' } }, note) : null),
        h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(210px,1fr))', gap: '10px', marginTop: '16px' } },
          [['连续长任务', '运行时在每次收尾裁决并自动续步；预算到点只停自动续步，不打断当前这条。'], ['逐步停下待审', '模式约束随每条真实消息送达；默认状态，适合每阶段都要你过目的任务。'], ['主动交审', '连续模式下我也可以主动交审一次：只放行当前轮，不替你改掉连续开关。']].map(([title, body]) => h('div', { key: title, style: { border, borderRadius: '12px', padding: '13px 14px' } }, h('div', { style: { fontSize: '12.5px', fontWeight: 650, marginBottom: '5px' } }, title), h('div', { style: { fontSize: '12px', lineHeight: 1.65, opacity: 0.64 } }, body)))))
    }
    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.effect(() => ctx.slots.inject('settings.section', () => ctx.slots.register({ name: 'settings.section', id: 'task-pacing', order: 8, label: () => '任务推进方式' }, TaskPacingSettings)), 'dsh-task-pacing: settings section')
      },
    }
  },
})
