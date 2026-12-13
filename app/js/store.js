// ローカルファーストのデータストア
// - 起動時に IndexedDB から全テーブル（本文以外）をメモリへ読み込み、変更は書き込みを束ねて IndexedDB に保存
// - 本文（bodies）と音声・画像（media）は必要なときだけ読む
// - 変更した行には _dirty が付き、sync.js が Supabase へ送る
import { uid, nowISO } from './model.js'

export const TABLES = ['items', 'topics', 'terms', 'links', 'cards', 'reviews', 'activity', 'feeds', 'feed_entries', 'creations', 'timeline']
const DB_NAME = 'learnstock'
const DB_VER = 1

let idb = null
export let persistent = true
const mem = {}
const listeners = new Set()
let ver = 0
let notifyQueued = false
const pending = new Map()
let flushTimer = null

const req2p = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error) })
const txDone = tx => new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error) })

function openIDB() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, DB_VER)
    r.onupgradeneeded = () => {
      const d = r.result
      for (const t of [...TABLES, 'bodies', 'media']) if (!d.objectStoreNames.contains(t)) d.createObjectStore(t, { keyPath: 'id' })
      if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta')
    }
    r.onsuccess = () => res(r.result)
    r.onerror = () => rej(r.error)
    r.onblocked = () => rej(new Error('IndexedDB is blocked'))
  })
}

export async function init() {
  for (const t of TABLES) mem[t] = new Map()
  try {
    if (!('indexedDB' in self)) throw new Error('no indexedDB')
    idb = await openIDB()
    const tx = idb.transaction(TABLES, 'readonly')
    const all = await Promise.all(TABLES.map(t => req2p(tx.objectStore(t).getAll())))
    TABLES.forEach((t, i) => { for (const r of all[i]) mem[t].set(r.id, r) })
    if (navigator.storage?.persist) navigator.storage.persist().catch(() => {})
  } catch (e) {
    console.warn('IndexedDB を使えないため、このタブを閉じるまでの一時保存になります', e)
    idb = null
    persistent = false
  }
  addEventListener('pagehide', flush)
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush() })
}

// ---------- 変更通知 ----------
export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) }
export const version = () => ver
function notify() {
  ver++
  if (notifyQueued) return
  notifyQueued = true
  queueMicrotask(() => { notifyQueued = false; for (const fn of [...listeners]) { try { fn(ver) } catch (e) { console.error(e) } } })
}

// ---------- 書き込みの束ね ----------
function queueWrite(store, rec) {
  if (!idb) return
  if (!pending.has(store)) pending.set(store, new Map())
  pending.get(store).set(rec.id, rec)
  clearTimeout(flushTimer)
  flushTimer = setTimeout(flush, 80)
}
export async function flush() {
  if (!idb || !pending.size) return
  const stores = [...pending.keys()]
  const batch = new Map(pending)
  pending.clear()
  try {
    const tx = idb.transaction(stores, 'readwrite')
    for (const s of stores) { const os = tx.objectStore(s); for (const r of batch.get(s).values()) os.put(r) }
    await txDone(tx)
  } catch (e) { console.error('保存に失敗しました', e) }
}

// ---------- 読み取り ----------
export function all(t, { withDeleted = false } = {}) {
  const m = mem[t]
  if (!m) throw new Error('unknown table ' + t)
  const out = []
  for (const r of m.values()) if (withDeleted || !r.deleted) out.push(r)
  return out
}
export const get = (t, id) => { const r = mem[t]?.get(id); return r && !r.deleted ? r : null }
export const getRaw = (t, id) => mem[t]?.get(id) || null
export const count = t => { let n = 0; for (const r of mem[t].values()) if (!r.deleted) n++; return n }
export function where(t, fn) { const out = []; for (const r of mem[t].values()) if (!r.deleted && fn(r)) out.push(r); return out }
export function find(t, fn) { for (const r of mem[t].values()) if (!r.deleted && fn(r)) return r; return null }

// ---------- 書き込み ----------
export function put(t, rec, { remote = false } = {}) {
  const now = nowISO()
  const prev = mem[t].get(rec.id)
  const row = remote
    ? { ...rec, _dirty: 0 }
    : { ...prev, ...rec, id: rec.id || prev?.id || uid(), created_at: rec.created_at || prev?.created_at || now, updated_at: now, _dirty: 1 }
  if (!row.id) row.id = uid()
  mem[t].set(row.id, row)
  queueWrite(t, row)
  notify()
  return row
}
export function insert(t, rec) { return put(t, { ...rec, id: rec.id || uid() }) }
export function patch(t, id, partial) {
  const prev = mem[t].get(id)
  if (!prev) return null
  return put(t, { ...prev, ...partial, id })
}
export function remove(t, id) { return patch(t, id, { deleted: true }) }
export function putMany(t, rows, opts) { return rows.map(r => put(t, r, opts)) }

