// 時系列マップ: あるテーマ（企業・技術・トピック・ユースケースなど）の経緯と推移を、出来事の年表として育てる
// - テーマは creations（kind: 'chrono'）に1件ずつ保存（同期される。Supabase の表を増やさない）
// - 候補（頻出ワード・トピック・ユースケース・タグ）は AI を使わずストックから数える
// - AI で「出来事の年表」に整理し、新しい資料・フォロー新着・Web の一次情報で裏で更新する
import * as store from './store.js'
import * as P from './prompts.js'
import { generateJSON, canWeb, AIError } from './ai.js'
import { queue, digestEntries } from './pipeline.js'
import { refreshFeed } from './ingest.js'
import { topicDescendants, topicPath } from './actions.js'
import { profileText } from './profile.js'
import { settings, aiReady, localDay, dayOf, itemDate, nowISO, norm, uniq, uid, clamp } from './model.js'

export const CHRONO_KINDS = {
  release: 'リリース', model: 'モデル', product: '製品・機能', partnership: '提携・導入', funding: '資金・業績',
  policy: '規制・政策', research: '研究・論文', usecase: '活用事例', people: '人・組織', incident: '問題・事故', other: 'その他',
}
const WORD_GROUPS = { org: '企業・人物', person: '企業・人物', tech: '技術・製品', concept: '概念・用語', framework: '概念・用語', term: '概念・用語' }
export const WORD_GROUP_LABELS = ['企業・人物', '技術・製品', '概念・用語']

const isChrono = c => c.kind === 'chrono'
export const themes = () => store.where('creations', isChrono).sort((a, b) => String(b.data?.last_event_at || b.created_at).localeCompare(String(a.data?.last_event_at || a.created_at)))
export const chronoSettings = () => settings().chrono || {}

// ---------- 候補（AI を使わずに数える） ----------
function countBy(items, field) {
  const m = new Map()
  for (const it of items) for (const raw of it[field] || []) {
    const k = norm(raw)
    if (k.length < 2) continue
    const cur = m.get(k) || { name: String(raw).trim(), count: 0, last: '' }
    cur.count++
    const d = String(itemDate(it) || '')
    if (d > cur.last) cur.last = d
    m.set(k, cur)
  }
  return [...m.values()].sort((a, b) => b.count - a.count || b.last.localeCompare(a.last))
}

/** 時系列マップを作れそうなテーマの候補を、ストックから頻度順に */
export function candidates() {
  const items = store.where('items', i => i.status === 'ready')
  const live = new Set(items.map(i => i.id))
  const words = store.where('terms', t => t.kind !== 'english')
    .map(t => {
      const ids = (t.item_ids || []).filter(id => live.has(id))
      const last = ids.map(id => String(itemDate(store.get('items', id)) || '')).sort().pop() || ''
      return { type: 'term', id: t.id, name: t.name, group: WORD_GROUPS[t.kind] || '概念・用語', count: ids.length, last }
    })
    .filter(c => c.count >= 1)
    .sort((a, b) => b.count - a.count || b.last.localeCompare(a.last))
    .slice(0, 80)
  const topics = store.all('topics').map(t => {
    const ids = topicDescendants(t.id)
    const n = items.filter(it => (it.topic_ids || []).some(x => ids.has(x))).length
    return { type: 'topic', id: t.id, name: t.name, path: topicPath(t.id).map(x => x.name).join(' › '), count: n }
  }).filter(c => c.count >= 1).sort((a, b) => b.count - a.count).slice(0, 60)
  const usecases = countBy(items, 'use_cases').slice(0, 60).map(c => ({ type: 'usecase', id: c.name, ...c }))
  const tags = countBy(items, 'tags').slice(0, 80).map(c => ({ type: 'tag', id: c.name, ...c }))
  const missingUseCases = items.filter(i => !Array.isArray(i.use_cases)).length
  return { words, topics, usecases, tags, missingUseCases }
}

// ---------- テーマ ----------
/** 候補やワードからテーマを作る（同じものがあればそれを返す） */
export function addTheme({ name, keywords = [], ref = null }) {
  name = String(name || '').trim()
  if (!name) throw new Error('テーマの名前を入れてください')
  const hit = findTheme({ name, ref })
  if (hit) return hit
  const term = ref?.type === 'term' ? store.get('terms', ref.id) : null
  const kw = uniq([...keywords, ...(term?.aliases || [])].map(x => String(x).trim()).filter(x => x && norm(x) !== norm(name)))
  return store.insert('creations', {
    kind: 'chrono', ref_type: ref?.type === 'topic' ? 'topic' : null, ref_id: ref?.type === 'topic' ? ref.id : null, title: name,
    data: { name, keywords: kw, ref, follow: true, web: true, events: [], phases: [], summary_md: '', now: '', built_at: null, web_at: null, seen_item_ids: [], seen_feed_ids: [], error: '' },
  })
}
export function findTheme({ name, ref }) {
  return store.find('creations', c => isChrono(c) && ((ref && c.data?.ref?.type === ref.type && c.data?.ref?.id === ref.id) || (name && norm(c.data?.name) === norm(name))))
}
export function patchTheme(id, patch) {
  const c = store.get('creations', id)
  if (!c) return
  store.patch('creations', id, { ...(patch.name ? { title: patch.name } : {}), data: { ...c.data, ...patch } })
}

