// 学習履歴: いつ・何を学んだかを日ごとに並べ、資料・用語・問いへそこから戻れるようにする
import { html, useState, useStore, Icon, TopBar, Empty } from '../ui.js'
import * as store from '../store.js'
import { ACT_LABEL, BADGES } from '../gamify.js'
import { localDay, parseDay, addDays, norm } from '../model.js'
import { CREATION_KINDS } from './create.js'
import { PONDER_TYPES } from './ponder.js'

const GROUPS = {
  all: 'すべて',
  items: '資料',
  review: '復習',
  terms: '用語',
  think: '問い・生成',
}
const groupOf = t => t.startsWith('item_') ? 'items' : t === 'card_review' ? 'review' : t.startsWith('term_') ? 'terms' : (t.startsWith('ponder_') || t === 'creation' || t === 'weekly') ? 'think' : 'other'
const PERIODS = [['7', '7日'], ['30', '30日'], ['90', '90日'], ['all', 'すべて']]
const WD = '日月火水木金土'
const hm = iso => { const d = new Date(iso); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }
const dayTitle = day => { const d = parseDay(day); const t = localDay(), y = localDay(addDays(new Date(), -1)); return `${d.getMonth() + 1}月${d.getDate()}日（${WD[d.getDay()]}）${day === t ? '・今日' : day === y ? '・昨日' : ''}` }
const STATE_TEXT = { new: '未読', skimmed: '要約を読んだ', read: '読了', studied: '学習済', archived: 'アーカイブ' }

/** 1件の記録が指す先（タイトル・リンク・補足） */
function target(a) {
  if (a.ref_table === 'items') {
    const it = store.get('items', a.ref_id)
    return it ? { title: it.title || it.url || '（無題）', href: '#/item/' + it.id, sub: [it.source, STATE_TEXT[it.state || 'new']].filter(Boolean).join('・') } : { title: '（削除した資料）' }
  }
  if (a.ref_table === 'terms') { const t = store.get('terms', a.ref_id); return t ? { title: t.name, href: '#/term/' + t.id } : { title: '（削除した用語）' } }
  if (a.ref_table === 'creations') {
    const c = store.get('creations', a.ref_id)
    if (!c) return { title: '（削除したもの）' }
    if (c.kind === 'ponder') return { title: c.data?.text || c.title, href: '#/ponder/' + c.id, sub: PONDER_TYPES[c.data?.type] }
    return { title: c.title, href: '#/create/' + c.id, sub: CREATION_KINDS[c.kind] }
  }
  if (a.type === 'badge') return { title: `「${BADGES.find(b => b.id === a.meta?.id)?.name || ''}」` }
  if (a.type === 'feed_skim') return { title: `新着 ${a.meta?.count || 0}件`, href: '#/feeds' }
  return { title: '' }
}

/** 続けて解いた復習カードを1行にまとめる */
function collapse(acts) {
  const rows = []
  for (const a of acts) {
    const last = rows[rows.length - 1]
    if (a.type === 'card_review' && last?.review && new Date(last.from) - new Date(a.occurred_at) < 30 * 60e3) {
      last.n++; last.ok += a.meta?.correct ? 1 : 0; last.xp += a.xp || 0; last.from = a.occurred_at
      const it = store.get('items', store.get('cards', a.ref_id)?.item_id)
      if (it && !last.items.some(x => x.id === it.id)) last.items.push(it)
      continue
    }
    if (a.type === 'card_review') {
      const it = store.get('items', store.get('cards', a.ref_id)?.item_id)
      rows.push({ review: true, id: a.id, to: a.occurred_at, from: a.occurred_at, n: 1, ok: a.meta?.correct ? 1 : 0, xp: a.xp || 0, items: it ? [it] : [] })
    } else rows.push({ a, id: a.id })
  }
  return rows
}

