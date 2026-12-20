// 英会話フレーズ: 今日の新しいフレーズ・復習（間隔反復）・一覧・自分で追加・設定
import { html, useState, useEffect, useStore, useRun, Icon, TopBar, Empty, Modal, Spinner, toast } from '../ui.js'
import * as store from '../store.js'
import { QuizRunner } from './review.js'
import { En, Say, slowRate } from './phrase-card.js'
import { stage, STAGE_LABEL } from '../srs.js'
import { settings, saveSettings, aiReady, APP_BUILD, localDay, relTime, norm } from '../model.js'
import { SCENES, LEVELS, DIRS, phrases, phraseStats, phraseSession, madeToday, addDailyPhrases, addOwnPhrase } from '../phrases.js'
import { voicesFor, canSpeak, canListen, speakEnglish, isIOS } from '../speech.js'
import { canTranscribe } from '../ai.js'

const STAGE_COLOR = { new: 'var(--new)', learn: 'var(--learn)', young: 'var(--young)', master: 'var(--master)' }
const nextLabel = c => {
  if (!c.srs?.last) return 'まだ'
  const d = Math.round((new Date(c.srs.due) - Date.now()) / 864e5)
  return d <= 0 ? '今日' : d === 1 ? '明日' : d < 30 ? `${d}日後` : `${Math.round(d / 30)}か月後`
}
let autoTriedDay = '' // 1日1回だけ自動で作る（失敗しても何度も呼ばない）

function updatePhrase(fn) { const n = structuredClone(settings()); fn(n.phrase); saveSettings(n) }

function Seg({ value, options, onChange, dark }) {
  return html`<div class=${'ph-seg' + (dark ? ' dark' : '')} role="group">${Object.entries(options).map(([k, l]) => html`<button class=${value === k ? 'on' : ''} aria-pressed=${value === k} onClick=${() => onChange(k)}>${l}</button>`)}</div>`
}

function PhraseRow({ c, open, onToggle }) {
  const st = stage(c)
  return html`<div class="li ph-row">
    <div class="row nowrap" style="align-items:flex-start">
      <button class="grow ph-row-main" onClick=${onToggle} aria-expanded=${open}>
        <div class="li-meta"><span class="state"><i style=${'background:' + STAGE_COLOR[st]}></i>${STAGE_LABEL[st]}</span><span>${SCENES[c.scene] || ''}</span><span>次の復習: ${nextLabel(c)}</span>${c.suspended && html`<span class="chip brown">お休み中</span>`}</div>
        <div class="li-title">${c.question}</div>
        <div class="ph-en small"><${En} text=${c.answer} /></div>
      </button>
      <${Say} text=${c.answer} slow=${false} />
    </div>
    ${open && html`<div class="answer stack mt" style="gap:8px;margin-top:6px">
      ${c.situation && html`<div class="tiny muted">場面: ${c.situation}</div>`}
      ${c.explanation && html`<p class="small">${c.explanation}</p>`}
      ${(c.alts || []).length > 0 && html`<div>${c.alts.map(a => html`<div class="row nowrap ph-alt"><span class="grow small ph-en">${a}</span><${Say} text=${a.replace(/[（(].*?[）)]/g, '')} slow=${false} size="sm" /></div>`)}</div>`}
      ${(c.example || []).length > 0 && html`<div>${c.example.map(l => html`<div class="ph-line"><b class="tiny">${l.who}</b><div class="grow"><div class="small ph-en">${l.en}</div>${l.ja && html`<div class="tiny muted">${l.ja}</div>`}</div><${Say} text=${l.en} slow=${false} size="sm" /></div>`)}</div>`}
      <div class="row">
        <button class="btn sm" onClick=${() => speakEnglish(c.answer, slowRate())}><${Icon} name="speaker" />ゆっくり（${slowRate()}×）</button>
        <button class="btn sm ghost" onClick=${() => store.patch('cards', c.id, { suspended: !c.suspended })}>${c.suspended ? '復習に戻す' : 'お休み（出題しない）'}</button>
        <button class="btn sm ghost" style="color:var(--bad)" onClick=${() => { if (confirm('このフレーズを削除しますか？')) store.remove('cards', c.id) }}><${Icon} name="trash" />削除</button>
      </div>
      <div class="tiny muted">追加: ${relTime(c.created_at)}${c.srs?.last ? `・最後の復習: ${relTime(c.srs.last)}・間隔 ${c.srs.interval}日` : ''}</div>
    </div>`}
  </div>`
}

