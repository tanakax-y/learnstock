// 英会話フレーズのカード（日→英 / 英→日）。読み上げ（ふつう・ゆっくり）と、話して発音を確かめる機能つき
import { html, useState, useEffect, useMemo, useRef, Icon } from '../ui.js'
import { previewLabel } from '../srs.js'
import { settings } from '../model.js'
import { speakEnglish, canSpeak, canListen, listenEnglish, bestMatch } from '../speech.js'
import { SCENES } from '../phrases.js'

const RATES = [[1, 'もう一度'], [2, '難しい'], [3, '言えた'], [4, '簡単']]

/** 英文の ___ を空欄として見せる */
export function En({ text }) {
  return String(text || '').split(/(_{2,})/g).map(p => /^_{2,}$/.test(p) ? html`<span class="ph-slot">〇〇</span>` : p)
}

/** ゆっくり再生の速さ（フレーズの設定で変えられる） */
export const slowRate = () => Number(settings().phrase.slowRate) || 0.6

export function Say({ text, slow = true, size = '' }) {
  if (!canSpeak()) return ''
  return html`<span class="row nowrap" style="gap:4px;display:inline-flex;vertical-align:middle">
    <button class=${'icon-btn ' + size} onClick=${e => { e.stopPropagation(); speakEnglish(text) }} aria-label="発音を聞く" title="発音を聞く"><${Icon} name="speaker" /></button>
    ${slow && html`<button class=${'icon-btn ph-slow ' + size} onClick=${e => { e.stopPropagation(); speakEnglish(text, slowRate()) }} aria-label="ゆっくり聞く" title="ゆっくり（速さは設定で変えられます）">${slowRate()}×</button>`}
  </span>`
}

/** 話して、お手本とどれだけ合っているかを見る */
export function SpeakCheck({ target, label = '話して発音をチェック', onResult, initial }) {
  const [st, setSt] = useState(initial ? { phase: 'done', ...initial } : { phase: 'idle' })
  const recRef = useRef(null)
  useEffect(() => () => { try { recRef.current?.abort() } catch {} }, [])
  if (!canListen()) return ''
  const start = async () => {
    setSt({ phase: 'listening' })
    try {
      const cands = await listenEnglish({ onStart: r => { recRef.current = r } })
      if (!cands.length) return setSt({ phase: 'error', msg: '声が聞き取れませんでした。もう一度どうぞ' })
      const best = bestMatch(target, cands)
      setSt({ phase: 'done', ...best })
      onResult?.(best)
    } catch (e) { setSt({ phase: 'error', msg: e.message }) }
  }
  const pct = st.phase === 'done' ? Math.round(st.score * 100) : 0
  return html`<div class="ph-check">
    <button class=${'btn sm' + (st.phase === 'listening' ? ' primary' : '')} onClick=${st.phase === 'listening' ? () => recRef.current?.stop() : start}>
      <${Icon} name="mic" />${st.phase === 'listening' ? '聞いています…（タップで終了）' : st.phase === 'done' ? 'もう一度話す' : label}
    </button>
    ${st.phase === 'error' && html`<div class="tiny" style="color:var(--bad)">${st.msg}</div>`}
    ${st.phase === 'done' && html`<div class="ph-heard">
      <div class="row spread"><span class="tiny muted">聞き取れた英語</span><b class=${'num ' + (pct >= 90 ? 'ok' : pct >= 60 ? 'mid' : 'ng')}>${pct}%</b></div>
      <div class="small">“${st.heard}”</div>
      <div class="ph-words">${st.words.map(w => html`<span class=${w.ok ? 'ok' : 'ng'}>${w.w}</span>`)}</div>
      <div class="tiny muted">${pct >= 90 ? 'よく通じています。' : pct >= 60 ? '赤い単語をお手本で聞き直してみましょう。' : 'お手本をゆっくり再生して、まねしてから再挑戦しましょう。'}</div>
    </div>`}
  </div>`
}

