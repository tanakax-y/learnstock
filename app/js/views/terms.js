import { html, useState, useEffect, useRef, useStore, useRun, Icon, Empty, TopBar, Modal, Spinner, toast, go } from '../ui.js'
import * as store from '../store.js'
import { explainAndAddTerm } from '../pipeline.js'
import { termMastery } from '../gamify.js'
import { QuizRunner } from './review.js'
import { topicPath, findTerm } from '../actions.js'
import { STAGE_LABEL } from '../srs.js'
import { TERM_KINDS, TERM_REL, aiReady, fmtDate, norm } from '../model.js'
import { speakEnglish, canSpeak } from '../speech.js'
import { chronoLinkFor } from './chrono.js'

const LEVEL = { new: 0, learn: 1, young: 2, master: 3 }
export function MasteryDots({ m }) { return html`<span class="mastery" title=${STAGE_LABEL[m]}>${[1, 2, 3].map(i => html`<i class=${LEVEL[m] >= i ? 'f' : ''}></i>`)}</span>` }

export function AddTermModal({ onClose, initial = '' }) {
  const [name, setName] = useState(initial)
  const [hint, setHint] = useState('')
  const [busy, run] = useRun()
  const exist = name.trim() && findTerm(name.trim())
  const submit = e => {
    e.preventDefault()
    if (!name.trim()) return
    run('add', async () => { const t = await explainAndAddTerm(name.trim(), { hint }); onClose(); go('/term/' + t.id) }, '用語を追加しました')
  }
  return html`<${Modal} title="気になる言葉を調べる" onClose=${onClose}>
    <form class="stack" onSubmit=${submit}>
      <div class="field"><label for="tn">言葉</label><input id="tn" class="input" value=${name} onInput=${e => setName(e.target.value)} placeholder="例: ジョブ理論、MCP、leverage" autofocus /></div>
      <div class="field"><label for="th">どこで見たか・補足（任意）</label><input id="th" class="input" value=${hint} onInput=${e => setHint(e.target.value)} placeholder="例: 日経の生成AIの記事で" /></div>
      ${exist && html`<p class="note">「<a href=${'#/term/' + exist.id} onClick=${onClose}>${exist.name}</a>」はもうワード帳にあります。調べ直すと関連語などを補います。</p>`}
      ${!aiReady() && html`<p class="note warn">AI が未接続です。<a href="#/settings" onClick=${onClose}>設定</a>から接続してください。</p>`}
      <button class="btn primary" disabled=${!name.trim() || !aiReady() || busy}>${busy ? html`<${Spinner} />調べています…` : html`<${Icon} name="sparkles" />AI で調べて追加`}</button>
      <p class="hint">定義・背景・例・関連語（上位概念・対比など）をまとめ、暗記カードも作ります。</p>
    </form>
  <//>`
}

