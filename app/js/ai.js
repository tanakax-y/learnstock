// AI プロバイダの切り替え（Claude / OpenAI / Gemini / サーバー経由）
import { settings } from './model.js'
import { supabase } from './sync.js'

export class AIError extends Error {}

const FALLBACK_MODELS = /^claude-(fable-5|opus-5|sonnet-5-5)/
let anthropicMod = null

export function providerLabel(s = settings()) {
  if (s.provider === 'server') return `サーバー経由（${s.serverProvider}）`
  return { anthropic: `Claude（${s.models.anthropic}）`, openai: `OpenAI（${s.models.openai}）`, gemini: `Gemini（${s.models.gemini}）` }[s.provider]
}

/** テキストを生成。json=true のときは JSON だけを返すよう各社の JSON モードを使う */
export async function generate({ system, prompt, json = true, maxTokens = 16000, video = null, signal } = {}) {
  const s = settings()
  if (s.provider === 'gemini' || (s.provider === 'server' && s.serverProvider === 'gemini')) await geminiGate(String(system || '').length + String(prompt || '').length)
  switch (s.provider) {
    case 'server': return viaServer({ op: 'text', provider: s.serverProvider, system, prompt, json, max_tokens: maxTokens, video })
    case 'openai': return openai(s, { system, prompt, json, maxTokens, signal })
    case 'gemini': return gemini(s, { system, prompt, json, maxTokens, video, signal })
    default: return anthropic(s, { system, prompt, maxTokens })
  }
}
// Gemini 無料枠（1分15回・25万トークン）を超えないよう、呼び出しの間隔を空ける（この画面の中だけで数える）
const recentCalls = []
const sleep = ms => new Promise(r => setTimeout(r, ms))
async function geminiGate(chars) {
  const tok = Math.ceil(chars * 0.8) // 日本語はおよそ1文字0.6〜1トークン。多めに見積もる
  for (;;) {
    const now = Date.now()
    while (recentCalls.length && now - recentCalls[0].t > 60000) recentCalls.shift()
    const used = recentCalls.reduce((a, r) => a + r.tok, 0)
    const last = recentCalls[recentCalls.length - 1]
    const gapOk = !last || now - last.t >= 5000 // 1件ごとに最低5秒あける
    if (gapOk && recentCalls.length < 12 && (used + tok <= 200000 || !recentCalls.length)) break
    await sleep(!gapOk ? 5000 - (now - last.t) + 100 : Math.max(1000, 60000 - (now - recentCalls[0].t) + 200))
  }
  recentCalls.push({ t: Date.now(), tok })
}

/** 待てば直るエラーか: 'daily'（1日の上限）/ 'rate'（1分の上限）/ 'busy'（混雑）/ null */
export function transientKind(message) {
  const m = String(message || '')
  if (/1日の(利用)?上限|PerDay/i.test(m)) return 'daily'
  if (/利用上限|上限に達し|\b429\b|RESOURCE_EXHAUSTED/.test(m)) return 'rate'
  if (/混み合って|\b50[034]\b|overloaded|UNAVAILABLE|high demand|non-2xx|Failed to send/i.test(m)) return 'busy'
  return null
}

export async function generateJSON(args) { return parseJSON(await generate({ ...args, json: true })) }

export function parseJSON(text) {
  let t = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '')
  try { return JSON.parse(t) } catch {}
  const a = t.indexOf('{'), b = t.lastIndexOf('}')
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)) } catch {} }
  throw new AIError('AIの返答をJSONとして読めませんでした。もう一度お試しください。')
}

// ---------- Claude（Anthropic SDK をブラウザから） ----------
async function anthropic(s, { system, prompt, maxTokens }) {
  if (!s.keys.anthropic) throw new AIError('設定で Claude の API キーを入力してください')
  anthropicMod ||= await import('anthropic')
  const Anthropic = anthropicMod.default || anthropicMod.Anthropic
  const client = new Anthropic({ apiKey: s.keys.anthropic, dangerouslyAllowBrowser: true })
  const model = s.models.anthropic
  const params = {
    model, max_tokens: maxTokens, system,
    messages: [{ role: 'user', content: prompt }],
    output_config: { effort: s.effort || 'medium' },
  }
  let msg
  try {
    msg = FALLBACK_MODELS.test(model)
      // 安全性の判定で断られたとき、サーバー側で別モデルに自動で切り替える
      ? await client.beta.messages.stream({ ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }).finalMessage()
      : await client.messages.stream(params).finalMessage()
  } catch (e) {
    const st = e?.status
    if (st === 401) throw new AIError('Claude の API キーが正しくありません')
    if (st === 429) throw new AIError('Claude の利用上限に達しました。少し待ってから再実行してください')
    if (st === 529 || st === 503) throw new AIError('Claude が混み合っています。少し待ってから再実行してください')
    throw new AIError(`Claude: ${e?.message || e}`)
  }
  if (msg.stop_reason === 'refusal') throw new AIError('AIが回答を控えました（安全性の判定）。内容を確認してください。')
  if (msg.stop_reason === 'max_tokens') throw new AIError('出力が長すぎて途中で切れました。資料を分けて取り込んでください。')
  return msg.content.filter(b => b.type === 'text').map(b => b.text).join('')
}