// ---------- テーマに当たる資料・出来事・フォロー新着 ----------
function matcher(d) {
  const ref = d.ref || {}
  const keys = uniq([d.name, ...(d.keywords || [])].map(norm)).filter(k => k.length >= 2)
  const termIds = new Set(store.where('terms', t => [t.name, ...(t.aliases || [])].some(n => keys.includes(norm(n)))).map(t => t.id))
  if (ref.type === 'term') termIds.add(ref.id)
  const topicIds = ref.type === 'topic' ? topicDescendants(ref.id) : new Set()
  const hay = s => norm(s)
  return {
    keys, termIds, topicIds,
    item(it) {
      if ((it.term_ids || []).some(id => termIds.has(id))) return true
      if ((it.topic_ids || []).some(id => topicIds.has(id))) return true
      if ([...(it.tags || []), ...(it.use_cases || [])].some(t => keys.includes(norm(t)))) return true
      const h = hay([it.title, it.summary?.tldr, (it.summary?.points || []).slice(0, 5).join(' ')].join(' '))
      return keys.some(k => h.includes(k))
    },
    text(s) { const h = hay(s); return keys.some(k => h.includes(k)) },
  }
}

export function matchedItems(d) {
  const m = matcher(d)
  return store.where('items', it => it.status === 'ready' && m.item(it)).sort((a, b) => String(itemDate(a)).localeCompare(String(itemDate(b))))
}
export function matchedFeedEntries(d, { days = 120 } = {}) {
  const m = matcher(d)
  const since = new Date(Date.now() - days * 864e5).toISOString()
  return store.where('feed_entries', e => e.status !== 'dismissed' && !e.item_id && String(e.published_at || '') >= since && m.text(`${e.title} ${e.digest || ''} ${(e.tags || []).join(' ')}`))
    .sort((a, b) => String(a.published_at).localeCompare(String(b.published_at)))
}

/** AI に頼らない年表: 当たった資料と、資料に書かれていた日付つきの出来事を並べる */
export function localRows(d) {
  const items = matchedItems(d)
  const m = matcher(d)
  const ids = new Set(items.map(i => i.id))
  const rows = items.map(it => ({ kind: 'item', date: String(itemDate(it)).slice(0, 10), item: it }))
  for (const e of store.where('timeline', e => ids.has(e.item_id) && (m.text(e.event) || m.topicIds.has(e.topic_id)))) rows.push({ kind: 'event', date: e.date, event: e })
  return rows.sort((a, b) => String(a.date).localeCompare(String(b.date)))
}

/** 前回の整理のあとに増えた資料・フォロー新着の数 */
export function pending(c) {
  const d = c.data || {}
  const seenI = new Set(d.seen_item_ids || []), seenF = new Set(d.seen_feed_ids || [])
  return {
    items: matchedItems(d).filter(i => !seenI.has(i.id)).length,
    feeds: matchedFeedEntries(d, { days: 60 }).filter(e => !seenF.has(e.id)).length,
  }
}

