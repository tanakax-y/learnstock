import { html, useState, useRef, useMemo, useStore, Icon, Empty, TopBar, Tabs, go, toast } from '../ui.js'
import * as store from '../store.js'
import { setItemState, archiveItem, answerCard } from '../actions.js'
import { QuizRunner } from './review.js'
import { pickToday } from './today.js'
import { buildSession, stage } from '../srs.js'
import { termMastery, dayStats } from '../gamify.js'
import { ITEM_KINDS, TERM_KINDS, fmtDate, itemDate, settings, shuffle } from '../model.js'
import { speakEnglish, canSpeak } from '../speech.js'

export function Quick({ query }) {
  const [mode, setMode] = useState(query.get('mode') || 'read')
  return html`<div>
    <${TopBar} title="サクッと" sub="スキマ時間に、要約・クイズ・ワードを少しずつ" />
    <${Tabs} tabs=${[{ key: 'read', label: '要約を読む' }, { key: 'quiz', label: '1分クイズ' }, { key: 'words', label: 'ワード3つ' }]} value=${mode} onChange=${setMode} />
    ${mode === 'read' && html`<${SwipeRead} />`}
    ${mode === 'quiz' && html`<${MiniQuiz} />`}
    ${mode === 'words' && html`<${Words} />`}
  </div>`
}

function SwipeRead() {
  useStore()
  const [skipped, setSkipped] = useState(() => new Set())
  const [done, setDone] = useState(0)
  const [dx, setDx] = useState(0)
  const start = useRef(null)
  const items = store.all('items')
  const deck = pickToday(items, 50).filter(i => !skipped.has(i.id))
  const top = deck[0], next = deck[1]
  const act = (kind, it = top) => {
    if (!it) return
    if (kind === 'skim') { setItemState(it, 'skimmed'); setDone(d => d + 1) }
    if (kind === 'later') { store.patch('items', it.id, { later: true }); setSkipped(s => new Set(s).add(it.id)); toast('「あとでじっくり」に入れました') }
    if (kind === 'archive') { archiveItem(it); setDone(d => d + 1) }
    if (kind === 'open') go('/item/' + it.id)
    setDx(0)
  }
  if (!top) return html`<${Empty} title=${done ? `${done}本を消化しました` : '未読の要約はありません'} text="新しい資料が整理されると、ここに並びます。上の「1分クイズ」もどうぞ。" />`
  const s = top.summary || {}
  const onDown = e => { if (e.target.closest('button,a')) return; start.current = { x: e.clientX, y: e.clientY, id: e.pointerId }; e.currentTarget.setPointerCapture?.(e.pointerId) }
  const onMove = e => { if (start.current) { const d = e.clientX - start.current.x; if (Math.abs(d) > 6) setDx(d) } }
  const onUp = () => { if (!start.current) return; start.current = null; if (dx > 90) act('skim'); else if (dx < -90) act('later'); else setDx(0) }
  return html`<div>
    <p class="small muted mb">残り <b class="num">${deck.length}</b> 本　右へスワイプ＝読んだ、左へ＝あとでじっくり</p>
    <div class="swipe-wrap">
      ${next && html`<div class="swipe next" aria-hidden="true"><div class="src">${next.source}</div><h2>${next.title}</h2></div>`}
      <div class="swipe" style=${`transform: translateX(${dx}px) rotate(${dx / 24}deg); transition: ${dx ? 'none' : 'transform .25s'}`}
        onPointerDown=${onDown} onPointerMove=${onMove} onPointerUp=${onUp} onPointerCancel=${() => { start.current = null; setDx(0) }}>
        <span class="swipe-hint r" style=${`opacity:${Math.max(0, Math.min(1, dx / 90))}`}>読んだ</span>
        <span class="swipe-hint l" style=${`opacity:${Math.max(0, Math.min(1, -dx / 90))}`}>あとで</span>
        <div class="src"><span class="chip sea">${top.source || ITEM_KINDS[top.kind]}</span><span>${fmtDate(itemDate(top))}</span>${top.est_minutes && html`<span>原文${top.est_minutes}分</span>`}<span>${'★'.repeat(top.importance || 3)}</span></div>
        <h2>${top.title}</h2>
        <div class="body">
          <p style="font-weight:800;font-size:16px">${s.tldr}</p>
          ${s.short && html`<p class="short">${s.short}</p>`}
          ${s.points?.length > 0 && html`<ol class="points">${s.points.slice(0, 4).map(p => html`<li><span class="small">${p}</span></li>`)}</ol>`}
          ${s.why_it_matters && html`<div class="why small">${s.why_it_matters}</div>`}
        </div>
      </div>
    </div>
    <div class="quick-actions">
      <button class="btn" onClick=${() => act('later')}><${Icon} name="later" />あとで</button>
      <button class="btn" onClick=${() => act('archive')}><${Icon} name="archive" />不要</button>
      <button class="btn" onClick=${() => act('open')}><${Icon} name="eye" />くわしく</button>
      <button class="btn primary" onClick=${() => act('skim')}><${Icon} name="check" />読んだ</button>
    </div>
  </div>`
}

