import { html, useState, useStore, useRun, Icon, Empty, TopBar, Tabs, Markdown, Spinner, ItemRow, toast, go } from '../ui.js'
import * as store from '../store.js'
import { buildEvolution } from '../pipeline.js'
import { topicDescendants, topicPath } from '../actions.js'
import { topicTimeline } from '../related.js'
import { termMastery } from '../gamify.js'
import { buildSession } from '../srs.js'
import { QuizRunner } from './review.js'
import { CreatePanel } from './create.js'
import { MasteryDots } from './terms.js'
import { chronoLinkFor } from './chrono.js'
import { aiReady, fmtDate, relTime, itemDate, shuffle } from '../model.js'

export function coverage(topicId, cards = store.all('cards')) {
  const ids = topicDescendants(topicId)
  const items = store.where('items', it => (it.topic_ids || []).some(x => ids.has(x)))
  const terms = store.where('terms', t => ids.has(t.topic_id))
  const consumed = items.filter(i => ['skimmed', 'read', 'studied'].includes(i.state)).length
  const studied = items.filter(i => i.state === 'studied').length
  const mastered = terms.filter(t => termMastery(t, cards) === 'master').length
  const learning = terms.filter(t => ['learn', 'young'].includes(termMastery(t, cards))).length
  return { items: items.length, consumed, studied, terms: terms.length, mastered, learning, ids }
}

function TopicNode({ t, depth, cards, all }) {
  const c = coverage(t.id, cards)
  const kids = all.filter(x => x.parent_id === t.id)
  return html`<div style=${`margin-left:${depth * 16}px`}>
    <a class="li" href=${'#/topic/' + t.id} style="grid-template-columns:minmax(0,1fr) minmax(0,140px);align-items:center;display:grid;gap:12px">
      <div><div class="li-title">${t.name}</div><div class="li-meta"><span>${c.items}本</span><span>${c.terms}語</span>${t.evolution_at && html`<span>流れ ${relTime(t.evolution_at)}</span>`}</div></div>
      <div class="stack" style="gap:4px">
        <div class="bar" title="消化した資料"><i class="young" style=${`width:${(c.consumed / Math.max(1, c.items)) * 100}%`}></i></div>
        <div class="bar" title="習熟した用語"><i class="ok" style=${`width:${(c.mastered / Math.max(1, c.terms)) * 100}%`}></i></div>
      </div>
    </a>
    ${kids.map(k => html`<${TopicNode} t=${k} depth=${depth + 1} cards=${cards} all=${all} />`)}
  </div>`
}

export function Topics() {
  useStore()
  const all = store.all('topics').sort((a, b) => a.name.localeCompare(b.name, 'ja'))
  const roots = all.filter(t => !t.parent_id || !store.get('topics', t.parent_id))
  const cards = store.all('cards')
  return html`<div>
    <${TopBar} title="トピック" sub="資料はテーマの木に整理され、テーマごとに年表と「ここまでの流れ」が育ちます" />
    <div class="legend mb"><span><i style="background:var(--young)"></i>上の線: 消化した資料の割合</span><span><i style="background:var(--master)"></i>下の線: 習熟した用語の割合</span></div>
    ${roots.length ? html`<section class="card">${roots.map(t => html`<${TopicNode} t=${t} depth=${0} cards=${cards} all=${all} />`)}</section>`
      : html`<${Empty} title="まだトピックがありません" text="資料を AI で整理すると、テーマの木が自動でできます。" />`}
  </div>`
}