function AddModal({ onClose }) {
  const [f, setF] = useState({ ja: '', en: '', scene: '' })
  const [busy, run] = useRun()
  const save = () => run('add', async () => { await addOwnPhrase(f); onClose() }, 'フレーズを追加しました')
  return html`<${Modal} title="フレーズを追加" onClose=${onClose}>
    <div class="stack">
      <div class="field"><label>日本語</label><input class="input" value=${f.ja} onInput=${e => setF({ ...f, ja: e.target.value })} placeholder="例: その件は持ち帰って検討します" /></div>
      <div class="field"><label>英語</label><input class="input" value=${f.en} onInput=${e => setF({ ...f, en: e.target.value })} placeholder="例: Let me take this back to my team." autocapitalize="off" /></div>
      <div class="field"><label>場面</label><select class="select" value=${f.scene} onChange=${e => setF({ ...f, scene: e.target.value })}><option value="">${aiReady() ? 'AI に任せる' : '会議の進行'}</option>${Object.entries(SCENES).map(([k, l]) => html`<option value=${k}>${l}</option>`)}</select></div>
      <p class="hint">${aiReady() ? '片方だけ入れると、AI がもう片方と、ニュアンス・言い換え・会話例を補います。' : 'AI を接続すると、片方だけからもう片方と解説を作れます。'}</p>
      <button class="btn primary" disabled=${!!busy || (!f.ja.trim() && !f.en.trim())} onClick=${save}>${busy ? html`<${Spinner} /> 作成中…` : '追加する'}</button>
    </div>
  <//>`
}

