// 学習ログ・XP・レベル・連続日数・バッジ
import * as store from './store.js'
import { localDay, nowISO, addDays, parseDay, settings, sum } from './model.js'
import { stage } from './srs.js'
import { INTERNAL_CREATION_KINDS } from './profile.js'

export const XP = {
  item_added: 1, item_skimmed: 3, item_read: 10, item_studied: 5,
  card_review: 1, quiz_correct: 2, term_added: 2, term_mastered: 10,
  feed_skim: 1, creation: 5, weekly: 10, badge: 20, ponder_saved: 1, ponder_chat: 2,
}
export const ACT_LABEL = {
  item_added: '資料を追加', item_skimmed: '要約を読んだ', item_read: '読了', item_studied: '学習済',
  card_review: '復習', term_added: '用語を追加', term_mastered: '用語を習熟', feed_skim: 'フォローを確認',
  item_viewed: '資料を開いた', creation: '生成', weekly: '週次ふりかえり', badge: 'バッジ獲得', ponder_saved: '問い・要点を保存', ponder_chat: '壁打ち',
}

export function log(type, { ref_id = null, ref_table = null, meta = null, xp } = {}) {
  const before = totalXp()
  const row = store.insert('activity', {
    type, ref_id, ref_table, meta,
    xp: xp ?? XP[type] ?? 0,
    day: localDay(), occurred_at: nowISO(),
  })
  if (row.xp > 0 && type !== 'badge') toastXp(row.xp, type)
  const after = before + row.xp
  const lb = levelInfo(before).level, la = levelInfo(after).level
  if (la > lb) dispatchEvent(new CustomEvent('ls-toast', { detail: { text: `レベル ${la} に上がりました ― ${levelInfo(after).title}`, kind: 'xp' } }))
  if (type !== 'badge') queueMicrotask(checkBadges)
  return row
}
let xpBuf = 0, xpTimer = null
function toastXp(xp) {
  xpBuf += xp
  clearTimeout(xpTimer)
  xpTimer = setTimeout(() => { dispatchEvent(new CustomEvent('ls-toast', { detail: { text: `+${xpBuf} XP`, kind: 'xp', short: true } })); xpBuf = 0 }, 400)
}

export const totalXp = () => sum(store.all('activity').map(a => a.xp))

// ---------- レベル ----------
const TITLES = [[1, '見習い測量士'], [4, '地図読み'], [8, '探検家'], [13, '測量士'], [20, '地図職人'], [30, '知の航海士'], [45, '碩学']]
export function levelInfo(xp) {
  let level = 1, base = 0, need = 60
  while (xp >= base + need) { base += need; level++; need = 60 + 25 * (level - 1) }
  const title = [...TITLES].reverse().find(([l]) => level >= l)[1]
  return { level, title, cur: xp - base, need, progress: (xp - base) / need, xp }
}

// ---------- 日ごとの集計 ----------
export function dayStats(day = localDay()) {
  const acts = store.where('activity', a => a.day === day)
  const readIds = new Set(acts.filter(a => a.type === 'item_skimmed' || a.type === 'item_read').map(a => a.ref_id))
  const reviews = acts.filter(a => a.type === 'card_review')
  return {
    xp: sum(acts.map(a => a.xp)),
    read: readIds.size,
    fullRead: acts.filter(a => a.type === 'item_read').length,
    review: reviews.length,
    correct: reviews.filter(a => a.meta?.correct).length,
    newCards: reviews.filter(a => a.meta?.wasNew && !a.meta?.phrase).length, // フレーズは別枠（毎日の追加数で調整）
    terms: acts.filter(a => a.type === 'term_added' || a.type === 'term_mastered').length,
    english: reviews.filter(a => a.meta?.english).length,
    acts,
  }
}
export function goals() {
  const g = settings().goals
  const d = dayStats()
  return [
    { key: 'read', label: '記事', value: d.read, goal: g.read, unit: '本' },
    { key: 'review', label: '復習', value: d.review, goal: g.review, unit: '枚' },
    { key: 'terms', label: 'ワード', value: d.terms, goal: g.terms, unit: '語' },
  ]
}

