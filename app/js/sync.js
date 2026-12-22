// Supabase との同期（push: 変更した行 / pull: サーバーの updated_at 以降）
import * as store from './store.js'
import { settings } from './model.js'

let client = null
let clientKey = ''
let supaMod = null
export async function supabase() {
  const s = settings().supabase
  if (!s.url || !s.anonKey) return null
  const key = s.url + '|' + s.anonKey
  if (client && clientKey === key) return client
  // 同時に呼ばれても接続を2つ作らないよう、読み込み中の約束を共有する
  supaMod ||= import('supabase')
  const mod = await supaMod
  if (client && clientKey === key) return client
  client = mod.createClient(s.url.replace(/\/$/, ''), s.anonKey, { auth: { persistSession: true, autoRefreshToken: true, storageKey: 'learnstock-auth', detectSessionInUrl: true } })
  clientKey = key
  return client
}
export async function session() {
  const sb = await supabase()
  if (!sb) return null
  const { data } = await sb.auth.getSession()
  return data.session
}
export async function signIn(email, password) {
  const sb = await supabase()
  if (!sb) throw new Error('Supabase の URL とキーを入れてください')
  const { error } = await sb.auth.signInWithPassword({ email, password })
  if (error) throw new Error(error.message)
}
export async function signInMagic(email) {
  const sb = await supabase()
  if (!sb) throw new Error('Supabase の URL とキーを入れてください')
  const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.href.split('#')[0] } })
  if (error) throw new Error(error.message)
}
export async function signOut() { const sb = await supabase(); await sb?.auth.signOut() }
/** ログインしているか（電波が無くても分かるよう、端末に保存されたログイン情報で見る） */
export function hasStoredSession() {
  try { const v = JSON.parse(localStorage.getItem('learnstock-auth') || 'null'); return !!(v && (v.refresh_token || v.currentSession?.refresh_token) && (v.user || v.currentSession?.user)) } catch { return false }
}
/** ログイン・ログアウトしたら呼ぶ */
export async function onAuthChange(fn) {
  const sb = await supabase()
  sb?.auth.onAuthStateChange((event, sess) => fn(event, sess))
}

// テーブルごとの列（ここに無い項目は extra(jsonb) にまとめて送る）
const COLS = {
  items: ['kind', 'title', 'url', 'source', 'via', 'author', 'published_at', 'captured_at', 'lang', 'status', 'state', 'later', 'summary', 'tags', 'topic_ids', 'term_ids', 'importance', 'est_minutes', 'note', 'error', 'opened_at', 'processed_at', 'ai_meta'],
  topics: ['name', 'parent_id', 'description', 'evolution', 'evolution_at', 'evolution_count'],
  terms: ['name', 'aliases', 'reading', 'kind', 'definition', 'background', 'example', 'why_important', 'meaning_ja', 'contexts', 'related_names', 'item_ids', 'starred', 'topic_id', 'first_seen_at', 'note'],
  links: ['from_type', 'from_id', 'to_type', 'to_id', 'type', 'reason'],
  timeline: ['date', 'event', 'item_id', 'topic_id'],
  cards: ['item_id', 'term_id', 'topic_id', 'type', 'question', 'answer', 'choices', 'explanation', 'srs', 'suspended'],
  reviews: ['card_id', 'rating', 'correct', 'ms', 'reviewed_at'],
  activity: ['type', 'ref_id', 'ref_table', 'xp', 'day', 'occurred_at', 'meta'],
  feeds: ['url', 'site_url', 'title', 'last_fetched_at', 'overview_md', 'overview_at', 'error', 'active'],
  feed_entries: ['feed_id', 'title', 'url', 'published_at', 'snippet', 'digest', 'importance', 'tags', 'status', 'item_id'],
  creations: ['kind', 'ref_type', 'ref_id', 'title', 'data'],
}
const BASE = ['id', 'created_at', 'updated_at', 'deleted']
const DATEISH = new Set(['published_at', 'captured_at', 'opened_at', 'processed_at', 'evolution_at', 'reviewed_at', 'day', 'occurred_at', 'last_fetched_at', 'overview_at'])
const T = t => 'ls_' + t

function toRow(t, r) {
  const row = { extra: {}, deleted: !!r.deleted } // 一括 upsert では欠けた列が NULL になるため、NOT NULL の列は必ず入れる
  const cols = new Set([...BASE, ...COLS[t]])
  for (const [k, v] of Object.entries(r)) {
    if (k === '_dirty' || k === 'user_id') continue
    if (cols.has(k)) row[k] = DATEISH.has(k) && !v ? null : v
    else row.extra[k] = v
  }
  if (t === 'items' && row.published_at && !/^\d{4}-\d{2}-\d{2}/.test(row.published_at)) { row.extra.published_raw = row.published_at; row.published_at = null }
  return row
}
function fromRow(r) {
  const { extra, user_id, ...rest } = r
  for (const k of Object.keys(rest)) if (rest[k] === null) delete rest[k]
  if (rest.published_at) rest.published_at = String(rest.published_at).slice(0, 10)
  return { ...(extra || {}), ...rest }
}

