// 画面から呼ぶ操作（状態の変更と学習ログを1か所にまとめる）
import * as store from './store.js'
import { log, termMastery } from './gamify.js'
import { schedule, stage, newSrs } from './srs.js'
import { STATE_ORDER, nowISO, norm, uniq } from './model.js'

/** 資料の状態を進める（戻す方向のときはログを付けない） */
export function setItemState(item, state) {
  const prev = item.state || 'new'
  store.patch('items', item.id, { state, opened_at: nowISO() })
  const up = STATE_ORDER.indexOf(state) > STATE_ORDER.indexOf(prev)
  if (!up) return
  if (state === 'skimmed') log('item_skimmed', { ref_id: item.id, ref_table: 'items' })
  if (state === 'read') log('item_read', { ref_id: item.id, ref_table: 'items' })
  if (state === 'studied') {
    if (STATE_ORDER.indexOf(prev) < 1) log('item_skimmed', { ref_id: item.id, ref_table: 'items' })
    log('item_studied', { ref_id: item.id, ref_table: 'items' })
  }
}
export const toggleLater = item => store.patch('items', item.id, { later: !item.later })
export const archiveItem = item => store.patch('items', item.id, { state: 'archived', later: false })
export function deleteItem(item) {
  for (const c of store.where('cards', c => c.item_id === item.id)) store.remove('cards', c.id)
  for (const l of store.where('links', l => l.from_id === item.id || l.to_id === item.id)) store.remove('links', l.id)
  for (const e of store.where('timeline', e => e.item_id === item.id)) store.remove('timeline', e.id)
  store.remove('items', item.id)
}

/** カードに答えた */
export function answerCard(card, rating, { ms = 0, correct } = {}) {
  const wasNew = !card.srs?.last
  const beforeStage = stage(card)
  const srs = schedule(card.srs || newSrs(), rating)
  const next = store.patch('cards', card.id, { srs })
  const ok = correct ?? rating >= 3
  store.insert('reviews', { card_id: card.id, rating, correct: ok, ms, reviewed_at: nowISO() })
  log('card_review', { ref_id: card.id, ref_table: 'cards', meta: { correct: ok, wasNew, english: card.type === 'en' || card.type === 'phrase', ...(card.type === 'phrase' ? { phrase: true } : {}) }, xp: 1 + (ok ? 1 : 0) })
  // カードの元の資料は「学習済」に
  if (card.item_id) { const it = store.get('items', card.item_id); if (it && it.state !== 'studied' && it.state !== 'archived') setItemState(it, 'studied') }
  // 用語が習熟に達した
  if (card.term_id && beforeStage !== 'master' && stage(next) === 'master') {
    const t = store.get('terms', card.term_id)
    if (t && termMastery(t) === 'master') log('term_mastered', { ref_id: t.id, ref_table: 'terms' })
  }
  return next
}

/** 用語カード（用語→定義、英単語→意味）を作る */
export function termCards(term) {
  const cards = []
  if (term.kind === 'english') {
    cards.push({ type: 'en', term_id: term.id, question: term.name, answer: term.meaning_ja || term.definition, explanation: term.example || '' })
    cards.push({ type: 'en', term_id: term.id, question: `「${term.meaning_ja || term.definition}」を英語で？`, answer: term.name, explanation: term.example || '', reverse: true })
  } else {
    cards.push({ type: 'term', term_id: term.id, question: `「${term.name}」とは？`, answer: term.definition, explanation: term.background || '' })
  }
  return cards.map(c => store.insert('cards', { ...c, topic_id: term.topic_id || null, srs: newSrs() }))
}

/** 名前・別名で既存の用語を探す */
export function findTerm(name, aliases = []) {
  const keys = new Set([name, ...aliases].map(norm).filter(Boolean))
  return store.find('terms', t => keys.has(norm(t.name)) || (t.aliases || []).some(a => keys.has(norm(a))))
}