function SettingsCard() {
  const p = settings().phrase
  const voices = voicesFor('en')
  const toggleScene = k => updatePhrase(x => {
    const cur = x.scenes?.length ? x.scenes : Object.keys(SCENES)
    const next = cur.includes(k) ? cur.filter(v => v !== k) : [...cur, k]
    x.scenes = next.length === Object.keys(SCENES).length || !next.length ? [] : next
  })
  const on = k => !p.scenes?.length || p.scenes.includes(k)
  return html`<section class="card stack" id="phrase-settings">
    <h3>フレーズの設定</h3>
    <div class="field"><label>1日に増やす数</label><${Seg} value=${String(p.perDay)} options=${{ 3: '3個', 5: '5個', 7: '7個', 10: '10個' }} onChange=${v => updatePhrase(x => { x.perDay = Number(v) })} /></div>
    <div class="field"><label>難しさ（AI で作るとき）</label><${Seg} value=${p.level} options=${LEVELS} onChange=${v => updatePhrase(x => { x.level = v })} /></div>
    <div class="field"><label>重点の場面（選んだ場面から、少ないものを優先して作ります）</label>
      <div class="chips">${Object.entries(SCENES).map(([k, l]) => html`<button class=${'chip' + (on(k) ? ' on' : '')} onClick=${() => toggleScene(k)}>${l}</button>`)}</div></div>
    <label class="check"><input type="checkbox" checked=${p.autoSpeak} onChange=${e => updatePhrase(x => { x.autoSpeak = e.target.checked })} />答えを見たら英語を自動で読み上げる（英→日では最初に読み上げ）</label>
    ${canSpeak() && html`<div class="grid g2">
      <div class="field"><label>英語の声</label><select class="select" value=${p.voice} onChange=${e => updatePhrase(x => { x.voice = e.target.value })}><option value="">おまかせ</option>${voices.map(v => html`<option value=${v.name}>${v.name}（${v.lang}）</option>`)}</select></div>
    </div>
    <div class="grid g2">
      <div class="field"><label>ふつうの速さ ${Number(p.rate).toFixed(2)}×</label><input type="range" min="0.5" max="1.3" step="0.05" value=${p.rate} onInput=${e => updatePhrase(x => { x.rate = Number(e.target.value) })} onChange=${e => speakEnglish("Let's get back on track.", Number(e.target.value))} /></div>
      <div class="field"><label>ゆっくりの速さ ${Number(p.slowRate).toFixed(2)}×</label><input type="range" min="0.4" max="0.9" step="0.1" value=${p.slowRate} onInput=${e => updatePhrase(x => { x.slowRate = Number(e.target.value) })} onChange=${e => speakEnglish("Let's get back on track.", Number(e.target.value))} /></div>
    </div>
    <p class="hint">つまみを離すと、その速さで試しに読み上げます。カードの「${Number(p.slowRate).toFixed(2)}×」ボタンはゆっくりの速さで再生します。</p>`}
    ${!canListen() && html`<p class="hint">このブラウザでは音声認識が使えないため、発音は「録音して聞き比べ」で確かめます${canTranscribe() ? '（OpenAI / Gemini のキーで文字にして採点します）' : '。設定で OpenAI か Gemini のキーを入れると採点もできます。iPhone なら Safari で開くと、その場で採点できます'}。</p>`}
    ${isIOS && html`<p class="hint">iPhone で読み上げの音が出ないときは、消音モード（本体横のスイッチ・コントロールセンター）を切って音量を上げてください。消音中は読み上げが鳴りません。</p>`}
    <p class="tiny muted">アプリの版: ${APP_BUILD}（古いままのときは、アプリを閉じて開き直してください）</p>
    <p class="hint">復習の間隔は「もう一度 → 10分後」「言えた → 1日 → 数日 → 数週間…」と、覚えているほど長く空きます（間隔反復）。間隔が21日を超えたフレーズは「習熟」です。</p>
  </section>`
}