const FILTERS = [['all', 'すべて'], ['starred', '気になる'], ['concept', '概念'], ['framework', 'フレームワーク'], ['term', '用語'], ['tech', '技術'], ['people', '企業・人物'], ['english', '英単語']]
export function Terms({ query }) {
  useStore()
  const [f, setF] = useState('all')
  const [text, setText] = useState('')
  const [sort, setSort] = useState('new')
  const [adding, setAdding] = useState(query.get('add') === '1')
  const cards = store.all('cards')
  const all = store.all('terms')
  const w = norm(text)
  let list = all.filter(t => (f === 'all' || (f === 'starred' ? t.starred : f === 'people' ? (t.kind === 'org' || t.kind === 'person') : t.kind === f)) &&
    (!w || norm([t.name, t.reading, (t.aliases || []).join(' '), t.meaning_ja].join(' ')).includes(w)))
  const m = new Map(list.map(t => [t.id, termMastery(t, cards)]))
  list = list.sort((a, b) => sort === 'freq' ? (b.item_ids?.length || 0) - (a.item_ids?.length || 0) : sort === 'mastery' ? LEVEL[m.get(a.id)] - LEVEL[m.get(b.id)] : sort === 'abc' ? (a.reading || a.name).localeCompare(b.reading || b.name, 'ja') : (a.created_at < b.created_at ? 1 : -1))
  const stages = { new: 0, learn: 0, young: 0, master: 0 }
  for (const t of all) stages[termMastery(t, cards)]++
  return html`<div>
    <${TopBar} title="ワード帳" sub=${`${all.length} 語　習熟 ${stages.master}・定着中 ${stages.young}・学習中 ${stages.learn}・未学習 ${stages.new}`}>
      <button class="btn primary" onClick=${() => setAdding(true)}><${Icon} name="add" /><span>調べる</span></button>
    <//>
    <div class="row mb nowrap">
      <input class="input grow" type="search" placeholder="言葉・読み・意味で検索" value=${text} onInput=${e => setText(e.target.value)} aria-label="検索" />
      <select class="select" style="width:auto" value=${sort} onChange=${e => setSort(e.target.value)} aria-label="並び順">
        <option value="new">新しい順</option><option value="freq">登場回数順</option><option value="mastery">習熟の浅い順</option><option value="abc">五十音順</option>
      </select>
    </div>
    <div class="filters mb">${FILTERS.map(([k, v]) => html`<button class=${'chip' + (f === k ? ' on' : '')} onClick=${() => setF(k)}>${v}</button>`)}</div>
    <div class="row mb"><a class="btn sm" href="#/review?deck=terms"><${Icon} name="review" />用語を復習</a><a class="btn sm" href="#/review?deck=english">英単語を復習</a><a class="btn sm ghost" href="#/map"><${Icon} name="graph" />マップで見る</a></div>
    ${list.length ? html`<div class="grid g3">${list.slice(0, 400).map(t => html`<a class="term-card" href=${'#/term/' + t.id}>
      <div class="row spread nowrap"><b>${t.starred ? '★ ' : ''}${t.name}</b><${MasteryDots} m=${m.get(t.id)} /></div>
      <p>${t.kind === 'english' ? t.meaning_ja || t.definition : t.definition}</p>
      <div class="li-meta"><span class="chip">${TERM_KINDS[t.kind] || '用語'}</span>${(t.item_ids || []).length > 0 && html`<span>${t.item_ids.length}本に登場</span>`}</div>
    </a>`)}</div>` : html`<${Empty} title="まだ言葉がありません" text="資料を整理するか、気になる言葉を調べて追加しましょう。" />`}
    ${adding && html`<${AddTermModal} onClose=${() => setAdding(false)} />`}
  </div>`
}

/** 用語を中心にした関連語の放射図 */
function RelGraph({ term, rels }) {
  const W = 640, H = 300, cx = W / 2, cy = H / 2
  const n = rels.length
  return html`<svg class="mini-graph" viewBox=${`0 0 ${W} ${H}`} role="img" aria-label=${`${term.name} の関連語`}>
    ${rels.map((r, i) => { const a = (i / n) * Math.PI * 2 - Math.PI / 2, x = cx + Math.cos(a) * 230, y = cy + Math.sin(a) * 110; return html`<g>
      <line x1=${cx} y1=${cy} x2=${x} y2=${y} stroke-dasharray=${r.term ? '' : '4 4'} />
      <text class="lbl" x=${(cx + x) / 2} y=${(cy + y) / 2 - 4} text-anchor="middle">${TERM_REL[r.relation] || ''}</text>
      <a href=${r.term ? '#/term/' + r.term.id : null} style="cursor:pointer" onClick=${r.term ? null : e => { e.preventDefault(); r.onAdd?.() }}>
        <circle cx=${x} cy=${y} r="7" fill=${r.term ? 'var(--deep)' : 'var(--panel)'} stroke="var(--deep)" stroke-width="2" />
        <text x=${x} y=${y + 22} text-anchor="middle">${r.name}</text>
      </a>
    </g>` })}
    <circle cx=${cx} cy=${cy} r="12" fill="var(--accent)" />
    <text x=${cx} y=${cy + 30} text-anchor="middle" style="font-weight:800;font-size:15px">${term.name}</text>
  </svg>`
}

