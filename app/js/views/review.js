import { html, useState, useEffect, useMemo, useRef, useStore, Icon, Empty, TopBar, go } from '../ui.js'
import * as store from '../store.js'
import { answerCard } from '../actions.js'
import { buildSession, isDue, stage, previewLabel, STAGE_LABEL } from '../srs.js'
import { dayStats } from '../gamify.js'
import { settings, shuffle, CARD_TYPES } from '../model.js'
import { topicDescendants, topicPath } from '../actions.js'
import { speakEnglish, canSpeak } from '../speech.js'
import { PhraseCard } from './phrase-card.js'

const RATES = [[1, 'もう一度'], [2, '難しい'], [3, '普通'], [4, '簡単']]

function clozeParts(q, reveal) {
  const parts = String(q).split(/(\{\{.+?\}\})/g)
  return parts.map(p => {
    const m = /^\{\{(.+?)\}\}$/.exec(p)
    if (!m) return p
    return reveal ? html`<span class="cloze-fill">${m[1]}</span>` : html`<span class="cloze-blank">${m[1]}</span>`
  })
}

function Source({ card }) {
  const it = card.item_id && store.get('items', card.item_id)
  const t = card.term_id && store.get('terms', card.term_id)
  if (!it && !t) return null
  return html`<div class="tiny muted row">
    <span class="chip">${CARD_TYPES[card.type] || ''}</span>
    ${it && html`<a href=${'#/item/' + it.id} style="text-decoration:none">出典: ${it.title}</a>`}
    ${t && !it && html`<a href=${'#/term/' + t.id} style="text-decoration:none">用語: ${t.name}</a>`}
  </div>`
}

export function QuizCard({ card, onAnswer }) {
  if (card.type === 'phrase') return html`<${PhraseCard} card=${card} onAnswer=${onAnswer} />`
  return html`<${ObjectiveCard} card=${card} onAnswer=${onAnswer} />`
}

function ObjectiveCard({ card, onAnswer }) {
  const [picked, setPicked] = useState(null)
  const [shown, setShown] = useState(false)
  const t0 = useRef(Date.now())
  const choices = useMemo(() => card.type === 'mcq' ? shuffle(card.choices || []) : card.type === 'tf' ? ['正', '誤'] : [], [card.id])
  const objective = card.type === 'mcq' || card.type === 'tf'
  const done = objective ? picked != null : shown
  const correct = objective ? picked === card.answer : null
  const finish = r => onAnswer(r, objective ? correct : r >= 3, Date.now() - t0.current)
  const isEn = card.type === 'en' && !card.reverse
  useEffect(() => {
    const k = e => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return
      const n = Number(e.key)
      if (!done) {
        if (objective && n >= 1 && n <= choices.length) setPicked(choices[n - 1])
        if (!objective && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); setShown(true) }
      } else if (objective) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); finish(correct ? 3 : 1) }
      } else if (n >= 1 && n <= 4) finish(n)
    }
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  })
  return html`<div class="quiz">
    <${Source} card=${card} />
    <div class="quiz-q">${card.type === 'cloze' ? clozeParts(card.question, done) : card.question}
      ${isEn && canSpeak() && html` <button class="icon-btn" style="vertical-align:middle" onClick=${() => speakEnglish(card.question)} aria-label="発音を聞く"><${Icon} name="speaker" /></button>`}
    </div>
    ${objective && html`<div class="choices">${choices.map((c, i) => html`<button class=${'choice' + (picked != null && c === card.answer ? ' right' : picked === c ? ' wrong' : '')} disabled=${picked != null} onClick=${() => setPicked(c)}><span class="kbd">${i + 1}</span> ${c}</button>`)}</div>`}
    ${!objective && !shown && html`<button class="btn deep block" onClick=${() => setShown(true)}>答えを見る <span class="kbd" style="color:inherit">Space</span></button>`}
    ${done && html`<div class="answer">
      ${objective ? html`<p><b>${correct ? '正解' : '不正解'}</b>　答え: ${card.answer}</p>` : html`<p><b>答え</b></p><p style="font-size:17px;margin-top:4px">${card.answer}</p>`}
      ${card.explanation && html`<p class="small mt" style="color:var(--muted)">${card.explanation}</p>`}
      ${card.reverse && canSpeak() && html`<button class="btn sm mt" onClick=${() => speakEnglish(card.answer)}><${Icon} name="speaker" />発音</button>`}
    </div>`}
    ${done && (objective
      ? html`<div class="row"><button class="btn primary grow" onClick=${() => finish(correct ? 3 : 1)}>次へ</button>${correct && html`<button class="btn" onClick=${() => finish(4)}>簡単だった</button>`}${correct && html`<button class="btn" onClick=${() => finish(2)}>迷った</button>`}</div>`
      : html`<div class="rate">${RATES.map(([r, l]) => html`<button class=${'r' + r} onClick=${() => finish(r)}>${l}<small>${previewLabel(card.srs, r)}</small></button>`)}</div>`)}
  </div>`
}

