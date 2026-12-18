// LearnStock: AI 呼び出しをサーバー側で行う（API キーを端末に置かないため）
// Secrets: ANTHROPIC_API_KEY / OPENAI_API_KEY / GEMINI_API_KEY（使うものだけ）
// 任意: LS_ANTHROPIC_MODEL（既定 claude-opus-5-5）, LS_EFFORT（既定 medium）, LS_OPENAI_MODEL, LS_GEMINI_MODEL, LS_GEMINI_FALLBACK_MODEL（混雑時の予備。既定 gemini-flash-latest）, LS_OPENAI_IMAGE_MODEL, LS_GEMINI_IMAGE_MODEL
// body: { op: 'text', provider, system, prompt, json, max_tokens, video, web } → { text }（web: Claude の Web 検索 / Gemini の Google 検索を使う）
//       { op: 'image', prompt } → { b64, mime }
import { createClient } from 'jsr:@supabase/supabase-js@2'
import Anthropic from 'npm:@anthropic-ai/sdk@1.20.0'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json; charset=utf-8' } })
const env = (k: string, d = '') => Deno.env.get(k) || d
const FALLBACK_MODELS = /^claude-(fable-5|opus-5|sonnet-5-5)/

async function claude({ system, prompt, max_tokens, web }: { system: string; prompt: string; max_tokens: number; web?: boolean }) {
  const key = env('ANTHROPIC_API_KEY')
  if (!key) throw new Error('サーバーに ANTHROPIC_API_KEY がありません')
  const client = new Anthropic({ apiKey: key })
  const model = env('LS_ANTHROPIC_MODEL', 'claude-opus-5-5')
  const params = {
    model, max_tokens, system,
    output_config: { effort: env('LS_EFFORT', 'medium') },
    // 時系列マップの更新で、公式発表などの一次情報を Web 検索で確かめる
    ...(web ? { tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: 6 }] } : {}),
  }
  // deno-lint-ignore no-explicit-any
  const messages: any[] = [{ role: 'user', content: prompt }]
  let container: string | undefined
  // deno-lint-ignore no-explicit-any
  let msg: any
  // Web 検索が長引くと pause_turn で止まるので、返事をそのまま足して続きを頼む
  for (let i = 0; i < 4; i++) {
    const p = { ...params, messages, ...(container ? { container } : {}) }
    // 安全性の判定で断られたときはサーバー側で別モデルへ自動で切り替える
    msg = FALLBACK_MODELS.test(model)
      // deno-lint-ignore no-explicit-any
      ? await client.beta.messages.stream({ ...p, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } as any).finalMessage()
      // deno-lint-ignore no-explicit-any
      : await client.messages.stream(p as any).finalMessage()
    if (msg.container?.id) container = msg.container.id
    if (msg.stop_reason !== 'pause_turn') break
    messages.push({ role: 'assistant', content: msg.content })
  }
  if (msg.stop_reason === 'pause_turn') throw new Error('Web 検索が長引いて終わりませんでした')
  if (msg.stop_reason === 'refusal') throw new Error('AIが回答を控えました（安全性の判定）')
  if (msg.stop_reason === 'max_tokens') throw new Error('出力が長すぎて途中で切れました')
  // deno-lint-ignore no-explicit-any
  return msg.content.filter((b: any) => b.type === 'text').map((b: any) => b.text).join('')
}

async function openai({ system, prompt, json: asJson, max_tokens }: { system: string; prompt: string; json: boolean; max_tokens: number }) {
  const key = env('OPENAI_API_KEY')
  if (!key) throw new Error('サーバーに OPENAI_API_KEY がありません')
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: env('LS_OPENAI_MODEL', 'gpt-5-mini'),
      messages: [{ role: 'system', content: system + (asJson ? '\n出力はJSONのみ。' : '') }, { role: 'user', content: prompt }],
      ...(asJson ? { response_format: { type: 'json_object' } } : {}),
      max_completion_tokens: max_tokens,
    }),
  })
  if (!res.ok) throw new Error(`OpenAI ${res.status}: ${(await res.text()).slice(0, 300)}`)
  const j = await res.json()
  return j.choices?.[0]?.message?.content || ''
}

