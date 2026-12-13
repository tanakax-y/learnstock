// 関連の計算（AI を使わない軽い類似度）。日本語は文字バイグラム、英語は単語で比べる
import * as store from './store.js'
import { itemDate } from './model.js'

const STOP = new Set(['した', 'する', 'ます', 'です', 'ている', 'いる', 'ある', 'こと', 'もの', 'ため', 'よう', 'これ', 'それ', 'として', 'について', 'the', 'and', 'for', 'with', 'that', 'this', 'from'])
export function grams(text) {
  const s = String(text || '').normalize('NFKC').toLowerCase()
  const set = new Set()
  for (const w of s.match(/[a-z][a-z0-9+#.-]{2,}/g) || []) if (!STOP.has(w)) set.add(w)
  const ja = s.replace(/[a-z0-9\s\p{P}\p{S}]+/gu, '|')
  for (const run of ja.split('|')) for (let i = 0; i < run.length - 1; i++) { const g = run.slice(i, i + 2); if (!STOP.has(g)) set.add(g) }
  return set
}
export function overlap(a, b) {
  if (!a.size || !b.size) return 0
  let n = 0
  const [x, y] = a.size < b.size ? [a, b] : [b, a]
  for (const g of x) if (y.has(g)) n++
  return n / Math.sqrt(a.size * b.size)
}

const sigCache = new Map()
export function itemSignature(it) {
  const key = it.id + '|' + it.updated_at
  if (sigCache.has(key)) return sigCache.get(key)
  const terms = (it.term_ids || []).map(id => store.get('terms', id)?.name).filter(Boolean)
  const g = grams([it.title, it.summary?.tldr, it.summary?.short, (it.tags || []).join(' '), terms.join(' ')].join(' '))
  sigCache.set(key, g)
  if (sigCache.size > 3000) sigCache.delete(sigCache.keys().next().value)
  return g
}

/** 新しい資料の関連候補（AI に渡す） */
export function candidatesFor(text, excludeId, n = 25) {
  const g = grams(String(text).slice(0, 4000))
  return store.where('items', it => it.id !== excludeId && it.status === 'ready')
    .map(it => ({ it, score: overlap(g, itemSignature(it)) }))
    .filter(x => x.score > 0.03)
    .sort((a, b) => b.score - a.score)
    .slice(0, n)
    .map(x => x.it)
}

/** 資料ページ用: AI が付けた関係 + 共有する用語・トピック・似た内容 */
export function relatedItems(item, n = 12) {
  const out = new Map()
  for (const l of store.where('links', l => l.from_type === 'item' && (l.from_id === item.id || l.to_id === item.id))) {
    const otherId = l.from_id === item.id ? l.to_id : l.from_id
    const other = store.get('items', otherId)
    if (other) out.set(other.id, { item: other, type: l.type, reason: l.reason, dir: l.from_id === item.id ? 'out' : 'in', score: 10 })
  }
  const myTerms = new Set(item.term_ids || [])
  const myTopics = new Set(item.topic_ids || [])
  const mySig = itemSignature(item)
  for (const it of store.where('items', x => x.id !== item.id && x.status === 'ready')) {
    if (out.has(it.id)) continue
    const sharedTerms = (it.term_ids || []).filter(t => myTerms.has(t))
    const sharedTopics = (it.topic_ids || []).filter(t => myTopics.has(t))
    const sim = overlap(mySig, itemSignature(it))
    const score = sharedTerms.length * 2 + sharedTopics.length * 1.5 + sim * 10
    if (score >= 2.2) out.set(it.id, { item: it, type: null, reason: sharedTerms.length ? `共通の用語: ${sharedTerms.map(id => store.get('terms', id)?.name).filter(Boolean).slice(0, 3).join('、')}` : '内容が近い', score })
  }
  return [...out.values()].sort((a, b) => b.score - a.score).slice(0, n)
}

/** 質問用の検索 */
export function searchItems(q, n = 12) {
  const g = grams(q)
  const words = String(q).toLowerCase().split(/\s+/).filter(w => w.length > 1)
  return store.where('items', it => it.status === 'ready')
    .map(it => {
      const hay = [it.title, it.summary?.tldr, (it.tags || []).join(' ')].join(' ').toLowerCase()
      return { it, score: overlap(g, itemSignature(it)) + words.filter(w => hay.includes(w)).length * 0.2 }
    })
    .filter(x => x.score > 0.04)
    .sort((a, b) => b.score - a.score)
    .slice(0, n)
    .map(x => x.it)
}

/** トピックの年表: 資料と出来事を時系列で */
export function topicTimeline(topicIds) {
  const ids = topicIds instanceof Set ? topicIds : new Set(topicIds)
  const rows = []
  for (const it of store.where('items', it => (it.topic_ids || []).some(t => ids.has(t)))) rows.push({ kind: 'item', date: String(itemDate(it)).slice(0, 10), item: it })
  for (const e of store.where('timeline', e => ids.has(e.topic_id))) rows.push({ kind: 'event', date: e.date, event: e })
  return rows.sort((a, b) => String(a.date).localeCompare(String(b.date)))
}