export function PhraseCard({ card, onAnswer }) {
  const ps = settings().phrase
  const dir = useMemo(() => ps.dir === 'mix' ? (Math.random() < 0.5 ? 'ja2en' : 'en2ja') : ps.dir, [card.id])
  const [shown, setShown] = useState(false)
  const [heard, setHeard] = useState(null)
  const t0 = useRef(Date.now())
  const reveal = () => { setShown(true); if (ps.autoSpeak && dir === 'ja2en') speakEnglish(card.answer) }
  const finish = r => onAnswer(r, r >= 3, Date.now() - t0.current)
  useEffect(() => { if (dir === 'en2ja' && ps.autoSpeak) speakEnglish(card.answer) }, [card.id])
  useEffect(() => {
    const k = e => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return
      const n = Number(e.key)
      if (e.key === 'p') return speakEnglish(card.answer)
      if (!shown && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); reveal() }
      else if (shown && n >= 1 && n <= 4) finish(n)
    }
    addEventListener('keydown', k)
    return () => removeEventListener('keydown', k)
  })
  const isNew = !card.srs?.last
  return html`<div class="quiz ph">
    <div class="tiny muted row">
      <span class="chip">${dir === 'ja2en' ? '日→英' : '英→日'}</span>
      <span class="chip sea">${SCENES[card.scene] || 'フレーズ'}</span>
      ${isNew && html`<span class="chip accent">NEW</span>`}
      ${card.situation && html`<span>${card.situation}</span>`}
    </div>
    ${dir === 'ja2en'
      ? html`<div class="quiz-q ph-front">${card.question}</div>
        ${!shown && html`<p class="hint">英語で声に出して言ってみましょう。</p>`}`
      : html`<div class="quiz-q ph-front ph-en"><${En} text=${card.answer} /> <${Say} text=${card.answer} /></div>
        ${!shown && html`<p class="hint">日本語でどういう意味か、どんな場面で使うかを思い浮かべましょう。</p>`}`}
    ${!shown && html`<div class="stack">
      <button class="btn deep block" onClick=${reveal}>答えを見る <span class="kbd" style="color:inherit">Space</span></button>
      ${dir === 'ja2en' && html`<${SpeakCheck} target=${card.answer} label="話して答える" onResult=${r => { setHeard(r); setShown(true) }} />`}
    </div>`}
    ${shown && html`<div class="answer stack" style="gap:8px">
      ${dir === 'ja2en'
        ? html`<div class="ph-en ph-big"><${En} text=${card.answer} /></div><div class="row"><${Say} text=${card.answer} /></div>`
        : html`<div class="ph-big" style="font-weight:700">${card.question}</div>`}
      ${card.explanation && html`<p class="small">${card.explanation}</p>`}
      ${(card.alts || []).length > 0 && html`<div><div class="tiny muted">言い換え</div>
        ${card.alts.map(a => html`<div class="row nowrap ph-alt"><span class="grow small ph-en">${a}</span><${Say} text=${a.replace(/[（(].*?[）)]/g, '')} slow=${false} size="sm" /></div>`)}</div>`}
      ${(card.example || []).length > 0 && html`<div><div class="tiny muted">使ってみると</div>
        ${card.example.map(l => html`<div class="ph-line"><b class="tiny">${l.who}</b><div class="grow"><div class="small ph-en">${l.en}</div>${l.ja && html`<div class="tiny muted">${l.ja}</div>`}</div><${Say} text=${l.en} slow=${false} size="sm" /></div>`)}</div>`}
      <${SpeakCheck} target=${card.answer} initial=${heard} />
    </div>`}
    ${shown && html`<div class="rate">${RATES.map(([r, l]) => html`<button class=${'r' + r} onClick=${() => finish(r)}>${l}<small>${previewLabel(card.srs, r)}</small></button>`)}</div>`}
  </div>`
}
