// 端末の読み上げ（Web Speech API）。ポッドキャストの再生と英単語の発音に使う
import { settings } from './model.js'

export const canSpeak = () => typeof window !== 'undefined' && 'speechSynthesis' in window
export function voicesFor(prefix = 'ja') {
  if (!canSpeak()) return []
  return speechSynthesis.getVoices().filter(v => v.lang.toLowerCase().startsWith(prefix))
}
if (canSpeak()) speechSynthesis.onvoiceschanged = () => dispatchEvent(new CustomEvent('ls-voices'))

export function speak(text, { lang = 'ja-JP', voiceName = '', rate = 1, pitch = 1 } = {}) {
  return new Promise(resolve => {
    if (!canSpeak()) return resolve()
    const u = new SpeechSynthesisUtterance(text)
    u.lang = lang
    const v = speechSynthesis.getVoices().find(x => x.name === voiceName) || voicesFor(lang.slice(0, 2))[0]
    if (v) u.voice = v
    u.rate = rate
    u.pitch = pitch
    u.onend = resolve
    u.onerror = resolve
    speechSynthesis.speak(u)
  })
}
export function stopSpeaking() { if (canSpeak()) speechSynthesis.cancel() }
export const speakEnglish = text => { stopSpeaking(); return speak(text, { lang: 'en-US', rate: 0.95 }) }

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
