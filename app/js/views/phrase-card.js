// 英会話フレーズのカード（日→英 / 英→日）。読み上げ（ふつう・ゆっくり）と、話して発音を確かめる機能つき
import { html, useState, useEffect, useMemo, useRef, Icon } from '../ui.js'
import { previewLabel } from '../srs.js'
import { settings, saveSettings } from '../model.js'
import { speakEnglish, stopSpeaking, canSpeak, canListen, listenEnglish, bestMatch, canRecord, startRecording, iosOtherBrowser } from '../speech.js'
import { canTranscribe, transcribeEnglish } from '../ai.js'
import { SCENES } from '../phrases.js'

const RATES = [[1, 'もう一度'], [2, '難しい'], [3, '言えた'], [4, '簡単']]

/** 英文の ___ を空欄として見せる */
export function En({ text }) {
  return String(text || '').split(/(_{2,})/g).map(p => /^_{2,}$/.test(p) ? html`<span class="ph-slot">〇〇</span>` : p)
}

/** ゆっくり再生の速さ（カードの「速さ」かフレーズの設定で変えられる） */
export const slowRate = () => Number(settings().phrase.slowRate) || 0.6
export const SLOW_RATES = [0.4, 0.5, 0.6, 0.7, 0.8, 0.9]
function setSlowRate(r) { const n = structuredClone(settings()); n.phrase.slowRate = r; saveSettings(n) }

/** 読み上げボタン。slow のときは「ゆっくり」と、その速さを選ぶ欄も出す */
export function Say({ text, slow = true, size = '' }) {
  const [rate, setRate] = useState(slowRate())
  useEffect(() => { const f = () => setRate(slowRate()); addEventListener('ls-settings', f); return () => removeEventListener('ls-settings', f) }, [])
  if (!canSpeak()) return ''
  return html`<span class="row nowrap" style="gap:4px;display:inline-flex;vertical-align:middle">
    <button class=${'icon-btn ' + size} onClick=${e => { e.stopPropagation(); speakEnglish(text) }} aria-label="発音を聞く" title="発音を聞く"><${Icon} name="speaker" /></button>
    ${slow && html`<button class=${'icon-btn ph-slow ' + size} onClick=${e => { e.stopPropagation(); speakEnglish(text, rate) }} aria-label=${`ゆっくり聞く（${rate}倍）`}>🐢 ${rate}×</button>
      <label class="ph-rate" onClick=${e => e.stopPropagation()}><span>速さ</span>
        <select aria-label="ゆっくりの速さ" value=${String(rate)} onChange=${e => { const r = Number(e.target.value); setRate(r); setSlowRate(r); speakEnglish(text, r) }}>
          ${SLOW_RATES.map(r => html`<option value=${String(r)}>${r}×</option>`)}
        </select></label>`}
  </span>`
}

function Score({ target, heard, words, score }) {
  const pct = Math.round(score * 100)
  return html`<div class="ph-heard">
    <div class="row spread"><span class="tiny muted">聞き取れた英語</span><b class=${'num ' + (pct >= 90 ? 'ok' : pct >= 60 ? 'mid' : 'ng')}>${pct}%</b></div>
    <div class="small">“${heard || '（聞き取れませんでした）'}”</div>
    <div class="ph-words">${words.map(w => html`<span class=${w.ok ? 'ok' : 'ng'}>${w.w}</span>`)}</div>
    <div class="tiny muted">${pct >= 90 ? 'よく通じています。' : pct >= 60 ? '赤い単語をお手本で聞き直してみましょう。' : 'お手本をゆっくり再生して、まねしてから再挑戦しましょう。'}</div>
  </div>`
}

