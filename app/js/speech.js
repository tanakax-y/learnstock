// 端末の読み上げ（Web Speech API）。ポッドキャストの再生と英単語の発音に使う
import { settings } from './model.js'

export const canSpeak = () => typeof window !== 'undefined' && 'speechSynthesis' in window
const UA = typeof navigator !== 'undefined' ? navigator.userAgent : ''
export const isIOS = /iP(hone|ad|od)/.test(UA) || (typeof navigator !== 'undefined' && navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
/** iPhone の Chrome など Safari 以外のブラウザ（中身は Safari と同じ WebKit だが、音声認識が使えない） */
export const iosOtherBrowser = isIOS && /CriOS|FxiOS|EdgiOS|OPiOS|GSA\//.test(UA)
const langOf = v => String(v.lang || '').toLowerCase().replace('_', '-')
export function voicesFor(prefix = 'ja') {
  if (!canSpeak()) return []
  return speechSynthesis.getVoices().filter(v => langOf(v).startsWith(prefix))
}
if (canSpeak()) speechSynthesis.onvoiceschanged = () => dispatchEvent(new CustomEvent('ls-voices'))

function pickVoice(lang, voiceName) {
  const all = speechSynthesis.getVoices()
  if (voiceName) { const v = all.find(x => x.name === voiceName); if (v) return v }
  const l = lang.toLowerCase()
  const same = all.filter(v => langOf(v) === l)
  return same.find(v => v.localService) || same[0] || all.find(v => langOf(v).startsWith(l.slice(0, 2))) || null
}

// iPhone では、話し終わる前に発話オブジェクトが片づけられると止まることがあるので、終わるまで持っておく
const alive = new Set()
let lastWarn = 0
function warnNoSound(reason) {
  if (Date.now() - lastWarn < 15000) return
  lastWarn = Date.now()
  const text = isIOS
    ? '音声が再生されませんでした。iPhone は消音モード（本体横のスイッチ・コントロールセンター）だと読み上げの音が出ません。消音を切り、音量を上げてからもう一度押してください。'
    : `音声が再生されませんでした（${reason}）。端末の音量と、OS の読み上げ音声が入っているかを確認してください。`
  dispatchEvent(new CustomEvent('ls-toast', { detail: { text, kind: 'err' } }))
}

/** 読み上げる。再生できたら true */
export function speak(text, { lang = 'ja-JP', voiceName = '', rate = 1, pitch = 1 } = {}) {
  return new Promise(resolve => {
    if (!canSpeak() || !String(text || '').trim()) return resolve(false)
    const synth = speechSynthesis
    const u = new SpeechSynthesisUtterance(text)
    u.lang = lang
    const v = pickVoice(lang, voiceName)
    if (v) u.voice = v
    u.rate = rate
    u.pitch = pitch
    alive.add(u)
    let started = false
    let timer = null
    const done = ok => { alive.delete(u); clearTimeout(timer); resolve(ok) }
    u.onstart = () => { started = true }
    u.onend = () => done(true)
    u.onerror = e => {
      if (e.error === 'interrupted' || e.error === 'canceled') return done(true)
      warnNoSound(e.error || 'error'); done(false)
    }
    // 始まらないまま黙っているとき（消音モードではないのに鳴らないなど）を知らせる
    timer = setTimeout(() => { if (!started && !synth.speaking) { warnNoSound('timeout'); done(false) } }, 3000)
    const go = () => { try { synth.resume() } catch {} synth.speak(u) }
    // iPhone（WebKit）は cancel() の直後に同じ瞬間で speak() すると、新しい発話まで消えてしまう。少し間をあける
    if (synth.speaking || synth.pending) { synth.cancel(); setTimeout(go, 120) } else go()
  })
}
export function stopSpeaking() { if (canSpeak() && (speechSynthesis.speaking || speechSynthesis.pending)) speechSynthesis.cancel() }
export const speakEnglish = (text, rate) => {
  const p = settings().phrase || {}
  return speak(String(text || '').replace(/_{2,}/g, 'something'), { lang: 'en-US', voiceName: p.voice || '', rate: rate || p.rate || 0.95 })
}

// ---------- 発音チェック（音声認識） ----------
const Recognition = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition)
export const canListen = () => !!Recognition && !iosOtherBrowser

const MIC_HELP = {
  notFound: 'マイクが見つかりません。マイク（イヤホンのマイクなど）がつながっているか確認してください。',
  denied: 'マイクの使用が許可されていません。アドレスバーの鍵（またはカメラ）アイコンから、このサイトのマイクを「許可」にしてください。',
  busy: 'マイクを使えませんでした。Zoom・Teams など他のアプリがマイクを使っていないか、OS の設定（Mac:「システム設定 > プライバシーとセキュリティ > マイク」／Windows:「設定 > プライバシー > マイク」）でブラウザにマイクが許可されているか確認してください。',
}
const ERR_TEXT = {
  'not-allowed': MIC_HELP.denied,
  'service-not-allowed': isIOS ? 'この iPhone では音声認識が使えない設定です。Safari で開き、「設定 > Siri」で Siri をオンにすると使えます。下の「録音して聞き比べる」でも確かめられます。' : 'このブラウザでは音声認識が使えない設定になっています。下の「録音して聞き比べる」で確かめられます。',
  'audio-capture': MIC_HELP.busy,
  'no-speech': '声が聞き取れませんでした。ボタンを押してから、はっきり話してください。',
  network: '音声認識にはインターネット接続が必要です。接続を確認してください。',
  'language-not-supported': 'このブラウザは英語の音声認識に対応していません。',
}
let micChecked = false
/** 最初の1回だけ、マイクが使えるかを先に確かめて、原因が分かるエラーにする */
async function checkMic() {
  if (micChecked || !navigator.mediaDevices?.getUserMedia) return
  try {
    const st = await navigator.mediaDevices.getUserMedia({ audio: true })
    st.getTracks().forEach(t => t.stop())
    micChecked = true
  } catch (e) {
    const n = e?.name
    throw new Error(n === 'NotFoundError' || n === 'OverconstrainedError' ? MIC_HELP.notFound : n === 'NotAllowedError' || n === 'SecurityError' ? MIC_HELP.denied : MIC_HELP.busy)
  }
}