export function QuizRunner({ cards, onDone, onExit }) {
  const [i, setI] = useState(0)
  const [results, setResults] = useState([])
  if (!cards.length) return html`<${Empty} title="カードがありません" />`
  if (i >= cards.length) {
    const ok = results.filter(r => r.correct).length
    const wrong = results.filter(r => !r.correct)
    return html`<div class="stack">
      <div class="hero" style="text-align:center">
        <div class="muted small">おつかれさまでした</div>
        <h2 class="num" style="font-size:42px">${ok} / ${results.length}</h2>
        <div>正解　+${results.length + ok} XP</div>
      </div>
      ${wrong.length > 0 && html`<section class="card"><h3>間違えたカード（10分後にもう一度出ます）</h3><div class="list mt">${wrong.map(r => html`<div class="li"><div class="li-title">${String(r.card.question).replace(/\{\{|\}\}/g, '')}</div><div class="li-sub">${r.card.answer}</div></div>`)}</div></section>`}
      <div class="row">${onDone && html`<button class="btn primary grow" onClick=${onDone}>続ける</button>`}${onExit && html`<button class="btn grow" onClick=${onExit}>終わる</button>`}</div>
    </div>`
  }
  const card = store.get('cards', cards[i].id) || cards[i]
  return html`<div class="stack">
    <div class="row nowrap"><div class="progress-top grow"><i style=${`width:${(i / cards.length) * 100}%`}></i></div><span class="num small muted">${i + 1}/${cards.length}</span></div>
    <section class="card"><${QuizCard} key=${card.id + ':' + i} card=${card} onAnswer=${(rating, correct, ms) => {
      answerCard(card, rating, { correct, ms })
      setResults(r => [...r, { card, rating, correct }])
      setI(i + 1)
    }} /></section>
  </div>`
}

export function Review({ query }) {
  useStore()
  const s = settings()
  const [deck, setDeck] = useState(query.get('deck') || 'all')
  const [session, setSession] = useState(null)
  const cards = store.all('cards')
  const topics = store.all('topics').filter(t => !t.parent_id)
  // 英会話フレーズは「フレーズ」デッキだけに出す（毎日の追加数で量を調整しているので、新規の上限も別枠）
  const filterFor = d => d === 'all' ? c => c.type !== 'phrase' : d === 'phrases' ? c => c.type === 'phrase' : d === 'english' ? c => c.type === 'en' : d === 'terms' ? c => !!c.term_id : (() => { const ids = topicDescendants(d); return c => ids.has(c.topic_id) })()
  const start = d => setSession(buildSession(cards, { limit: d === 'phrases' ? 30 : s.reviewBatch, newLimit: d === 'phrases' ? 999 : s.newPerDay, newDoneToday: d === 'phrases' ? 0 : dayStats().newCards, filter: filterFor(d) }))
  if (session) return html`<div><${TopBar} title="復習" backTo="" /><${QuizRunner} cards=${session} onDone=${() => start(deck)} onExit=${() => setSession(null)} /></div>`
  const decks = [['all', 'すべて'], ['phrases', '英会話フレーズ'], ['terms', '用語'], ['english', '英単語'], ...topics.map(t => [t.id, t.name])]
  const countFor = d => { const f = filterFor(d); const pool = cards.filter(c => !f || f(c)); return { due: pool.filter(c => isDue(c)).length, fresh: pool.filter(c => !c.srs?.last).length, total: pool.length } }
  const stages = { new: 0, learn: 0, young: 0, master: 0 }
  for (const c of cards) stages[stage(c)]++
  const main = countFor(deck)
  const newRoom = deck === 'phrases' ? Infinity : Math.max(0, s.newPerDay - dayStats().newCards)
  return html`<div>
    <${TopBar} title="復習" sub="忘れかけたころに出題して、記憶を定着させます" />
    <section class="hero">
      <div class="row spread">
        <div><div class="muted small">今日の復習</div><h2 class="num" style="font-size:40px">${main.due + Math.min(main.fresh, newRoom)}<span style="font-size:16px"> 枚</span></h2></div>
        <div class="small" style="text-align:right">期限 <b class="num">${main.due}</b>　新規 <b class="num">${Math.min(main.fresh, newRoom)}</b><br /><span class="muted">${deck === 'phrases' ? html`<a href="#/phrases" style="color:inherit">フレーズ画面へ ›</a>` : `新規は1日${s.newPerDay}枚まで`}</span></div>
      </div>
      <button class="btn primary block mt" disabled=${!main.due && !(main.fresh && newRoom)} onClick=${() => start(deck)}><${Icon} name="play" />始める</button>
    </section>
    <h3 class="mt2 mb">デッキ</h3>
    <div class="grid g3">${decks.filter(([k]) => k === 'all' || countFor(k).total).map(([k, label]) => { const c = countFor(k); return html`<button class=${'card flat'} style=${'text-align:left;cursor:pointer;' + (deck === k ? 'border-color:var(--accent);border-width:2px' : '')} onClick=${() => setDeck(k)}>
      <div class="row spread"><b>${label}</b><span class="num small muted">${c.total}枚</span></div>
      <div class="row small mt"><span>期限 <b class="num" style="color:var(--accent)">${c.due}</b></span><span>新規 <b class="num">${c.fresh}</b></span></div>
    </button>` })}</div>
    <section class="card mt2">
      <h3>カード全体の定着</h3>
      <div class="bar mt" style="height:12px"><i class="new" style=${`width:${stages.new / Math.max(1, cards.length) * 100}%`}></i><i class="learn" style=${`width:${stages.learn / Math.max(1, cards.length) * 100}%`}></i><i class="young" style=${`width:${stages.young / Math.max(1, cards.length) * 100}%`}></i><i class="ok" style=${`width:${stages.master / Math.max(1, cards.length) * 100}%`}></i></div>
      <div class="legend mt">${[['new', 'var(--new)'], ['learn', 'var(--learn)'], ['young', 'var(--young)'], ['master', 'var(--master)']].map(([k, c]) => html`<span><i style=${'background:' + c}></i>${STAGE_LABEL[k]} <b class="num">${stages[k]}</b></span>`)}</div>
      <p class="hint mt">間隔が21日以上になったカードを「習熟」としています。</p>
    </section>
  </div>`
}