// Gemini は古いモデルを廃止すると 404 で後継モデル名（"use models/xxx"）を返すので、一度だけそれで再試行する
// 混雑（503）でもサーバー内ではやり直さない（やり直すと1回の依頼で Gemini を何度も呼び、回数の枠を見えないところで使ってしまうため）
// 返事が来ないまま待ち続けると、サーバーの制限（150秒）で打ち切られて何も分からなくなるので、時間を区切る
async function geminiPost(model: string, key: string, body: unknown, retried = false, timeoutMs = 75000): Promise<Response> {
  const t0 = Date.now()
  let res: Response
  try {
    res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch (e) {
    console.log(`[gemini] model=${model} timeout/network ms=${Date.now() - t0} ${e instanceof Error ? e.name : ''}`)
    return new Response('{"error":{"message":"timeout"}}', { status: 504 })
  }
  // 原因を後から確かめられるよう、Gemini の返事をログに残す（本文は失敗したときだけ、先頭だけ）
  const detail = res.ok ? '' : (await res.clone().text()).replace(/\s+/g, ' ').slice(0, 600)
  console.log(`[gemini] model=${model} status=${res.status} ms=${Date.now() - t0}${detail ? ' body=' + detail : ''}`)
  if (res.status === 404 && !retried) {
    const next = detail.match(/use models\/([\w.-]+)/)?.[1]
    if (next && next !== model) return geminiPost(next, key, body, true)
  }
  return res
}

// 429 の本文から、どの枠（1日・1分・トークン）か、何秒待てばよいかを読む
function quotaInfo(text: string) {
  const ids = [...text.matchAll(/"quotaId":\s*"([^"]+)"/g)].map(m => m[1])
  const delay = Number(text.match(/"retryDelay":\s*"(\d+(?:\.\d+)?)s"/)?.[1] || 0)
  return { ids, delay, daily: ids.some(i => /PerDay/i.test(i)) || (!ids.length && /PerDay/i.test(text)) }
}

async function gemini({ system, prompt, json: asJson, max_tokens, video, web }: { system: string; prompt: string; json: boolean; max_tokens: number; video?: string; web?: boolean }) {
  const key = env('GEMINI_API_KEY')
  if (!key) throw new Error('サーバーに GEMINI_API_KEY がありません')
  const parts: unknown[] = []
  if (video) parts.push({ file_data: { file_uri: video } })
  parts.push({ text: prompt })
  // Google 検索（グラウンディング）は JSON モードと一緒に使えないので、検索するときは文章で返させる（アプリ側で JSON を取り出す）
  const body = { systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts }], ...(web ? { tools: [{ google_search: {} }] } : {}), generationConfig: { maxOutputTokens: max_tokens, ...(asJson && !web ? { responseMimeType: 'application/json' } : {}) } }
  let res = await geminiPost(env('LS_GEMINI_MODEL', 'gemini-3.5-flash-lite'), key, body)
  // そのモデルが混雑・上限のときは、別のモデル（枠も別）で一度だけ試す。だめなら元の返事のまま
  if ([429, 503, 504].includes(res.status)) {
    const alt = await geminiPost(env('LS_GEMINI_FALLBACK_MODEL', 'gemini-flash-latest'), key, body, false, 55000)
    if (alt.ok) res = alt
  }
  if (res.status === 429) {
    const q = quotaInfo(await res.text())
    const tag = `（429 ${q.ids.join(',') || '枠不明'}${q.delay ? ` retry=${Math.ceil(q.delay)}s` : ''}）`
    throw new Error(q.daily
      ? `Gemini の1日の利用上限に達しました。日本時間の午後5時ごろに自動で再開します${tag}`
      : `Gemini の1分あたりの利用上限に達しました。少し待って自動で再開します${tag}`)
  }
  if ([500, 503, 504].includes(res.status)) throw new Error(`Gemini が混み合っています（${res.status}）。少し待って自動で再開します`)
  if (!res.ok) throw new Error(`Gemini ${res.status}: ${(await res.text()).slice(0, 300)}`)
  const j = await res.json()
  const cand = j.candidates?.[0]
  // deno-lint-ignore no-explicit-any
  const out = (cand?.content?.parts || []).map((p: any) => p.text || '').join('')
  const u = j.usageMetadata || {}
  console.log(`[gemini] ok model=${j.modelVersion || ''} in=${u.promptTokenCount ?? '?'} out=${u.candidatesTokenCount ?? '?'} finish=${cand?.finishReason || ''}`)
  // JSON で頼んだのに読めない返事だったら、原因を追えるよう前後を記録する（中身は資料の要約なので先頭と末尾だけ）
  if (asJson && !web && out) {
    try { JSON.parse(out) } catch (e) {
      const pos = Number(String(e).match(/position (\d+)/)?.[1] ?? -1)
      const near = pos >= 0 ? out.slice(Math.max(0, pos - 80), pos + 80) : ''
      console.log(`[gemini] badjson len=${out.length} finish=${cand?.finishReason} err=${String(e).slice(0, 120)} near=${JSON.stringify(near)} head=${JSON.stringify(out.slice(0, 80))} tail=${JSON.stringify(out.slice(-120))}`)
    }
  }
  if (!out) console.log(`[gemini] empty finishReason=${cand?.finishReason} block=${j.promptFeedback?.blockReason || ''}`)
  return out
}