// ---------- OpenAI ----------
async function openai(s, { system, prompt, json, maxTokens, signal }) {
  if (!s.keys.openai) throw new AIError('設定で OpenAI の API キーを入力してください')
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST', signal,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${s.keys.openai}` },
    body: JSON.stringify({
      model: s.models.openai,
      messages: [{ role: 'system', content: system + (json ? '\n出力はJSONのみ。' : '') }, { role: 'user', content: prompt }],
      ...(json ? { response_format: { type: 'json_object' } } : {}),
      max_completion_tokens: maxTokens,
    }),
  })
  if (!res.ok) throw new AIError(`OpenAI: ${res.status} ${(await res.text()).slice(0, 300)}`)
  const j = await res.json()
  return j.choices?.[0]?.message?.content || ''
}

// ---------- Gemini ----------
// Gemini は古いモデルを廃止すると 404 で後継モデル名（"use models/xxx"）を返すので、一度だけそれで再試行する
async function geminiPost(model, key, signal, body, retried = false, attempt = 0) {
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST', signal, headers: { 'content-type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body),
  })
  if (res.status === 404 && !retried) {
    const next = (await res.clone().text()).match(/use models\/([\w.-]+)/)?.[1]
    if (next && next !== model) return geminiPost(next, key, signal, body, true)
  }
  // 混雑（503）・一時的なエラー（500）は少し待って最大2回やり直す（回数制限の 429 はやり直すと枠を余計に使うので、すぐ止める）
  if ([500, 503].includes(res.status) && attempt < 2) {
    await new Promise(r => setTimeout(r, [4000, 10000][attempt]))
    return geminiPost(model, key, signal, body, retried, attempt + 1)
  }
  return res
}

async function gemini(s, { system, prompt, json, maxTokens, video, signal }) {
  if (!s.keys.gemini) throw new AIError('設定で Gemini の API キーを入力してください')
  const parts = []
  if (video) parts.push({ file_data: { file_uri: video } })
  parts.push({ text: prompt })
  const res = await geminiPost(s.models.gemini, s.keys.gemini, signal, {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts }],
      generationConfig: { maxOutputTokens: maxTokens, ...(json ? { responseMimeType: 'application/json' } : {}) },
  })
  if (res.status === 429) throw new AIError(/PerDay/i.test(await res.text())
    ? 'Gemini の1日の利用上限に達しました。日本時間の午後5時ごろに自動で再開します'
    : 'Gemini の1分あたりの利用上限に達しました。少し待って自動で再開します')
  if (res.status === 503) throw new AIError('Gemini が混み合っています（503）。少し待って自動で再開します')
  if (!res.ok) throw new AIError(`Gemini: ${res.status} ${(await res.text()).slice(0, 300)}`)
  const j = await res.json()
  return (j.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('')
}

// ---------- サーバー経由（Supabase Edge Function ls-ai。キーは Secrets に保管） ----------
async function viaServer(body) {
  const sb = await supabase()
  if (!sb) throw new AIError('サーバー経由で使うには Supabase の設定とログインが必要です')
  // 約300KB を超えると Supabase に届かず、返事が来ないまま止まるので、送る前に止める
  const kb = Math.round(new Blob([JSON.stringify(body)]).size / 1024)
  if (kb > 270) throw new AIError(`送る内容が大きすぎます（約${kb}KB。サーバー経由は約270KBまで）。本文を短くするか、資料を分けてください`)
  const { data, error } = await sb.functions.invoke('ls-ai', { body })
  if (error) throw new AIError(`サーバー: ${error.message}`)
  if (data?.error) throw new AIError(`サーバー: ${data.error}`)
  return body.op === 'text' ? data.text : data
}

// ---------- 画像 ----------
export function canImage(s = settings()) { return s.provider === 'server' || !!s.keys.openai || !!s.keys.gemini }
export async function generateImage(prompt) {
  const s = settings()
  if (s.provider === 'server') return viaServer({ op: 'image', prompt })
  if (s.keys.openai) {
    const res = await fetch('https://api.openai.com/v1/images/generations', {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${s.keys.openai}` },
      body: JSON.stringify({ model: s.models.openaiImage, prompt, size: '1024x1024', n: 1 }),
    })
    if (!res.ok) throw new AIError(`OpenAI 画像: ${res.status} ${(await res.text()).slice(0, 300)}`)
    const j = await res.json()
    return { b64: j.data[0].b64_json, mime: 'image/png' }
  }
  if (s.keys.gemini) {
    const res = await geminiPost(s.models.geminiImage, s.keys.gemini, undefined, { contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { responseModalities: ['TEXT', 'IMAGE'] } })
    if (!res.ok) throw new AIError(`Gemini 画像: ${res.status} ${(await res.text()).slice(0, 300)}`)
    const j = await res.json()
    const part = (j.candidates?.[0]?.content?.parts || []).find(p => p.inlineData || p.inline_data)
    const d = part?.inlineData || part?.inline_data
    if (!d) throw new AIError('Gemini から画像が返りませんでした')
    return { b64: d.data, mime: d.mimeType || d.mime_type || 'image/png' }
  }
  throw new AIError('画像の生成には OpenAI か Gemini のキー（またはサーバー経由）が必要です')
}

// ---------- 読み上げ（OpenAI TTS。無ければ端末の読み上げを使う） ----------
export function canCloudTts(s = settings()) { return !!s.keys.openai }
export async function cloudTts(text, voice = 'alloy') {
  const s = settings()
  const res = await fetch('https://api.openai.com/v1/audio/speech', {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${s.keys.openai}` },
    body: JSON.stringify({ model: s.models.openaiTts, voice, input: text, response_format: 'mp3' }),
  })
  if (!res.ok) throw new AIError(`OpenAI 音声: ${res.status} ${(await res.text()).slice(0, 200)}`)
  return res.blob()
}