export function Phrases({ query }) {
  useStore()
  const p = settings().phrase
  const [session, setSession] = useState(null)
  const [scene, setScene] = useState('all')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(null)
  const [adding, setAdding] = useState(false)
  const [busy, run] = useRun()
  const [, rerender] = useState(0)
  useEffect(() => { const f = () => rerender(v => v + 1); addEventListener('ls-settings', f); addEventListener('ls-voices', f); return () => { removeEventListener('ls-settings', f); removeEventListener('ls-voices', f) } }, [])
  // 毎日、開いたときに今日の分を自動で作る
  useEffect(() => {
    if (madeToday() || autoTriedDay === localDay()) return
    autoTriedDay = localDay()
    run('daily', async () => { const made = await addDailyPhrases(); if (made.length) toast(`今日のフレーズを${made.length}個追加しました`) })
  }, [])
  useEffect(() => { if (query?.get('start')) { const ss = phraseSession(); if (ss.length) setSession(ss) } }, [])

  if (session) return html`<div><${TopBar} title="英会話フレーズ" sub=${DIRS[p.dir]} backTo="" /><${QuizRunner} cards=${session} onDone=${() => setSession(phraseSession({ scene }))} onExit=${() => setSession(null)} /></div>`

  const st = phraseStats()
  const all = phrases()
  const today = localDay()
  const todays = all.filter(c => c.added_day === today)
  const n = norm(q)
  const list = all.filter(c => (scene === 'all' || c.scene === scene) && (!n || norm(c.question + c.answer + (c.alts || []).join(' ')).includes(n)))
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
  const sessionCount = phraseSession({ scene }).length
  const stages = { new: 0, learn: 0, young: 0, master: 0 }
  for (const c of all) stages[stage(c)]++

  return html`<div class="stack" style="gap:16px">
    <${TopBar} title="英会話フレーズ" sub="ビジネスで使える言い回しを、毎日少しずつ・忘れる前に復習">
      <button class="btn sm" onClick=${() => setAdding(true)}><${Icon} name="add" />追加</button>
    <//>

    <section class="hero">
      <div class="row spread">
        <div><div class="muted small">${scene === 'all' ? '今日の練習' : SCENES[scene] + 'の練習'}</div><h2 class="num" style="font-size:40px">${sessionCount}<span style="font-size:16px"> 枚</span></h2></div>
        <div class="small" style="text-align:right">復習 <b class="num">${st.due}</b>　未学習 <b class="num">${st.fresh}</b><br /><span class="muted">全 ${st.total} フレーズ・習熟 ${stages.master}</span></div>
      </div>
      <div class="mt"><${Seg} dark value=${p.dir} options=${DIRS} onChange=${v => updatePhrase(x => { x.dir = v })} /></div>
      <button class="btn primary block mt" disabled=${!sessionCount} onClick=${() => setSession(phraseSession({ scene }))}><${Icon} name="play" />${sessionCount ? '練習を始める' : '今日の練習は完了'}</button>
    </section>

    <section class="card">
      <div class="card-head"><h2>今日の新しいフレーズ</h2>
        <button class="btn sm ghost" disabled=${!!busy} onClick=${() => run('more', async () => { const m = await addDailyPhrases({ force: true, scene: scene === 'all' ? undefined : scene }); toast(`${m.length}個追加しました`) })}>${busy === 'more' ? html`<${Spinner} />` : html`<${Icon} name="add" />`}もっと</button>
      </div>
      ${busy === 'daily' ? html`<p class="row small"><${Spinner} /> ${aiReady() ? 'AI が今日のフレーズを作っています…' : '今日のフレーズを用意しています…'}</p>`
        : todays.length ? html`<div class="list">${todays.map(c => html`<${PhraseRow} c=${c} open=${open === c.id} onToggle=${() => setOpen(open === c.id ? null : c.id)} />`)}</div>`
        : html`<div class="stack"><p class="muted small">まだ今日のフレーズはありません。</p><button class="btn" disabled=${!!busy} onClick=${() => run('daily', () => addDailyPhrases({ force: true }), '今日のフレーズを追加しました')}>今日のフレーズを作る</button></div>`}
      <p class="hint mt">${aiReady() ? `毎日この画面を開くと、AI が${p.perDay}個の新しいフレーズを作ります（「あなたについて」の設定があれば、仕事に合わせます）。` : `AI 未接続のため、初期セット（約70フレーズ）から毎日${p.perDay}個ずつ追加します。設定で AI を接続すると、毎日新しいフレーズを作れます。`}</p>
    </section>

    <section class="card">
      <div class="card-head"><h2>フレーズ帳</h2><span class="num small muted">${list.length}</span></div>
      <div class="filters mb"><button class=${'chip' + (scene === 'all' ? ' on' : '')} onClick=${() => setScene('all')}>すべて</button>${Object.entries(SCENES).map(([k, l]) => { const c = all.filter(x => x.scene === k).length; return c ? html`<button class=${'chip' + (scene === k ? ' on' : '')} onClick=${() => setScene(k)}>${l} <span class="num">${c}</span></button>` : '' })}</div>
      <input class="input mb" type="search" placeholder="日本語・英語で検索" value=${q} onInput=${e => setQ(e.target.value)} />
      ${list.length ? html`<div class="list">${list.slice(0, 200).map(c => html`<${PhraseRow} c=${c} open=${open === c.id} onToggle=${() => setOpen(open === c.id ? null : c.id)} />`)}</div>`
        : html`<${Empty} title="フレーズがありません" text="今日のフレーズを作るか、自分で追加しましょう。" />`}
    </section>

    <${SettingsCard} />
    ${adding && html`<${AddModal} onClose=${() => setAdding(false)} />`}
  </div>`
}