const meaningful = a => a.type !== 'item_added' && a.type !== 'badge' && a.type !== 'item_viewed'
export function activeDays() { return new Set(store.where('activity', meaningful).map(a => a.day)) }
export function streak() {
  const days = activeDays()
  const today = localDay()
  let cur = 0
  let d = days.has(today) ? new Date() : addDays(new Date(), -1)
  while (days.has(localDay(d))) { cur++; d = addDays(d, -1) }
  let best = 0, run = 0, prev = null
  for (const day of [...days].sort()) {
    run = prev && localDay(addDays(parseDay(prev), 1)) === day ? run + 1 : 1
    best = Math.max(best, run); prev = day
  }
  return { current: cur, best: Math.max(best, cur), todayDone: days.has(today) }
}

export function heat(weeks = 26) {
  const byDay = new Map()
  for (const a of store.all('activity')) byDay.set(a.day, (byDay.get(a.day) || 0) + a.xp)
  const end = new Date()
  const start = addDays(end, -(weeks * 7 - 1) - end.getDay())
  const out = []
  for (let d = new Date(start); d <= end; d = addDays(d, 1)) {
    const day = localDay(d), xp = byDay.get(day) || 0
    out.push({ day, xp, level: xp === 0 ? 0 : xp < 15 ? 1 : xp < 40 ? 2 : xp < 80 ? 3 : 4 })
  }
  return out
}

/** 週ごとの流入（追加）と消化（要約を読んだ以上） */
export function weekly(weeks = 12) {
  const items = store.all('items')
  const acts = store.all('activity')
  const monday = d => { const x = new Date(d); const k = (x.getDay() + 6) % 7; x.setDate(x.getDate() - k); return localDay(x) }
  const cur = monday(new Date())
  const out = []
  for (let i = weeks - 1; i >= 0; i--) out.push({ week: localDay(addDays(parseDay(cur), -7 * i)), added: 0, consumed: 0, xp: 0, reviews: 0 })
  const idx = new Map(out.map((w, i) => [w.week, i]))
  for (const it of items) { const i = idx.get(monday(it.captured_at || it.created_at)); if (i != null) out[i].added++ }
  const seen = new Set()
  for (const a of acts) {
    const i = idx.get(monday(parseDay(a.day)))
    if (i == null) continue
    out[i].xp += a.xp
    if (a.type === 'card_review') out[i].reviews++
    if ((a.type === 'item_skimmed' || a.type === 'item_read') && !seen.has(a.ref_id)) { seen.add(a.ref_id); out[i].consumed++ }
  }
  return out
}

// ---------- 全体の数字 ----------
export function totals() {
  const items = store.all('items')
  const terms = store.all('terms')
  const cards = store.all('cards')
  const reviews = store.all('activity').filter(a => a.type === 'card_review')
  const byState = { new: 0, skimmed: 0, read: 0, studied: 0, archived: 0 }
  for (const it of items) byState[it.state || 'new'] = (byState[it.state || 'new'] || 0) + 1
  const termStage = { new: 0, learn: 0, young: 0, master: 0 }
  for (const t of terms) termStage[termMastery(t, cards)]++
  return {
    items: items.length, byState,
    consumed: byState.skimmed + byState.read + byState.studied,
    backlog: items.filter(i => (i.state || 'new') === 'new' && i.status !== 'error').length,
    queued: items.filter(i => i.status === 'queued' || i.status === 'processing').length,
    terms: terms.length, termStage,
    english: terms.filter(t => t.kind === 'english').length,
    cards: cards.length, reviews: reviews.length,
    accuracy: reviews.length ? reviews.filter(a => a.meta?.correct).length / reviews.length : 0,
    creations: store.where('creations', c => !INTERNAL_CREATION_KINDS.has(c.kind)).length,
    topics: store.count('topics'),
  }
}