export function dirty(t) { const out = []; for (const r of mem[t].values()) if (r._dirty) out.push(r); return out }
export function markClean(t, rows) {
  for (const r of rows) {
    const cur = mem[t].get(r.id)
    if (cur && cur.updated_at === r.updated_at && cur._dirty) { cur._dirty = 0; queueWrite(t, cur) }
  }
}

// ---------- 本文 ----------
const bodyCache = new Map()
export async function getBody(id) {
  if (bodyCache.has(id)) return bodyCache.get(id)
  if (!idb) return null
  const r = await req2p(idb.transaction('bodies').objectStore('bodies').get(id))
  if (r) { bodyCache.set(id, r); if (bodyCache.size > 40) bodyCache.delete(bodyCache.keys().next().value) }
  return r || null
}
export function putBody(id, text, { remote = false, truncated = false, updated_at } = {}) {
  const row = { id, text: text || '', truncated, updated_at: remote ? updated_at : nowISO(), _dirty: remote ? 0 : 1 }
  bodyCache.set(id, row)
  if (idb) queueWrite('bodies', row)
  else memBodies.set(id, row)
  return row
}
const memBodies = new Map()
export async function dirtyBodies() {
  if (!idb) return [...memBodies.values()].filter(b => b._dirty)
  await flush()
  const rows = await req2p(idb.transaction('bodies').objectStore('bodies').getAll())
  return rows.filter(b => b._dirty)
}
export function markBodiesClean(rows) { for (const r of rows) { const row = { ...r, _dirty: 0 }; bodyCache.set(r.id, row); if (idb) queueWrite('bodies', row); else memBodies.set(r.id, row) } }

// ---------- 音声・画像 ----------
export async function putMedia(id, blob, meta = {}) { if (idb) { const tx = idb.transaction('media', 'readwrite'); tx.objectStore('media').put({ id, blob, ...meta }); await txDone(tx) } else memMedia.set(id, { id, blob, ...meta }) }
export async function getMedia(id) { if (!idb) return memMedia.get(id) || null; return (await req2p(idb.transaction('media').objectStore('media').get(id))) || null }
const memMedia = new Map()

// ---------- メタ情報（同期の位置など） ----------
const memMeta = new Map()
export async function getMeta(key) { if (!idb) return memMeta.get(key); return req2p(idb.transaction('meta').objectStore('meta').get(key)) }
export async function setMeta(key, val) { if (!idb) { memMeta.set(key, val); return } const tx = idb.transaction('meta', 'readwrite'); tx.objectStore('meta').put(val, key); await txDone(tx) }

// ---------- 書き出し・読み込み・初期化 ----------
export async function exportAll() {
  await flush()
  const data = { app: 'learnstock', version: 1, exported_at: nowISO(), tables: {}, bodies: [] }
  for (const t of TABLES) data.tables[t] = all(t, { withDeleted: true }).map(({ _dirty, ...r }) => r)
  if (idb) data.bodies = (await req2p(idb.transaction('bodies').objectStore('bodies').getAll())).map(({ _dirty, ...r }) => r)
  else data.bodies = [...memBodies.values()]
  return data
}
export async function importAll(data, { markDirty = true } = {}) {
  if (data?.app !== 'learnstock') throw new Error('LearnStock の書き出しファイルではありません')
  let n = 0
  for (const t of TABLES) for (const r of data.tables?.[t] || []) {
    const cur = mem[t].get(r.id)
    if (cur && cur.updated_at >= r.updated_at) continue
    const row = { ...r, _dirty: markDirty ? 1 : 0 }
    mem[t].set(r.id, row); queueWrite(t, row); n++
  }
  for (const b of data.bodies || []) putBody(b.id, b.text, { remote: !markDirty, truncated: b.truncated, updated_at: b.updated_at })
  if (markDirty) for (const b of data.bodies || []) { const row = bodyCache.get(b.id); if (row) row._dirty = 1 }
  notify()
  await flush()
  return n
}
export async function resetAll() {
  for (const t of TABLES) mem[t].clear()
  bodyCache.clear(); memBodies.clear(); pending.clear()
  if (idb) {
    const stores = [...TABLES, 'bodies', 'media', 'meta']
    const tx = idb.transaction(stores, 'readwrite')
    for (const s of stores) tx.objectStore(s).clear()
    await txDone(tx)
  }
  notify()
}