export function History({ query }) {
  useStore()
  const [group, setGroup] = useState(query.get('type') || 'all')
  const [period, setPeriod] = useState(query.get('day') ? 'all' : '30')
  const [day, setDay] = useState(query.get('day') || '')
  const [q, setQ] = useState('')
  const [showDays, setShowDays] = useState(14)
  const since = period === 'all' ? '' : localDay(addDays(new Date(), -(Number(period) - 1)))
  const words = norm(q).split(/\s+/).filter(Boolean)
  const acts = store.where('activity', a => a.type !== 'item_added' || group === 'items')
    .filter(a => (group === 'all' || groupOf(a.type) === group) && (!day || a.day === day) && (!since || a.day >= since))
    .filter(a => !words.length || words.every(w => norm(`${target(a).title} ${ACT_LABEL[a.type] || ''}`).includes(w)))
    .sort((a, b) => (a.occurred_at < b.occurred_at ? 1 : -1))
  const byDay = new Map()
  for (const a of acts) { if (!byDay.has(a.day)) byDay.set(a.day, []); byDay.get(a.day).push(a) }
  const days = [...byDay.keys()]

  return html`<div>
    <${TopBar} title="学習履歴" sub="いつ・何を学んだか。読んだ資料にもここから戻れます" />
    <section class="card mb stack" style="gap:10px">
      <input class="input" type="search" placeholder="資料のタイトルや用語で探す" value=${q} onInput=${e => setQ(e.target.value)} aria-label="履歴を検索" />
      <div class="chips">${Object.entries(GROUPS).map(([k, l]) => html`<button class=${'chip' + (group === k ? ' on' : '')} onClick=${() => setGroup(k)}>${l}</button>`)}</div>
      <div class="chips">
        ${day ? html`<button class="chip on" onClick=${() => { setDay(''); setPeriod('30') }}>${dayTitle(day)} だけ ×</button>`
          : PERIODS.map(([k, l]) => html`<button class=${'chip' + (period === k ? ' on' : '')} onClick=${() => setPeriod(k)}>${l}</button>`)}
      </div>
    </section>
    ${days.length === 0 ? html`<${Empty} title="記録がありません" text=${q || group !== 'all' || day ? '条件を変えてみてください。' : '資料を読んだり復習したりすると、ここに記録が残ります。'} />` : ''}
    ${days.slice(0, showDays).map(d => {
      const list = byDay.get(d)
      const xp = list.reduce((s, a) => s + (a.xp || 0), 0)
      const items = new Set(list.filter(a => a.ref_table === 'items' && a.type !== 'item_added').map(a => a.ref_id)).size
      const reviews = list.filter(a => a.type === 'card_review').length
      return html`<section class="card mb">
        <div class="card-head"><h2>${dayTitle(d)}</h2><span class="small muted">${[xp && `${xp} XP`, items && `資料 ${items}本`, reviews && `復習 ${reviews}枚`].filter(Boolean).join('・')}</span></div>
        <div class="list hist">${collapse(list).map(r => r.review
          ? html`<div class="li hist-row"><span class="num small muted">${hm(r.from)}${r.from !== r.to ? '〜' + hm(r.to) : ''}</span>
              <div><div><span class="chip sea">復習</span> ${r.n}枚（正解 ${r.ok}）</div>
                ${r.items.length > 0 && html`<div class="small muted">${r.items.slice(0, 3).map((it, i) => html`${i ? '、' : ''}<a href=${'#/item/' + it.id}>${it.title}</a>`)}${r.items.length > 3 ? ` ほか${r.items.length - 3}本` : ''}</div>`}</div>
              <span class="num small muted">${r.xp ? '+' + r.xp : ''}</span></div>`
          : (() => { const a = r.a, t = target(a); return html`<div class="li hist-row"><span class="num small muted">${hm(a.occurred_at)}</span>
              <div><div><span class=${'chip' + (a.type === 'item_viewed' ? '' : ' sea')}>${ACT_LABEL[a.type] || a.type}</span> ${t.href ? html`<a href=${t.href}>${t.title}</a>` : t.title}</div>
                ${t.sub && html`<div class="small muted">${t.sub}</div>`}</div>
              <span class="num small muted">${a.xp ? '+' + a.xp : ''}</span></div>` })())}</div>
      </section>`
    })}
    ${days.length > showDays && html`<div class="row" style="justify-content:center"><button class="btn" onClick=${() => setShowDays(n => n + 14)}><${Icon} name="more" />もっと見る（あと${days.length - showDays}日）</button></div>`}
  </div>`
}