async function image(prompt: string) {
  if (env('OPENAI_API_KEY')) {
    const res = await fetch('https://api.openai.com/v1/images/generations', {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${env('OPENAI_API_KEY')}` },
      body: JSON.stringify({ model: env('LS_OPENAI_IMAGE_MODEL', 'gpt-image-1'), prompt, size: '1024x1024', n: 1 }),
    })
    if (!res.ok) throw new Error(`OpenAI 画像 ${res.status}: ${(await res.text()).slice(0, 300)}`)
    const j = await res.json()
    return { b64: j.data[0].b64_json, mime: 'image/png' }
  }
  if (env('GEMINI_API_KEY')) {
    const res = await geminiPost(env('LS_GEMINI_IMAGE_MODEL', 'gemini-2.5-flash-image'), env('GEMINI_API_KEY'), { contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { responseModalities: ['TEXT', 'IMAGE'] } })
    if (!res.ok) throw new Error(`Gemini 画像 ${res.status}: ${(await res.text()).slice(0, 300)}`)
    const j = await res.json()
    // deno-lint-ignore no-explicit-any
    const part = (j.candidates?.[0]?.content?.parts || []).find((p: any) => p.inlineData || p.inline_data)
    const d = part?.inlineData || part?.inline_data
    if (!d) throw new Error('Gemini から画像が返りませんでした')
    return { b64: d.data, mime: d.mimeType || d.mime_type || 'image/png' }
  }
  throw new Error('サーバーに画像用のキー（OPENAI_API_KEY か GEMINI_API_KEY）がありません')
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)
  const jwt = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '')
  if (!jwt) return json({ error: 'ログインが必要です' }, 401)
  const sb = createClient(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'), { auth: { persistSession: false } })
  const { data: { user } } = await sb.auth.getUser(jwt)
  if (!user) return json({ error: 'ログインが必要です' }, 401)
  // 許可したアカウント（ls_allowed_users）だけが使える。新規登録した他人に API キーを使わせないため
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
  const { data: allowed } = await admin.from('ls_allowed_users').select('user_id').eq('user_id', user.id).maybeSingle()
  if (!allowed) return json({ error: 'このアカウントはサーバーの機能を使えません（ls_allowed_users に登録されていません）' }, 200)

  try {
    const b = await req.json()
    if (b.op === 'image') return json(await image(String(b.prompt || '').slice(0, 4000)))
    const args = { system: String(b.system || ''), prompt: String(b.prompt || ''), json: b.json !== false, max_tokens: Math.min(Number(b.max_tokens) || 16000, 64000), video: b.video ? String(b.video) : undefined, web: b.web === true }
    if (!args.prompt) return json({ error: 'prompt がありません' }, 200)
    const provider = b.provider || 'anthropic'
    const text = provider === 'openai' ? await openai(args) : provider === 'gemini' ? await gemini(args) : await claude(args)
    return json({ text })
  } catch (e) {
    console.log(`[ls-ai] error: ${e instanceof Error ? e.message : String(e)}`)
    // invoke() は 2xx 以外だと中身を読まないので、エラーも 200 で返す
    return json({ error: e instanceof Error ? e.message : String(e) }, 200)
  }
})