export function TermView({ params }) {
  useStore()
  const [quiz, setQuiz] = useState(false)
  const [adding, setAdding] = useState('')
  const [edit, setEdit] = useState(false)
  const [busy, run] = useRun()
  const t = store.get('terms', params.id)
  if (!t) return html`<${Empty} title="用語が見つかりません" />`
  const cards = store.where('cards', c => c.term_id === t.id)
  const m = termMastery(t)
  const links = store.where('links', l => l.from_type === 'term' && (l.from_id === t.id || l.to_id === t.id))
  const linked = links.map(l => ({ term: store.get('terms', l.from_id === t.id ? l.to_id : l.from_id), relation: l.type, note: l.reason })).filter(x => x.term)
  const linkedIds = new Set(linked.map(x => x.term.id))
  const pending = (t.related_names || []).filter(r => { const x = findTerm(r.name); return !x || !linkedIds.has(x.id) && x.id !== t.id }).map(r => ({ ...r, term: findTerm(r.name) }))
  const rels = [...linked.map(x => ({ ...x, name: x.term.name })), ...pending.map(r => ({ name: r.name, relation: r.relation, term: r.term, onAdd: () => setAdding(r.name) }))].slice(0, 12)
  const contexts = [...(t.contexts || [])].sort((a, b) => String(a.date).localeCompare(String(b.date)))
  const topic = t.topic_id && store.get('topics', t.topic_id)
  if (quiz) return html`<div><${TopBar} title=${t.name} backTo="" /><${QuizRunner} cards=${cards} onExit=${() => setQuiz(false)} /></div>`
  return html`<div>
    <${TopBar} title="" backTo="">
      ${t.kind !== 'english' && html`<a class="icon-btn" href=${chronoLinkFor({ type: 'term', id: t.id }, t.name)} aria-label="時系列マップ" title="時系列マップ"><${Icon} name="timeline" /></a>`}
      <button class=${'icon-btn' + (t.starred ? ' on' : '')} onClick=${() => store.patch('terms', t.id, { starred: !t.starred })} aria-label="気になる"><${Icon} name="star" /></button>
      <button class="icon-btn" onClick=${() => setEdit(true)} aria-label="編集"><${Icon} name="settings" /></button>
      <button class="icon-btn" onClick=${() => { if (confirm(`「${t.name}」とそのカードを削除しますか？`)) { cards.forEach(c => store.remove('cards', c.id)); links.forEach(l => store.remove('links', l.id)); store.remove('terms', t.id); go('/terms') } }} aria-label="削除"><${Icon} name="trash" /></button>
    <//>
    <div class="term-head mb">
      <div class="row"><span class="chip">${TERM_KINDS[t.kind] || '用語'}</span>${topic && html`<a class="chip on" href=${'#/topic/' + topic.id}>${topicPath(topic.id).map(x => x.name).join(' › ')}</a>`}<span class="row small muted"><${MasteryDots} m=${m} />${STAGE_LABEL[m]}</span></div>
      <div class="row"><h1 class="term-name">${t.name}</h1>${t.kind === 'english' && canSpeak() && html`<button class="icon-btn" onClick=${() => speakEnglish(t.name)} aria-label="発音"><${Icon} name="speaker" /></button>`}</div>
      ${(t.reading || t.aliases?.length > 0) && html`<div class="reading">${t.reading}${t.aliases?.length ? `　別名: ${t.aliases.join('、')}` : ''}</div>`}
    </div>
    <div class="grid g2">
      <section class="card">
        ${t.kind === 'english' && t.meaning_ja && html`<p class="tldr mb">${t.meaning_ja}</p>`}
        <h3>定義</h3><p class="mt" style="margin-top:4px">${t.definition}</p>
        ${t.background && html`<h3 class="mt">背景・由来</h3><p style="margin-top:4px">${t.background}</p>`}
        ${t.example && html`<h3 class="mt">例</h3><p style="margin-top:4px">${t.example}</p>`}
        ${t.why_important && html`<div class="why mt small">${t.why_important}</div>`}
      </section>
      <section class="card">
        <div class="card-head"><h2>関連語</h2><span class="tiny muted">点線はまだワード帳に無い語（タップで調べる）</span></div>
        ${rels.length ? html`<${RelGraph} term=${t} rels=${rels} />` : html`<p class="muted small">関連語はまだありません。</p>`}
        ${pending.length > 0 && html`<div class="chips mt">${pending.map(r => html`<button class="chip" onClick=${() => setAdding(r.name)}>＋ ${r.name}<span class="tiny muted">（${TERM_REL[r.relation] || '関連'}）</span></button>`)}</div>`}
      </section>
    </div>
    <section class="card mt">
      <div class="card-head"><h2>使われ方の履歴</h2><span class="tiny muted">初出 ${fmtDate(t.first_seen_at)}</span></div>
      ${contexts.length ? html`<div class="tl">${contexts.map(c => { const it = store.get('items', c.item_id); return html`<div class="tl-row item"><div class="tl-date">${fmtDate(c.date)}</div>${it ? html`<a href=${'#/item/' + it.id} style="font-weight:700;text-decoration:none">${it.title}</a>` : ''}<p class="small" style="margin-top:2px">${c.text}</p></div>` })}</div>`
        : html`<p class="muted small">資料にこの言葉が出てくると、どの記事でどう使われたかがここに時系列で並びます。</p>`}
    </section>
    <section class="card mt">
      <div class="card-head"><h2>カード <span class="num muted">${cards.length}</span></h2></div>
      <div class="row"><button class="btn primary" disabled=${!cards.length} onClick=${() => setQuiz(true)}><${Icon} name="play" />この言葉のカードを解く</button></div>
      ${t.note !== undefined && html`<div class="field mt"><label>メモ</label><textarea class="textarea" style="min-height:80px" value=${t.note || ''} onBlur=${e => e.target.value !== (t.note || '') && store.patch('terms', t.id, { note: e.target.value })} aria-label="メモ"></textarea></div>`}
    </section>
    ${adding && html`<${AddTermModal} initial=${adding} onClose=${() => setAdding('')} />`}
    ${edit && html`<${EditTerm} t=${t} onClose=${() => setEdit(false)} />`}
  </div>`
}