export const syncState = { running: false, last: null, error: '', pushed: 0, pulled: 0 }
const emit = () => dispatchEvent(new CustomEvent('ls-sync', { detail: { ...syncState } }))

export async function syncNow() {
  if (syncState.running) return syncState
  const sb = await supabase()
  if (!sb) throw new Error('Supabase が設定されていません')
  if (!(await session())) throw new Error('Supabase にログインしてください')
  Object.assign(syncState, { running: true, error: '', pushed: 0, pulled: 0 })
  emit()
  try {
    await store.flush()
    // ---- push ----
    for (const t of store.TABLES) {
      // サンプルデータはこの端末だけに置き、サーバーへは送らない
      const all = store.dirty(t)
      const samples = all.filter(r => r.sample)
      if (samples.length) store.markClean(t, samples)
      const rows = all.filter(r => !r.sample)
      for (let i = 0; i < rows.length; i += 400) {
        const chunk = rows.slice(i, i + 400)
        const { error } = await sb.from(T(t)).upsert(chunk.map(r => toRow(t, r)), { onConflict: 'id' })
        if (error) throw new Error(`${t} の送信に失敗: ${error.message}`)
        store.markClean(t, chunk)
        syncState.pushed += chunk.length
      }
    }
    const allBodies = await store.dirtyBodies()
    const sampleBodies = allBodies.filter(b => store.get('items', b.id)?.sample)
    if (sampleBodies.length) store.markBodiesClean(sampleBodies)
    const bodies = allBodies.filter(b => !store.get('items', b.id)?.sample)
    for (let i = 0; i < bodies.length; i += 50) {
      const chunk = bodies.slice(i, i + 50)
      const { error } = await sb.from('ls_bodies').upsert(chunk.map(b => ({ id: b.id, text: b.text, truncated: !!b.truncated })), { onConflict: 'id' })
      if (error) throw new Error(`本文の送信に失敗: ${error.message}`)
      store.markBodiesClean(chunk)
      syncState.pushed += chunk.length
    }
    // ---- pull ----
    for (const t of store.TABLES) {
      let cursor = (await store.getMeta('pull:' + t)) || '1970-01-01T00:00:00Z'
      for (;;) {
        const { data, error } = await sb.from(T(t)).select('*').gt('updated_at', cursor).order('updated_at', { ascending: true }).limit(1000)
        if (error) throw new Error(`${t} の受信に失敗: ${error.message}`)
        for (const r of data) {
          const local = store.getRaw(t, r.id)
          if (local?._dirty) continue // 送信前の手元の変更を優先（次回の push で送る）
          store.put(t, fromRow(r), { remote: true })
          syncState.pulled++
        }
        if (data.length) { cursor = data[data.length - 1].updated_at; await store.setMeta('pull:' + t, cursor) }
        if (data.length < 1000) break
      }
    }
    let bc = (await store.getMeta('pull:bodies')) || '1970-01-01T00:00:00Z'
    for (;;) {
      const { data, error } = await sb.from('ls_bodies').select('id,text,truncated,updated_at').gt('updated_at', bc).order('updated_at', { ascending: true }).limit(100)
      if (error) throw new Error(`本文の受信に失敗: ${error.message}`)
      for (const b of data) store.putBody(b.id, b.text, { remote: true, truncated: b.truncated, updated_at: b.updated_at })
      if (data.length) { bc = data[data.length - 1].updated_at; await store.setMeta('pull:bodies', bc) }
      if (data.length < 100) break
    }
    await store.flush()
    syncState.last = new Date().toISOString()
    try { localStorage.setItem('learnstock.lastSync', syncState.last) } catch {}
  } catch (e) {
    syncState.error = String(e?.message || e)
    throw e
  } finally {
    syncState.running = false
    emit()
  }
  return syncState
}
try { syncState.last = localStorage.getItem('learnstock.lastSync') } catch {}

/** 取り込みトークンを発行（平文は1回だけ表示し、DB にはハッシュだけ保存） */
export async function createIngestToken(label = 'iPhone') {
  const sb = await supabase()
  if (!sb || !(await session())) throw new Error('Supabase にログインしてください')
  const bytes = crypto.getRandomValues(new Uint8Array(24))
  const token = 'lsk_' + [...bytes].map(b => b.toString(16).padStart(2, '0')).join('')
  const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)))].map(b => b.toString(16).padStart(2, '0')).join('')
  const { error } = await sb.from('ls_ingest_tokens').insert({ token_hash: hash, label })
  if (error) throw new Error(error.message)
  return token
}
export async function listIngestTokens() {
  const sb = await supabase()
  const { data, error } = await sb.from('ls_ingest_tokens').select('token_hash,label,created_at,last_used_at').order('created_at', { ascending: false })
  if (error) throw new Error(error.message)
  return data
}
export async function revokeIngestToken(hash) {
  const sb = await supabase()
  const { error } = await sb.from('ls_ingest_tokens').delete().eq('token_hash', hash)
  if (error) throw new Error(error.message)
}
