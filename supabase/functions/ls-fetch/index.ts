// LearnStock: 記事ページ・RSS をサーバー側で取得して返す（ブラウザの CORS 制限を避けるため）
// ログイン中のユーザーだけが使える（Authorization: Bearer <ユーザーの JWT> をここでも確認する）
import { createClient } from 'jsr:@supabase/supabase-js@2'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json; charset=utf-8' } })
// invoke() は 2xx 以外だと本文を読まないので、利用者に見せたいエラーは 200 + { error } で返す
const MAX_BYTES = 6_000_000
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15 LearnStock/0.1'

function blockedHost(h: string) {
  h = h.toLowerCase().replace(/^\[|\]$/g, '')
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal')) return true
  if (/^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(h)) return true
  if (h === '::1' || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80')) return h.includes(':')
  return false
}

async function readCapped(res: Response) {
  const reader = res.body?.getReader()
  if (!reader) return new Uint8Array()
  const chunks: Uint8Array[] = []
  let n = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    n += value.length
    if (n > MAX_BYTES) { await reader.cancel(); break }
    chunks.push(value)
  }
  const out = new Uint8Array(Math.min(n, MAX_BYTES))
  let o = 0
  for (const c of chunks) { out.set(c.subarray(0, out.length - o), o); o += c.length; if (o >= out.length) break }
  return out
}
function decode(bytes: Uint8Array, contentType: string) {
  let charset = (contentType.match(/charset=([^;]+)/i)?.[1] || '').trim().toLowerCase()
  if (!charset) {
    const head = new TextDecoder('ascii').decode(bytes.subarray(0, 4096))
    charset = (head.match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1] || head.match(/encoding=["']([\w-]+)["']/i)?.[1] || 'utf-8').toLowerCase()
  }
  try { return new TextDecoder(charset).decode(bytes) } catch { return new TextDecoder('utf-8').decode(bytes) }
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)

  const jwt = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '')
  if (!jwt) return json({ error: 'ログインが必要です' }, 401)
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { auth: { persistSession: false } })
  const { data: { user } } = await sb.auth.getUser(jwt)
  if (!user) return json({ error: 'ログインが必要です' }, 401)
  // 許可したアカウント（ls_allowed_users）だけが使える。新規登録した他人に API キーを使わせないため
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  const { data: allowed } = await admin.from('ls_allowed_users').select('user_id').eq('user_id', user.id).maybeSingle()
  if (!allowed) return json({ error: 'このアカウントはサーバーの機能を使えません（ls_allowed_users に登録されていません）' }, 200)

  let target: URL
  try {
    const { url } = await req.json()
    target = new URL(String(url))
  } catch { return json({ error: 'URL が正しくありません' }, 200) }
  if (!/^https?:$/.test(target.protocol) || blockedHost(target.hostname)) return json({ error: 'この URL は取得できません' }, 200)

  try {
    let res: Response | null = null
    let current = target
    for (let hop = 0; hop < 6; hop++) {
      res = await fetch(current, { redirect: 'manual', signal: AbortSignal.timeout(20000), headers: { 'user-agent': UA, 'accept': 'text/html,application/xhtml+xml,application/rss+xml,application/atom+xml,application/xml;q=0.9,text/plain;q=0.8,*/*;q=0.5', 'accept-language': 'ja,en;q=0.8' } })
      const loc = res.headers.get('location')
      if (res.status >= 300 && res.status < 400 && loc) {
        const next = new URL(loc, current)
        if (!/^https?:$/.test(next.protocol) || blockedHost(next.hostname)) return json({ error: '転送先を取得できません' }, 200)
        current = next
        continue
      }
      break
    }
    if (!res) return json({ error: '取得できませんでした' }, 200)
    const contentType = res.headers.get('content-type') || ''
    if (/^(image|video|audio)\//.test(contentType) || /application\/(pdf|zip|octet-stream)/.test(contentType)) return json({ error: `この形式（${contentType}）は本文を取れません。ファイルとして追加してください` }, 200)
    const body = decode(await readCapped(res), contentType)
    if (!res.ok) return json({ error: `相手のサイトが ${res.status} を返しました（ログインが必要なページかもしれません。本文を貼り付けて追加できます）`, status: res.status }, 200)
    return json({ status: res.status, url: current.toString(), contentType, body })
  } catch (e) {
    return json({ error: `取得できませんでした: ${e instanceof Error ? e.message : e}` }, 200)
  }
})