function EditTerm({ t, onClose }) {
  const [v, setV] = useState({ name: t.name, reading: t.reading || '', kind: t.kind, definition: t.definition || '', background: t.background || '', example: t.example || '', meaning_ja: t.meaning_ja || '' })
  const set = k => e => setV({ ...v, [k]: e.target.value })
  return html`<${Modal} title="用語を編集" onClose=${onClose}>
    <div class="stack">
      <div class="field"><label>見出し語</label><input class="input" value=${v.name} onInput=${set('name')} /></div>
      <div class="field"><label>読み</label><input class="input" value=${v.reading} onInput=${set('reading')} /></div>
      <div class="field"><label>種類</label><select class="select" value=${v.kind} onChange=${set('kind')}>${Object.entries(TERM_KINDS).map(([k, l]) => html`<option value=${k}>${l}</option>`)}</select></div>
      ${v.kind === 'english' && html`<div class="field"><label>意味</label><input class="input" value=${v.meaning_ja} onInput=${set('meaning_ja')} /></div>`}
      <div class="field"><label>定義</label><textarea class="textarea" value=${v.definition} onInput=${set('definition')}></textarea></div>
      <div class="field"><label>背景・由来</label><textarea class="textarea" value=${v.background} onInput=${set('background')}></textarea></div>
      <div class="field"><label>例</label><textarea class="textarea" style="min-height:70px" value=${v.example} onInput=${set('example')}></textarea></div>
      <button class="btn primary" onClick=${() => { store.patch('terms', t.id, v); toast('保存しました'); onClose() }}>保存</button>
    </div>
  <//>`
}