export function TopicView({ params }) {
  useStore()
  const [tab, setTab] = useState('flow')
  const [quiz, setQuiz] = useState(null)
  const [busy, run] = useRun()
  const t = store.get('topics', params.id)
  if (!t) return html`<${Empty} title="トピックが見つかりません" />`
  const path = topicPath(t.id)
  const c = coverage(t.id)
  const items = store.where('items', it => (it.topic_ids || []).some(x => c.ids.has(x))).sort((a, b) => String(itemDate(b)).localeCompare(String(itemDate(a))))
  const terms = store.where('terms', x => c.ids.has(x.topic_id)).sort((a, b) => (b.item_ids?.length || 0) - (a.item_ids?.length || 0))
  const kids = store.where('topics', x => x.parent_id === t.id)
  const rows = topicTimeline(c.ids)
  const ev = t.evolution
  const stale = ev && (t.evolution_count || 0) < c.items
  const cards = store.where('cards', x => c.ids.has(x.topic_id))
  if (quiz) return html`<div><${TopBar} title=${t.name} backTo="" /><${QuizRunner} cards=${quiz} onExit=${() => setQuiz(null)} /></div>`
  return html`<div>
    <${TopBar} title=${t.name} sub=${path.length > 1 ? path.slice(0, -1).map(x => x.name).join(' › ') : 'トピック'} backTo="">
      <a class="btn" href=${chronoLinkFor({ type: 'topic', id: t.id }, t.name)}><${Icon} name="timeline" /><span>時系列マップ</span></a>
    <//>
    <div class="kpis mb">
      <div class="kpi"><b class="num">${c.items}</b><span>資料</span></div>
      <div class="kpi"><b class="num">${c.consumed}<small>/${c.items}</small></b><span>消化</span></div>
      <div class="kpi"><b class="num">${c.terms}</b><span>用語</span></div>
      <div class="kpi"><b class="num" style="color:var(--master)">${c.mastered}<small>/${c.terms}</small></b><span>習熟した用語</span></div>
    </div>
    ${kids.length > 0 && html`<div class="chips mb">${kids.map(k => html`<a class="chip on" href=${'#/topic/' + k.id}>${k.name}</a>`)}</div>`}
    <${Tabs} tabs=${[{ key: 'flow', label: 'ここまでの流れ' }, { key: 'timeline', label: '年表', count: rows.length }, { key: 'items', label: '資料', count: items.length }, { key: 'terms', label: '用語', count: terms.length }, { key: 'create', label: '生成' }]} value=${tab} onChange=${setTab} />

    ${tab === 'flow' && html`<div class="stack" style="gap:16px">
      <div class="row">
        <button class="btn primary" disabled=${!aiReady() || busy || !items.length} onClick=${() => run('ev', () => buildEvolution(t.id), '流れを更新しました')}>${busy ? html`<${Spinner} />まとめています…` : html`<${Icon} name="sparkles" />${ev ? '流れを更新' : '流れをまとめる'}`}</button>
        <button class="btn" disabled=${!cards.length} onClick=${() => { const s = buildSession(cards, { limit: 15, newLimit: 15 }); setQuiz(s.length ? s : shuffle(cards).slice(0, 15)) }}><${Icon} name="review" />このテーマでクイズ</button>
        ${ev && html`<span class="small muted">${relTime(t.evolution_at)}に更新${stale ? `・その後 ${c.items - (t.evolution_count || 0)} 本追加` : ''}</span>`}
      </div>
      ${ev ? html`
        ${ev.phases?.length > 0 && html`<div class="phases">${ev.phases.map(p => html`<div class="phase"><b>${p.period}</b><div style="font-weight:800">${p.title}</div><p class="small mt" style="margin-top:4px">${p.summary}</p></div>`)}</div>`}
        <section class="card"><${Markdown} text=${ev.story_md} /></section>
        ${ev.now && html`<div class="why"><b class="small">いまの状況</b><p style="margin-top:4px">${ev.now}</p></div>`}
        <div class="grid g3">
          ${ev.debates?.length > 0 && html`<section class="card flat"><h3>論点</h3><ul class="small">${ev.debates.map(x => html`<li>${x}</li>`)}</ul></section>`}
          ${ev.watch?.length > 0 && html`<section class="card flat"><h3>これから注目</h3><ul class="small">${ev.watch.map(x => html`<li>${x}</li>`)}</ul></section>`}
          ${ev.gaps?.length > 0 && html`<section class="card flat"><h3>まだ足りない観点</h3><ul class="small">${ev.gaps.map(x => html`<li>${x}</li>`)}</ul></section>`}
        </div>` : html`<p class="muted">資料と出来事を時系列に読んで、このテーマがどう進化してきたかを AI がまとめます。</p>`}
    </div>`}

    ${tab === 'timeline' && html`<section class="card">${rows.length ? html`<div class="tl">${rows.map(r => r.kind === 'item'
      ? html`<a class="tl-row item" href=${'#/item/' + r.item.id} style="display:block;text-decoration:none"><div class="tl-date">${fmtDate(r.date)}　資料</div><div style="font-weight:700">${r.item.title}</div><div class="small muted">${r.item.summary?.tldr || ''}</div></a>`
      : html`<div class="tl-row"><div class="tl-date">${fmtDate(r.date)}　出来事</div><div>${r.event.event}</div></div>`)}</div>`
      : html`<p class="muted">まだ年表がありません。</p>`}</section>`}

    ${tab === 'items' && html`<section class="card"><div class="list">${items.map(i => html`<${ItemRow} item=${i} />`)}</div></section>`}

    ${tab === 'terms' && html`<div class="grid g3">${terms.map(x => html`<a class="term-card" href=${'#/term/' + x.id}><div class="row spread nowrap"><b>${x.name}</b><${MasteryDots} m=${termMastery(x)} /></div><p>${x.kind === 'english' ? x.meaning_ja : x.definition}</p></a>`)}</div>`}

    ${tab === 'create' && html`<${CreatePanel} refObj=${{ type: 'topic', id: t.id }} />`}
  </div>`
}