/** 英語を1回聞き取る。候補の文字列の配列を返す */
export async function listenEnglish({ onStart } = {}) {
  if (!Recognition) throw new Error('このブラウザは音声認識に対応していません')
  await checkMic()
  return new Promise((resolve, reject) => {
    if (!Recognition) return reject(new Error('このブラウザは音声認識に対応していません'))
    stopSpeaking()
    const r = new Recognition()
    r.lang = 'en-US'
    r.interimResults = false
    r.maxAlternatives = 5
    let got = []
    r.onstart = () => onStart?.(r)
    r.onresult = e => { got = [...e.results[0]].map(a => a.transcript) }
    r.onerror = e => { if (e.error === 'audio-capture' || e.error === 'not-allowed') micChecked = false; reject(new Error(ERR_TEXT[e.error] || '聞き取りに失敗しました（' + e.error + '）')) }
    r.onend = () => resolve(got)
    r.start()
  })
}

// ---------- 録音して聞き比べる（音声認識が使えないブラウザでも使える） ----------
export const canRecord = () => !!(typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined')
const MIME = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus']
/** 録音を始める。stop() で Blob を返す。maxMs で自動停止 */
export async function startRecording({ maxMs = 10000, onAutoStop } = {}) {
  stopSpeaking()
  let stream
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }) }
  catch (e) { const n = e?.name; throw new Error(n === 'NotFoundError' ? MIC_HELP.notFound : n === 'NotAllowedError' || n === 'SecurityError' ? MIC_HELP.denied : MIC_HELP.busy) }
  const mimeType = MIME.find(m => MediaRecorder.isTypeSupported?.(m))
  const rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
  const chunks = []
  rec.ondataavailable = e => { if (e.data?.size) chunks.push(e.data) }
  const finished = new Promise(res => { rec.onstop = () => { stream.getTracks().forEach(t => t.stop()); res(new Blob(chunks, { type: rec.mimeType || mimeType || 'audio/mp4' })) } })
  rec.start()
  const timer = setTimeout(() => { if (rec.state === 'recording') { rec.stop(); onAutoStop?.() } }, maxMs)
  return { stop: () => { clearTimeout(timer); if (rec.state === 'recording') rec.stop(); return finished }, finished }
}

// 聞き取りの表記ゆれ（let's / lets、double-check / double check）を吸収するため、アポストロフィは消し、記号は空白にする
const words = s => String(s || '').toLowerCase().replace(/[’']/g, '').replace(/_{2,}/g, ' ').replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean)
/** お手本の単語ごとに、言えたかどうか（LCS で並びを合わせる） */
export function compareSpeech(target, heard) {
  const a = words(target), b = words(heard)
  const dp = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0))
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
  const hit = new Array(a.length).fill(false)
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (a[i] === b[j]) { hit[i] = true; i++; j++ } else if (dp[i + 1][j] >= dp[i][j + 1]) i++; else j++
  }
  const score = a.length ? hit.filter(Boolean).length / a.length : 0
  return { words: a.map((w, i) => ({ w, ok: hit[i] })), score }
}
/** 候補の中で一番近いもの */
export function bestMatch(target, candidates) {
  let best = { heard: '', words: [], score: -1 }
  for (const c of candidates) { const r = compareSpeech(target, c); if (r.score > best.score) best = { heard: c, ...r } }
  return best
}

/** 2人の声で台本を順に読む */
export class Podcast {
  constructor(lines, onLine) { this.lines = lines; this.onLine = onLine; this.i = 0; this.playing = false }
  async play(from = this.i) {
    stopSpeaking()
    this.playing = true
    const token = (this.token = Symbol())
    const s = settings().voice
    const ja = voicesFor('ja')
    const va = s.a || ja[0]?.name || ''
    const vb = s.b || ja[1]?.name || va
    for (this.i = from; this.i < this.lines.length; this.i++) {
      if (this.token !== token || !this.playing) return
      this.onLine?.(this.i)
      const l = this.lines[this.i]
      const isB = l.speaker === 'B'
      await speak(l.text, { lang: 'ja-JP', voiceName: isB ? vb : va, rate: s.rate || 1.05, pitch: isB && vb === va ? 1.25 : 1 })
    }
    if (this.token === token) { this.playing = false; this.onLine?.(-1) }
  }
  pause() { this.playing = false; this.token = null; stopSpeaking() }
}
