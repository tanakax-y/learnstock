// LearnStock 取り込み口: iPhone ショートカット / ブックマークレット / Gmail・Drive の Apps Script から資料を受け取る
// 認証: ヘッダ x-ingest-token（lsk_…）。DB には SHA-256 ハッシュだけがある（ls_ingest_tokens）
// 受け取った資料は ls_items に status=queued で入り、アプリが開いたときに AI が整理する
// deploy: verify_jwt = false（トークンで認証するため）
import { createClient } from 'jsr:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type, x-ingest-token, authorization, apikey, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json; charset=utf-8' } })

const MAX_BYTES = 3_000_000
const SOURCES: [RegExp, string][] = [
  [/nikkei\.com/, '日経'], [/smartnews\.com/, 'SmartNews'], [/news\.line\.me|line\.me\/.*news/, 'LINEニュース'],
  [/gartner\.(com|co\.jp)/, 'Gartner'], [/youtube\.com|youtu\.be/, 'YouTube'], [/newspicks\.com/, 'NewsPicks'],
  [/note\.com/, 'note'], [/x\.com|twitter\.com/, 'X'], [/itmedia\.co\.jp/, 'ITmedia'], [/nikkei\.co\.jp|xtech\.nikkei/, '日経クロステック'],
]

async function sha256(s: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('')
}
function cleanUrl(u: string) {
  try {
    const url = new URL(u.trim())
    for (const k of [...url.searchParams.keys()]) if (/^(utm_|fbclid|gclid|igshid|mc_|ref$|ref_src|s$|smid|n_cid)/i.test(k)) url.searchParams.delete(k)
    url.hash = ''
    return url.toString()
  } catch { return '' }
}
function sourceOf(u: string) {
  for (const [re, name] of SOURCES) if (re.test(u)) return name
  try { return new URL(u).hostname.replace(/^www\./, '') } catch { return '' }
}
function decodeEntities(s: string) {
  return s.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d))).replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&amp;/g, '&')
}
/** HTML をざっくり Markdown 風のテキストに（見出し・箇条書き・段落を残す） */
function htmlToText(html: string) {
  const title = decodeEntities((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '').trim())
  let s = html.replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|noscript|svg|nav|footer|header|form|iframe)[\s\S]*?<\/\1>/gi, '')
  const body = s.match(/<body[^>]*>([\s\S]*)<\/body>/i)?.[1] || s
  s = body
    .replace(/<h([1-6])[^>]*>/gi, (_, n) => '\n\n' + '#'.repeat(Number(n)) + ' ')
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<(br|hr)\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|section|article|h[1-6]|li|tr|table|blockquote|pre)>/gi, '\n')
    .replace(/<t[dh][^>]*>/gi, ' | ')
    .replace(/<[^>]+>/g, '')
  s = decodeEntities(s).replace(/[ \t ]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim()
  return { title, text: s }
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ ok: false, error: 'POST で送ってください' }, 405)

  const token = (req.headers.get('x-ingest-token') || '').trim()
  if (!/^lsk_[0-9a-f]{48}$/.test(token)) return json({ ok: false, error: 'トークンがありません（x-ingest-token）' }, 401)

  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  const hash = await sha256(token)
  const { data: tk, error: tkErr } = await sb.from('ls_ingest_tokens').select('user_id,label').eq('token_hash', hash).maybeSingle()
  if (tkErr) return json({ ok: false, error: 'サーバーエラー' }, 500)
  if (!tk) return json({ ok: false, error: 'トークンが無効です' }, 401)
  const userId = tk.user_id as string

  const raw = await req.text()
  if (raw.length > MAX_BYTES) return json({ ok: false, error: '大きすぎます（3MB まで）' }, 413)
  const ct = req.headers.get('content-type') || ''
  // deno-lint-ignore no-explicit-any
  let p: any = {}
  if (ct.includes('json')) { try { p = JSON.parse(raw) } catch { p = { text: raw } } }
  else if (ct.includes('x-www-form-urlencoded')) p = Object.fromEntries(new URLSearchParams(raw))
  else p = { text: raw }
  if (typeof p === 'string') p = { text: p }

  let url = String(p.url || '').trim()
  let title = String(p.title || '').trim().slice(0, 300)
  let text = String(p.text || '').trim()
  const html = String(p.html || '')
  const via = String(p.via || 'share').slice(0, 20)
  let source = String(p.source || '').slice(0, 80)
  const kind = String(p.kind || '')
  let note = String(p.note || '').slice(0, 2000)
  const publishedAt = /^\d{4}-\d{2}-\d{2}/.test(String(p.published_at || '')) ? String(p.published_at).slice(0, 10) : null

  // 疎通テスト
  if (p.test || text === 'テスト' || text === 'test') {
    await sb.from('ls_ingest_tokens').update({ last_used_at: new Date().toISOString() }).eq('token_hash', hash)
    return json({ ok: true, test: true, message: `「${tk.label}」のトークンで受け付けられます` })
  }

  if (html && !text) { const h = htmlToText(html); text = h.text; title ||= h.title }
  // 共有シートから「URL だけ（＋ひとこと）」が届いたとき
  if (!url) {
    const m = text.match(/https?:\/\/[^\s<>"'）)\]]+/)
    if (m && text.length < 800) { url = m[0]; note = [note, text.replace(m[0], '').trim()].filter(Boolean).join('\n'); text = '' }
    else if (m && !p.url && text.length >= 800) url = ''
  }
  if (url) url = cleanUrl(url)
  if (!url && text.length < 20) return json({ ok: false, error: 'URL か本文を送ってください' }, 400)
  if (!source) source = url ? sourceOf(url) : via === 'email' ? 'メール' : via === 'drive' ? 'Google Drive' : ''
  const isVideo = /youtube\.com\/watch|youtu\.be\/|youtube\.com\/shorts|youtube\.com\/live/.test(url)

  // 同じ URL がすでにあれば本文だけ足す
  if (url) {
    const { data: dup } = await sb.from('ls_items').select('id,status').eq('user_id', userId).eq('url', url).eq('deleted', false).limit(1).maybeSingle()
    if (dup) {
      if (text.length > 200) {
        await sb.from('ls_bodies').upsert({ id: dup.id, user_id: userId, text, truncated: false }, { onConflict: 'id' })
        if (dup.status === 'error') await sb.from('ls_items').update({ status: 'queued', error: '' }).eq('id', dup.id)
      }
      await sb.from('ls_ingest_tokens').update({ last_used_at: new Date().toISOString() }).eq('token_hash', hash)
      return json({ ok: true, duplicate: true, id: dup.id })
    }
  }

  const { data: item, error } = await sb.from('ls_items').insert({
    user_id: userId,
    kind: ['article', 'video', 'transcript', 'research', 'note', 'podcast'].includes(kind) ? kind : isVideo ? 'video' : 'article',
    title, url, source, via, note, published_at: publishedAt,
    captured_at: new Date().toISOString(), status: 'queued', state: 'new', later: false,
    tags: [], topic_ids: [], term_ids: [], importance: 3,
  }).select('id').single()
  if (error) return json({ ok: false, error: `保存に失敗しました: ${error.message}` }, 500)

  if (text) {
    const { error: bErr } = await sb.from('ls_bodies').insert({ id: item.id, user_id: userId, text, truncated: false })
    if (bErr) return json({ ok: false, error: `本文の保存に失敗しました: ${bErr.message}` }, 500)
  }
  await sb.from('ls_activity').insert({ user_id: userId, type: 'item_added', ref_id: item.id, ref_table: 'items', xp: 1, day: new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10), occurred_at: new Date().toISOString(), meta: { via } })
  await sb.from('ls_ingest_tokens').update({ last_used_at: new Date().toISOString() }).eq('token_hash', hash)
  return json({ ok: true, id: item.id, title: title || url })
})