// ---------- AI で年表を作る・更新する ----------
const DATE_RE = /^\d{4}(-\d{2}(-\d{2})?)?$/
const cleanDate = v => { const s = String(v || '').trim().replace(/\//g, '-'); return DATE_RE.test(s) ? s : '' }
const cleanSources = arr => (Array.isArray(arr) ? arr : []).map(s => ({ title: String(s?.title || '').slice(0, 80), url: String(s?.url || '').trim() }))
  .filter(s => /^https?:\/\/\S+$/.test(s.url)).slice(0, 4)
const sortEvents = evs => [...evs].sort((a, b) => String(a.date).localeCompare(String(b.date)) || (b.importance || 0) - (a.importance || 0))

const running = new Set()
export const chronoState = { running: '', last: null }
const emit = () => dispatchEvent(new CustomEvent('ls-chrono', { detail: { ...chronoState } }))

/**
 * テーマの年表を作る／増えた分だけ更新する
 * rebuild: これまでの出来事を捨てて作り直す。web: 一次情報を Web 検索で確かめる（既定はテーマと設定に従う）
 */
export async function buildChrono(id, { rebuild = false, web } = {}) {
  if (running.has(id)) throw new Error('このテーマはいま更新中です')
  if (!aiReady()) throw new AIError('AI の設定が必要です（設定 › AI）')
  const c0 = store.get('creations', id)
  if (!c0) throw new Error('テーマが見つかりません')
  running.add(id)
  chronoState.running = c0.data.name; emit()
  try {
    const d = c0.data
    const prevEvents = rebuild ? [] : sortEvents(d.events || [])
    const incremental = prevEvents.length > 0
    const seenI = new Set(rebuild ? [] : d.seen_item_ids || [])
    const seenF = new Set(rebuild ? [] : d.seen_feed_ids || [])
    const all = matchedItems(d)
    let items = incremental ? all.filter(i => !seenI.has(i.id)) : all
    items = items.slice(-80)
    const feeds = matchedFeedEntries(d, { days: incremental ? 60 : 180 }).filter(e => !seenF.has(e.id)).slice(-30)
    const useWeb = (web ?? (d.web !== false && chronoSettings().web !== false)) && canWeb()
    if (incremental && !items.length && !feeds.length && !useWeb) return { added: 0, revised: 0 }
    if (!items.length && !feeds.length && !useWeb) throw new AIError('このテーマに当たる資料がまだありません。関連語を足すか、Web 検索を有効にしてください')

    const feedTitle = e => store.get('feeds', e.feed_id)?.title || ''
    const out = await generateJSON({
      ...P.chronoMap({
        theme: d.name, keywords: d.keywords || [], today: localDay(), web: useWeb, profile: profileText(),
        items: items.map((it, i) => `[${i + 1}] ${dayOf(itemDate(it)) || String(itemDate(it)).slice(0, 10)}｜${it.source || ''}｜${it.title}｜${it.summary?.tldr || ''}｜${(it.summary?.points || []).slice(0, 3).join(' / ')}｜${it.url || ''}`),
        feedEntries: feeds.map(e => `${dayOf(e.published_at)}｜${feedTitle(e)}｜${e.title}｜${e.digest || ''}｜${e.url}`),
        existing: prevEvents.map((e, i) => `[E${i + 1}] ${e.date}｜${CHRONO_KINDS[e.kind] || 'その他'}｜${e.title}`),
      }),
      web: useWeb,
    })
    if (!out || typeof out !== 'object') throw new AIError('AIの返答が空でした')

    const itemUrls = new Set(items.map(i => i.url).filter(Boolean))
    const mapItems = arr => uniq((Array.isArray(arr) ? arr : []).map(n => items[Number(String(n).replace(/\D/g, '')) - 1]?.id))
    const evs = prevEvents.map(e => ({ ...e }))
    const removed = new Set()
    let revised = 0
    for (const r of Array.isArray(out.revise) ? out.revise : []) {
      const k = Number(String(r?.e ?? '').replace(/\D/g, '')) - 1
      const e = evs[k]
      if (!e) continue
      revised++
      if (r.remove === true || r.remove === 'true') { removed.add(k); continue }
      if (cleanDate(r.date)) e.date = cleanDate(r.date)
      if (r.title && String(r.title).length > 2) e.title = String(r.title).slice(0, 80)
      if (r.detail) e.detail = String(r.detail).slice(0, 300)
      if (Number(r.importance)) e.importance = clamp(Math.round(Number(r.importance)), 1, 5)
      e.item_ids = uniq([...(e.item_ids || []), ...mapItems(r.items)])
      const src = cleanSources(r.sources)
      if (src.length) e.sources = uniqBy([...(e.sources || []), ...src], s => s.url).slice(0, 5)
      e.updated_at = nowISO()
    }
    const kept = evs.filter((_, i) => !removed.has(i))
    const known = new Set(kept.map(e => norm(e.title)))
    const now = nowISO()
    let added = 0
    for (const a of Array.isArray(out.add) ? out.add : []) {
      const date = cleanDate(a?.date), title = String(a?.title || '').trim()
      if (!date || !title || known.has(norm(title))) continue
      known.add(norm(title))
      const sources = cleanSources(a.sources)
      kept.push({
        id: uid(), date, title: title.slice(0, 80), detail: String(a.detail || '').slice(0, 300),
        kind: CHRONO_KINDS[a.kind] ? a.kind : 'other', importance: clamp(Math.round(Number(a.importance) || 3), 1, 5),
        item_ids: mapItems(a.items), sources, primary: a.primary === true || a.primary === 'true',
        origin: sources.some(s => !itemUrls.has(s.url)) && useWeb ? 'web' : 'stock',
        added_at: now, auto: !!chronoState.background,
      })
      added++
    }
    const cur = store.get('creations', id)?.data || d
    const events = sortEvents(kept)
    patchTheme(id, {
      events,
      summary_md: String(out.summary_md || cur.summary_md || ''), now: String(out.now || cur.now || ''),
      phases: Array.isArray(out.phases) && out.phases.length ? out.phases.slice(0, 8) : (cur.phases || []),
      built_at: now, ...(useWeb ? { web_at: now } : {}),
      seen_item_ids: uniq([...(rebuild ? [] : cur.seen_item_ids || []), ...items.map(i => i.id)]),
      seen_feed_ids: uniq([...(rebuild ? [] : cur.seen_feed_ids || []), ...feeds.map(e => e.id)]).slice(-500),
      last_event_at: added ? now : (cur.last_event_at || null),
      error: '',
    })
    return { added, revised }
  } catch (e) {
    if (store.get('creations', id)) patchTheme(id, { error: String(e?.message || e), error_at: nowISO() })
    throw e
  } finally {
    running.delete(id)
    chronoState.running = ''; chronoState.last = nowISO(); emit()
  }
}
function uniqBy(arr, fn) { const s = new Set(); return arr.filter(x => { const k = fn(x); if (s.has(k)) return false; s.add(k); return true }) }

// ---------- これまでの資料からユースケースを抜き出す ----------
export async function fillUseCases({ max = 120, onProgress } = {}) {
  const todo = store.where('items', i => i.status === 'ready' && !Array.isArray(i.use_cases)).slice(0, max)
  let done = 0
  for (let k = 0; k < todo.length; k += 30) {
    const chunk = todo.slice(k, k + 30)
    const out = await generateJSON(P.useCases({ items: chunk.map((it, i) => ({ i: i + 1, title: it.title, text: `${it.summary?.tldr || ''} ${(it.summary?.points || []).slice(0, 3).join(' / ')}`.slice(0, 400) })) }))
    const got = new Map((out?.items || []).map(x => [Number(x.i), x.use_cases]))
    chunk.forEach((it, i) => store.patch('items', it.id, { use_cases: uniq((got.get(i + 1) || []).map(x => String(x).trim())).slice(0, 4) }))
    done += chunk.length
    onProgress?.(done, todo.length)
  }
  return done
}

// ---------- 裏での更新 ----------
const FEED_STALE_MS = 6 * 3600e3
const MIN_GAP_MS = 30 * 60e3 // 新しい資料は30分ほどまとめてから反映する（AI の呼び出しを減らす）
let ticking = false

async function refreshStaleFeeds() {
  const s = settings()
  if (!chronoSettings().feeds || !(s.supabase.url || s.readerProxy)) return
  const stale = store.where('feeds', f => f.active !== false && Date.now() - new Date(f.last_fetched_at || 0) > FEED_STALE_MS).slice(0, 3)
  for (const f of stale) {
    try {
      const fresh = await refreshFeed(f)
      if (fresh.length && aiReady()) await digestEntries(store.get('feeds', f.id), fresh)
    } catch (e) { store.patch('feeds', f.id, { error: String(e?.message || e), last_fetched_at: nowISO() }) }
  }
}

/** 次に更新するテーマ（1回に1つだけ） */
export function nextDue(now = Date.now()) {
  const cs = chronoSettings()
  const webMs = Math.max(1, Number(cs.webEveryHours) || 24) * 3600e3
  for (const c of themes().filter(c => c.data?.follow !== false).sort((a, b) => String(a.data?.built_at || '').localeCompare(String(b.data?.built_at || '')))) {
    const d = c.data
    if (running.has(c.id)) continue
    if (d.error_at && now - new Date(d.error_at) < 3 * 3600e3) continue // 失敗したら3時間は休む
    if (!d.built_at) return { c, web: undefined }
    if (now - new Date(d.built_at) < MIN_GAP_MS) continue
    const p = pending(c)
    const webDue = cs.web !== false && d.web !== false && canWeb() && now - new Date(d.web_at || 0) > webMs
    if (p.items || p.feeds || webDue) return { c, web: webDue }
  }
  return null
}

async function tick() {
  if (ticking || !chronoSettings().auto || !aiReady() || queue.running || queue.pausedUntil > Date.now() || document.visibilityState !== 'visible') return
  ticking = true
  try {
    await refreshStaleFeeds()
    const due = nextDue()
    if (!due) return
    chronoState.background = true
    const r = await buildChrono(due.c.id, { web: due.web })
    if (r.added) dispatchEvent(new CustomEvent('ls-toast', { detail: { text: `時系列マップ「${due.c.data.name}」に ${r.added} 件の出来事を追加しました` } }))
  } catch (e) { console.warn('時系列マップの裏の更新に失敗', e) }
  finally { chronoState.background = false; ticking = false }
}

export function startChronoBackground() {
  setTimeout(tick, 90e3)
  setInterval(tick, 10 * 60e3)
  // AI 整理が終わったら（新しい資料が入ったら）少し待って確かめる
  addEventListener('ls-queue', e => { if (!e.detail?.running && e.detail?.done) setTimeout(tick, 60e3) })
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') setTimeout(tick, 30e3) })
}