/** 録音して、自分の声とお手本を聞き比べる。OpenAI か Gemini のキーがあれば文字にして採点もする */
function RecordCompare({ target, label, onResult }) {
  const [st, setSt] = useState({ phase: 'idle' })
  const recRef = useRef(null)
  const urlRef = useRef('')
  useEffect(() => () => { try { recRef.current?.stop() } catch {} if (urlRef.current) URL.revokeObjectURL(urlRef.current) }, [])
  if (!canRecord()) return ''
  const finish = async blob => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current)
    urlRef.current = URL.createObjectURL(blob)
    if (!canTranscribe()) return setSt({ phase: 'done' })
    setSt({ phase: 'scoring' })
    try {
      const text = await transcribeEnglish(blob)
      const best = bestMatch(target, [text || ''])
      setSt({ phase: 'done', result: best })
      onResult?.(best)
    } catch (e) { setSt({ phase: 'done', err: e.message }) }
  }
  const start = async () => {
    try {
      recRef.current = await startRecording({ onAutoStop: () => recRef.current?.finished.then(finish) })
      setSt({ phase: 'recording' })
    } catch (e) { setSt({ phase: 'error', msg: e.message }) }
  }
  const stop = async () => { setSt({ phase: 'saving' }); finish(await recRef.current.stop()) }
  const playMine = () => { stopSpeaking(); const a = new Audio(urlRef.current); a.play().catch(() => {}) }
  return html`<div class="ph-check">
    <button class=${'btn sm' + (st.phase === 'recording' ? ' primary' : '')} disabled=${st.phase === 'saving' || st.phase === 'scoring'} onClick=${st.phase === 'recording' ? stop : start}>
      <${Icon} name="mic" />${st.phase === 'recording' ? '録音中…（タップで終了）' : st.phase === 'scoring' ? '採点中…' : st.phase === 'done' ? 'もう一度録音' : label}
    </button>
    ${st.phase === 'error' && html`<div class="tiny" style="color:var(--bad)">${st.msg}</div>`}
    ${st.phase === 'done' && html`<div class="row"><button class="btn sm" onClick=${playMine}><${Icon} name="play" />自分の声</button><button class="btn sm" onClick=${() => speakEnglish(target)}><${Icon} name="speaker" />お手本</button><button class="btn sm ghost" onClick=${() => speakEnglish(target, slowRate())}>🐢 お手本（${slowRate()}×）</button></div>`}
    ${st.phase === 'done' && st.result && html`<${Score} target=${target} ...${st.result} />`}
    ${st.phase === 'done' && st.err && html`<div class="tiny" style="color:var(--bad)">${st.err}</div>`}
    ${st.phase === 'done' && !st.result && !st.err && html`<div class="tiny muted">自分の声とお手本を聞き比べてみましょう。設定で OpenAI か Gemini のキーを入れると、録音を文字にして採点もします。</div>`}
  </div>`
}

/** 話して、お手本とどれだけ合っているかを見る（ブラウザの音声認識。使えなければ録音して聞き比べ） */
export function SpeakCheck({ target, label = '話して発音をチェック', onResult, initial }) {
  const [st, setSt] = useState(initial ? { phase: 'done', ...initial } : { phase: 'idle' })
  const [useRec, setUseRec] = useState(!canListen())
  const recRef = useRef(null)
  useEffect(() => () => { try { recRef.current?.abort() } catch {} }, [])
  if (useRec) return html`<div class="stack" style="gap:6px">
    <${RecordCompare} target=${target} label=${canTranscribe() ? label : '録音して聞き比べ'} onResult=${onResult} />
    ${iosOtherBrowser && html`<div class="tiny muted">iPhone の Chrome では、ブラウザの音声認識が使えないため録音で確かめます。${canTranscribe() ? '' : 'Safari で開くと、話した英語をその場で採点できます。'}</div>`}
  </div>`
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
  return html`<div class="ph-check">
    <button class=${'btn sm' + (st.phase === 'listening' ? ' primary' : '')} onClick=${st.phase === 'listening' ? () => recRef.current?.stop() : start}>
      <${Icon} name="mic" />${st.phase === 'listening' ? '聞いています…（タップで終了）' : st.phase === 'done' ? 'もう一度話す' : label}
    </button>
    ${st.phase === 'error' && html`<div class="tiny" style="color:var(--bad)">${st.msg}</div>
      ${canRecord() && html`<button class="btn sm ghost" onClick=${() => setUseRec(true)}>録音して聞き比べる方法に切り替える</button>`}`}
    ${st.phase === 'done' && html`<${Score} target=${target} heard=${st.heard} words=${st.words} score=${st.score} />`}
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