/** AI の用語データを既存とマージ（重複を作らず、記事ごとの使われ方を追記） */
export function upsertTerm(data, { item = null, starred = false, topic_id = null } = {}) {
  const exist = findTerm(data.name, data.aliases)
  const ctx = item && data.context ? [{ item_id: item.id, text: data.context, date: item.published_at || item.captured_at || nowISO().slice(0, 10) }] : []
  if (exist) {
    const contexts = [...(exist.contexts || [])]
    for (const c of ctx) if (!contexts.some(x => x.item_id === c.item_id)) contexts.push(c)
    const relNames = mergeRelated(exist.related_names, data.related)
    const row = store.patch('terms', exist.id, {
      aliases: uniq([...(exist.aliases || []), ...(data.aliases || [])]).filter(a => norm(a) !== norm(exist.name)),
      reading: exist.reading || data.reading || '',
      definition: exist.definition || data.definition || '',
      background: exist.background || data.background || '',
      example: exist.example || data.example || '',
      why_important: exist.why_important || data.why_important || '',
      meaning_ja: exist.meaning_ja || data.meaning_ja || '',
      contexts, related_names: relNames,
      item_ids: uniq([...(exist.item_ids || []), item?.id]),
      starred: exist.starred || starred,
    })
    return { term: row, created: false }
  }
  const row = store.insert('terms', {
    name: data.name, aliases: data.aliases || [], reading: data.reading || '', kind: data.kind || 'term',
    definition: data.definition || '', background: data.background || '', example: data.example || '',
    why_important: data.why_important || '', meaning_ja: data.meaning_ja || '',
    contexts: ctx, related_names: mergeRelated([], data.related), item_ids: item ? [item.id] : [],
    starred, topic_id, first_seen_at: item?.published_at || item?.captured_at || nowISO().slice(0, 10), note: '',
  })
  termCards(row)
  log('term_added', { ref_id: row.id, ref_table: 'terms' })
  return { term: row, created: true }
}
function mergeRelated(a = [], b = []) {
  const out = [...(a || [])]
  for (const r of b || []) if (r?.name && !out.some(x => norm(x.name) === norm(r.name))) out.push({ name: r.name, relation: r.relation || 'related', note: r.note || '' })
  return out
}

/** 用語どうしのリンクを、名前で解決できるものだけ作る */
export function linkTermRelations(term) {
  for (const r of term.related_names || []) {
    const other = findTerm(r.name)
    if (!other || other.id === term.id) continue
    const exists = store.find('links', l => l.from_type === 'term' && ((l.from_id === term.id && l.to_id === other.id) || (l.from_id === other.id && l.to_id === term.id)))
    if (!exists) store.insert('links', { from_type: 'term', from_id: term.id, to_type: 'term', to_id: other.id, type: r.relation || 'related', reason: r.note || '' })
  }
}

/** トピックのパス ['AI','生成AI','エージェント'] を木に統合して末端の id を返す */
export function ensureTopicPath(path) {
  let parent = null
  let last = null
  for (const raw of (path || []).map(s => String(s || '').trim()).filter(Boolean).slice(0, 4)) {
    let t = store.find('topics', x => (x.parent_id || null) === parent && norm(x.name) === norm(raw))
    if (!t) t = store.insert('topics', { name: raw, parent_id: parent, description: '' })
    parent = t.id
    last = t
  }
  return last?.id || null
}
export function topicPath(id) {
  const out = []
  let t = store.get('topics', id)
  let guard = 0
  while (t && guard++ < 8) { out.unshift(t); t = t.parent_id ? store.get('topics', t.parent_id) : null }
  return out
}
/** そのトピックと子孫の id */
export function topicDescendants(id) {
  const all = store.all('topics')
  const out = new Set([id])
  let grew = true
  while (grew) { grew = false; for (const t of all) if (t.parent_id && out.has(t.parent_id) && !out.has(t.id)) { out.add(t.id); grew = true } }
  return out
}