/** 用語の習熟度: その用語のカードの段階の最小値（カードが無ければ new） */
export function termMastery(term, cards = store.all('cards')) {
  const own = cards.filter(c => c.term_id === term.id)
  if (!own.length) return term.mastered ? 'master' : 'new'
  const order = ['new', 'learn', 'young', 'master']
  return order[Math.min(...own.map(c => order.indexOf(stage(c))))]
}

// ---------- バッジ ----------
export const BADGES = [
  { id: 'first', name: '初めの一歩', desc: '最初の学習', test: t => t.acts >= 1 },
  { id: 'streak3', name: '三日坊主卒業', desc: '3日連続', test: t => t.best >= 3 },
  { id: 'streak7', name: '一週間の航路', desc: '7日連続', test: t => t.best >= 7 },
  { id: 'streak30', name: '月をまたぐ', desc: '30日連続', test: t => t.best >= 30 },
  { id: 'streak100', name: '百日の測量', desc: '100日連続', test: t => t.best >= 100 },
  { id: 'read10', name: '10本消化', desc: '要約以上で10本', test: t => t.consumed >= 10 },
  { id: 'read100', name: '100本消化', desc: '要約以上で100本', test: t => t.consumed >= 100 },
  { id: 'read500', name: '500本消化', desc: '要約以上で500本', test: t => t.consumed >= 500 },
  { id: 'cards100', name: '復習100', desc: 'カードを100回', test: t => t.reviews >= 100 },
  { id: 'cards1000', name: '復習1000', desc: 'カードを1000回', test: t => t.reviews >= 1000 },
  { id: 'terms20', name: '言葉の収集家', desc: '用語20語', test: t => t.terms >= 20 },
  { id: 'master50', name: '用語マスター', desc: '50語を習熟', test: t => t.master >= 50 },
  { id: 'english50', name: 'Word Hunter', desc: '英単語50語', test: t => t.english >= 50 },
  { id: 'topics5', name: '五つの大陸', desc: '5トピックで3本以上', test: t => t.richTopics >= 5 },
  { id: 'creator', name: 'つくり手', desc: '生成物を5つ', test: t => t.creations >= 5 },
  { id: 'weekly4', name: 'ふりかえり習慣', desc: '週次ふりかえり4回', test: t => t.weeklies >= 4 },
  { id: 'inbox0', name: '受信箱ゼロ', desc: '未処理・未読を0に', test: t => t.items >= 5 && t.backlog === 0 && t.queued === 0 },
  { id: 'early', name: '朝型', desc: '朝7時前に学習', test: t => t.early },
]
export function badgeFacts() {
  const t = totals()
  const acts = store.all('activity')
  const s = streak()
  const topicCount = new Map()
  for (const it of store.all('items')) for (const tid of it.topic_ids || []) topicCount.set(tid, (topicCount.get(tid) || 0) + 1)
  return {
    ...t, acts: acts.filter(meaningful).length, best: s.best,
    master: t.termStage.master,
    richTopics: [...topicCount.values()].filter(n => n >= 3).length,
    weeklies: acts.filter(a => a.type === 'weekly').length,
    early: acts.some(a => meaningful(a) && new Date(a.occurred_at).getHours() < 7),
  }
}
export function earnedBadges() { return new Set(store.where('activity', a => a.type === 'badge').map(a => a.meta?.id)) }
let checking = false
export function checkBadges() {
  if (checking) return
  checking = true
  try {
    const have = earnedBadges()
    const f = badgeFacts()
    for (const b of BADGES) if (!have.has(b.id) && b.test(f)) {
      log('badge', { meta: { id: b.id } })
      dispatchEvent(new CustomEvent('ls-toast', { detail: { text: `バッジ獲得「${b.name}」 +${XP.badge} XP`, kind: 'xp' } }))
    }
  } finally { checking = false }
}