function MiniQuiz() {
  const [key, setKey] = useState(0)
  const cards = useMemo(() => {
    const s = settings()
    let pick = buildSession(store.all('cards'), { limit: 5, newLimit: s.newPerDay, newDoneToday: dayStats().newCards })
    if (pick.length < 5) pick = [...pick, ...shuffle(store.where('cards', c => c.srs?.last && !pick.includes(c))).slice(0, 5 - pick.length)]
    return pick
  }, [key])
  if (!cards.length) return html`<${Empty} title="カードがまだありません" text="資料を整理するとクイズが作られます。" />`
  return html`<${QuizRunner} key=${key} cards=${cards} onDone=${() => setKey(k => k + 1)} onExit=${() => go('/today')} />`
}

function Words() {
  const [round, setRound] = useState(0)
  const [flip, setFlip] = useState(false)
  const [i, setI] = useState(0)
  const terms = useMemo(() => {
    const cards = store.all('cards')
    const all = store.all('terms').map(t => ({ t, m: termMastery(t, cards) })).filter(x => x.m !== 'master')
    const score = x => (x.t.starred ? 3 : 0) + (x.m === 'new' ? 2 : x.m === 'learn' ? 1 : 0) + Math.random() * 2
    return all.sort((a, b) => score(b) - score(a)).slice(0, 3).map(x => x.t)
  }, [round])
  if (!terms.length) return html`<${Empty} title="覚える用語がありません" text="気になる言葉を追加するか、資料を整理しましょう。"><a class="btn" href="#/terms?add=1">言葉を調べる</a><//>`
  if (i >= terms.length) return html`<div class="stack"><${Empty} title="3つ完了" text="ワード帳で関連語もたどってみましょう。" /><div class="row"><button class="btn primary grow" onClick=${() => { setRound(r => r + 1); setI(0); setFlip(false) }}>もう3つ</button><a class="btn grow" href="#/terms">ワード帳</a></div></div>`
  const t = terms[i]
  const card = store.find('cards', c => c.term_id === t.id && (c.type === 'term' || (c.type === 'en' && !c.reverse)))
  const rate = r => { if (card) answerCard(card, r); setFlip(false); setI(i + 1) }
  return html`<div class="stack">
    <p class="small muted">${i + 1} / ${terms.length}　カードをタップで裏返す</p>
    <div class="flash" onClick=${() => setFlip(!flip)} role="button" tabindex="0" onKeyDown=${e => (e.key === 'Enter' || e.key === ' ') && setFlip(!flip)}>
      ${!flip ? html`<span class="chip">${TERM_KINDS[t.kind] || ''}</span><div class="big">${t.name}</div>${t.reading && html`<div class="reading">${t.reading}</div>`}`
        : html`<div style="text-align:left" class="stack">
          <b style="font-size:18px">${t.name}</b>
          <p>${t.kind === 'english' ? t.meaning_ja : t.definition}</p>
          ${t.background && html`<p class="small muted">${t.background}</p>`}
          ${t.example && html`<p class="small"><span style="color:var(--brown)">例：</span>${t.example}</p>`}
        </div>`}
    </div>
    ${t.kind === 'english' && canSpeak() && html`<button class="btn" onClick=${() => speakEnglish(t.name)}><${Icon} name="speaker" />発音</button>`}
    ${flip && html`<div class="row"><button class="btn grow" onClick=${() => rate(1)}>まだ</button><button class="btn primary grow" onClick=${() => rate(3)}>覚えた</button><a class="btn" href=${'#/term/' + t.id}>くわしく</a></div>`}
  </div>`
}
