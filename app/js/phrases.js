// 英会話フレーズ: 毎日数個ずつ新しいフレーズを足し、間隔反復（忘却曲線）で復習する
// フレーズは cards（type: 'phrase'）に入れる。question=日本語 / answer=英語 / explanation=ニュアンス。
// 場面・言い換え・使う状況は cards の extra（同期では jsonb）に入る
import * as store from './store.js'
import * as P from './prompts.js'
import { generateJSON, AIError } from './ai.js'
import { newSrs, isDue } from './srs.js'
import { profileText } from './profile.js'
import { settings, aiReady, localDay, norm, shuffle } from './model.js'
import { BANK } from './phrase-bank.js'

export const SCENES = {
  intro: 'はじめまして',
  smalltalk: '雑談・関係構築',
  meeting: '会議の進行',
  opinion: '意見・賛否',
  deep: '深い議論',
  negotiation: '交渉',
  request: '依頼・断り',
  online: 'オンライン会議・電話',
  presentation: 'プレゼン',
  closing: 'まとめ・フォロー',
}
export const LEVELS = { B1: '基本（B1）', B2: '実務（B2）', C1: '上級（C1）' }
export const DIRS = { ja2en: '日→英', en2ja: '英→日', mix: 'ミックス' }

export const isPhrase = c => c.type === 'phrase'
export const phrases = () => store.where('cards', isPhrase)
const enKey = s => norm(String(s || '').replace(/_+/g, ''))

export function phraseStats(now = Date.now()) {
  const all = phrases().filter(c => !c.suspended)
  const today = localDay()
  return {
    total: all.length,
    due: all.filter(c => isDue(c, now)).length,
    fresh: all.filter(c => !c.srs?.last).length,
    todayAdded: all.filter(c => c.added_day === today).length,
  }
}
export const madeToday = () => phrases().some(c => c.added_day === localDay() && c.source !== 'manual')

/** 場面の選び方: 選んだ場面の中で、持っているフレーズが少ないものから */
function pickScenes(n) {
  const s = settings().phrase
  const enabled = (s.scenes?.length ? s.scenes : Object.keys(SCENES)).filter(k => SCENES[k])
  const have = {}
  for (const c of phrases()) have[c.scene] = (have[c.scene] || 0) + 1
  const out = []
  const counts = { ...have }
  for (let i = 0; i < n; i++) {
    const k = shuffle(enabled).sort((a, b) => (counts[a] || 0) - (counts[b] || 0))[0]
    out.push(k)
    counts[k] = (counts[k] || 0) + 1
  }
  return out
}

function insertPhrase(p, source) {
  const ja = String(p.ja || '').trim(), en = String(p.en || '').trim()
  if (!ja || !en) return null
  return store.insert('cards', {
    type: 'phrase', question: ja, answer: en, explanation: String(p.nuance || p.n || '').trim(),
    scene: SCENES[p.scene || p.s] ? (p.scene || p.s) : 'meeting',
    situation: String(p.situation || p.sit || '').trim(),
    alts: (p.alts || []).map(String).filter(Boolean).slice(0, 3),
    example: Array.isArray(p.example) ? p.example.filter(l => l?.en).slice(0, 4).map(l => ({ who: String(l.who || ''), en: String(l.en), ja: String(l.ja || '') })) : [],
    added_day: localDay(), source,
    item_id: null, term_id: null, topic_id: null, choices: [], srs: newSrs(),
  })
}

/** 初期セットから、まだ入れていないフレーズを取り出す（AI 未接続でも毎日続けられる） */
function fromBank(n) {
  const have = new Set(store.all('cards', { withDeleted: true }).filter(isPhrase).map(c => enKey(c.answer)))
  const left = BANK.filter(b => !have.has(enKey(b.en)))
  if (!left.length) return []
  const scenes = pickScenes(n)
  const out = []
  for (const sc of scenes) {
    const pool = left.filter(b => b.s === sc && !out.includes(b))
    const pick = pool[0] || left.find(b => !out.includes(b))
    if (pick) out.push(pick)
  }
  return out.map(b => insertPhrase(b, 'bank')).filter(Boolean)
}

/** AI で新しいフレーズを作る */
async function fromAI(n, { scene } = {}) {
  const s = settings().phrase
  const known = phrases().sort((a, b) => (a.created_at < b.created_at ? 1 : -1)).slice(0, 250).map(c => c.answer)
  const out = await generateJSON(P.phrasePack({ scenes: scene ? Array(n).fill(scene) : pickScenes(n), level: s.level, known, profile: profileText(), sceneLabels: SCENES }))
  const list = Array.isArray(out?.phrases) ? out.phrases : []
  const have = new Set(store.all('cards', { withDeleted: true }).filter(isPhrase).map(c => enKey(c.answer)))
  const made = []
  for (const p of list) {
    if (!p?.en || have.has(enKey(p.en))) continue
    have.add(enKey(p.en))
    const c = insertPhrase(p, 'ai')
    if (c) made.push(c)
    if (made.length >= n) break
  }
  if (!made.length) throw new AIError('新しいフレーズを作れませんでした。もう一度お試しください')
  return made
}

/** 今日の新しいフレーズを足す。AI が使えればAI、だめなら初期セットから */
export async function addDailyPhrases({ n = settings().phrase.perDay, scene, force = false } = {}) {
  if (!force && madeToday()) return []
  if (aiReady()) {
    try { return await fromAI(n, { scene }) }
    catch (e) { const b = fromBank(n); if (b.length) return b; throw e }
  }
  const b = fromBank(n)
  if (!b.length) throw new AIError('初期セットのフレーズはすべて追加済みです。設定で AI を接続すると毎日新しいフレーズを作れます')
  return b
}

/** 自分で追加。日本語か英語の片方だけなら AI が補う */
export async function addOwnPhrase({ ja, en, scene }) {
  ja = String(ja || '').trim(); en = String(en || '').trim()
  if (!ja && !en) throw new AIError('日本語か英語のどちらかを入れてください')
  let p = { ja, en, scene }
  if (aiReady()) {
    try {
      const out = await generateJSON(P.phraseComplete({ ja, en, scene: SCENES[scene] || '' }))
      p = { ...out, ja: ja || out.ja, en: en || out.en, scene: scene || out.scene }
    } catch (e) { if (!ja || !en) throw e }
  } else if (!ja || !en) throw new AIError('片方だけから作るには AI の接続が必要です。日本語と英語の両方を入れてください')
  return insertPhrase(p, 'manual')
}

/** 復習セッション: 期限が来たもの（古い順）→ まだ1回も見ていないもの */
export function phraseSession({ scene = 'all', limit = 30 } = {}) {
  const now = Date.now()
  const pool = phrases().filter(c => !c.suspended && (scene === 'all' || c.scene === scene))
  const due = pool.filter(c => isDue(c, now)).sort((a, b) => new Date(a.srs.due) - new Date(b.srs.due))
  const fresh = pool.filter(c => !c.srs?.last).sort((a, b) => (a.created_at < b.created_at ? -1 : 1))
  return [...due, ...fresh].slice(0, limit)
}
