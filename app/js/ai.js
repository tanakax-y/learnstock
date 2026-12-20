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
export async function generate({ system, prompt, json = true, maxTokens = 16000, video = null, signal, web = false } = {}) {
  const s = settings()
  web = web && canWeb(s)
  if (s.provider === 'gemini' || (s.provider === 'server' && s.serverProvider === 'gemini')) await geminiGate(String(system || '').length + String(prompt || '').length)
  switch (s.provider) {
    case 'server': return viaServer({ op: 'text', provider: s.serverProvider, system, prompt, json, max_tokens: maxTokens, video, web })
    case 'openai': return openai(s, { system, prompt, json, maxTokens, signal })
    case 'gemini': return gemini(s, { system, prompt, json, maxTokens, video, signal, web })
    default: return anthropic(s, { system, prompt, maxTokens, web })
  }
}
/** Web 検索で一次情報を確かめられるか（Claude の Web 検索 / Gemini の Google 検索。OpenAI は未対応） */
export function canWeb(s = settings()) {
  const p = s.provider === 'server' ? s.serverProvider : s.provider
  return p === 'anthropic' || p === 'gemini'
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
  if (/JSONとして読めません/.test(m)) return null // 返事の中身の数字（503 など）を混雑と取り違えない
  if (/1日の(利用)?上限|PerDay/i.test(m)) return 'daily'
  if (/利用上限|上限に達し|\b429\b|RESOURCE_EXHAUSTED/.test(m)) return 'rate'
  if (/混み合って|\b50[034]\b|overloaded|UNAVAILABLE|high demand|non-2xx|Failed to send/i.test(m)) return 'busy'
  return null
}

export async function generateJSON(args) {
  const text = await generate({ ...args, json: true })
  try { return parseJSON(text) } catch (e) {
    if (!(e instanceof AIError)) throw e
    // 読めない返事はたまにしか出ないので、もう一度だけ作り直してもらう
    console.warn('JSON を読めなかったので作り直します', String(text || '').slice(0, 300))
    return parseJSON(await generate({ ...args, json: true }))
  }
}

export function parseJSON(text) {
  let t = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '')
  try { return JSON.parse(t) } catch {}
  const a = t.indexOf('{'), b = t.lastIndexOf('}')
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)) } catch {} }
  // AI がよく壊すところ（文字列の中の生の改行、\( など数式の \、末尾の余分な ,、途中で切れた閉じ括弧）を直して読む
  const a2 = t.indexOf('{')
  if (a2 >= 0) { try { return JSON.parse(repairJSON(t.slice(a2))) } catch {} }
  // Web 検索を使ったときは、JSON の前に説明文（波かっこを含むこともある）が付くことがあるので、行頭の { から順に試す
  const fence = t.match(/```(?:json)?\s*(\{[\s\S]*\})\s*```/)
  if (fence) { try { return JSON.parse(fence[1]) } catch {} }
  for (let i = t.indexOf('{'); i >= 0; i = t.indexOf('{', i + 1)) {
    const end = balancedEnd(t, i)
    if (end > i) { try { const v = JSON.parse(t.slice(i, end + 1)); if (v && typeof v === 'object') return v } catch {} }
  }
  throw new AIError(`AIの返答をJSONとして読めませんでした。もう一度お試しください。（${jsonErrorHint(t)}）`)
}

/** よくある壊れ方を直した JSON 文字列を返す（直せないところはそのまま） */
export function repairJSON(t) {
  let out = '', inStr = false
  const stack = []
  for (let i = 0; i < t.length; i++) {
    const ch = t[i]
    if (inStr) {
      if (ch === '\\') {
        const nx = t[i + 1]
        if (nx !== undefined && '"\\/bfnrt'.includes(nx)) { out += ch + nx; i++ }
        else if (nx === 'u' && /^[0-9a-fA-F]{4}$/.test(t.slice(i + 2, i + 6))) { out += t.slice(i, i + 6); i += 5 }
        else out += '\\\\' // 数式の \alpha などは \ を文字として残す
      } else if (ch === '"') {
        // 文字列の途中に引用符がそのまま入っていることがある。次が , } ] : でなければ文字として扱う
        const rest = t.slice(i + 1).match(/^\s*(.)/)
        if (!rest || ',}]:'.includes(rest[1])) { inStr = false; out += ch } else out += '\\"'
      } else if (ch === '\n') out += '\\n'
      else if (ch === '\r') out += '\\r'
      else if (ch === '\t') out += '\\t'
      else if (ch < ' ') out += ' '
      else out += ch
      continue
    }
    if (ch === '"') inStr = true
    else if (ch === '{' || ch === '[') stack.push(ch === '{' ? '}' : ']')
    else if (ch === '}' || ch === ']') { out = out.replace(/,\s*$/, ''); stack.pop(); if (!stack.length) { out += ch; break } } // 閉じる前の余分な , を消す
    out += ch
  }
  // 途中で切れていたら閉じる
  if (inStr) out += '"'
  out = out.replace(/,\s*$/, '')
  while (stack.length) out += stack.pop()
  return out
}

/** なぜ読めなかったかの短い手がかり（エラーの欄に残して原因を追えるように） */
function jsonErrorHint(t) {
  if (!t) return '返事が空でした'
  try { JSON.parse(t) } catch (e) { return `${String(e.message).slice(0, 80)} / 長さ${t.length}字 / 末尾「${t.slice(-40).replace(/\s+/g, ' ')}」` }
  return `長さ${t.length}字`
}

/** start の { に対応する } の位置（文字列の中の括弧は数えない）。見つからなければ -1 */
function balancedEnd(t, start) {
  let depth = 0, inStr = false, esc = false
  for (let i = start; i < t.length; i++) {
    const ch = t[i]
    if (inStr) { if (esc) esc = false; else if (ch === '\\') esc = true; else if (ch === '"') inStr = false; continue }
    if (ch === '"') inStr = true
    else if (ch === '{') depth++
    else if (ch === '}' && --depth === 0) return i
  }
  return -1
}

// ---------- Claude（Anthropic SDK をブラウザから） ----------
async function anthropic(s, { system, prompt, maxTokens, web = false }) {
  if (!s.keys.anthropic) throw new AIError('設定で Claude の API キーを入力してください')
  anthropicMod ||= await import('anthropic')
  const Anthropic = anthropicMod.default || anthropicMod.Anthropic
  const client = new Anthropic({ apiKey: s.keys.anthropic, dangerouslyAllowBrowser: true })
  const model = s.models.anthropic
  const params = {
    model, max_tokens: maxTokens, system,
    output_config: { effort: s.effort || 'medium' },
    // Web 検索（Anthropic のサーバー側で実行される）。公式発表などの一次情報を確かめるのに使う
    ...(web ? { tools: [{ type: 'web_search_20260318', name: 'web_search', max_uses: 8 }] } : {}),
  }
  let msg
  try {
    const messages = [{ role: 'user', content: prompt }]
    let container
    // Web 検索が長引くと pause_turn で一度止まるので、返事をそのまま足して続きを頼む（最大5回）
    for (let i = 0; i < 6; i++) {
      const p = { ...params, messages, ...(container ? { container } : {}) }
      msg = FALLBACK_MODELS.test(model)
        // 安全性の判定で断られたとき、サーバー側で別モデルに自動で切り替える
        ? await client.beta.messages.stream({ ...p, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' }).finalMessage()
        : await client.messages.stream(p).finalMessage()
      if (msg.container?.id) container = msg.container.id
      if (msg.stop_reason !== 'pause_turn') break
      messages.push({ role: 'assistant', content: msg.content })
    }
    if (msg.stop_reason === 'pause_turn') throw new AIError('Web 検索が長引いて終わりませんでした。もう一度お試しください')
  } catch (e) {
    if (e instanceof AIError) throw e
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

async function gemini(s, { system, prompt, json, maxTokens, video, signal, web = false }) {
  if (!s.keys.gemini) throw new AIError('設定で Gemini の API キーを入力してください')
  const parts = []
  if (video) parts.push({ file_data: { file_uri: video } })
  parts.push({ text: prompt })
  const res = await geminiPost(s.models.gemini, s.keys.gemini, signal, {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts }],
      // Google 検索（グラウンディング）は JSON モードと一緒に使えないので、そのときは文章で返させて JSON を取り出す
      ...(web ? { tools: [{ google_search: {} }] } : {}),
      generationConfig: { maxOutputTokens: maxTokens, ...(json && !web ? { responseMimeType: 'application/json' } : {}) },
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

// ---------- 録音の文字起こし（英会話フレーズの発音チェック用） ----------
/** 使えるキーがあれば true（OpenAI か Gemini。Claude は音声を受け付けない） */
export const canTranscribe = (s = settings()) => !!(s.keys.openai || s.keys.gemini)
const blobToBase64 = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.onerror = () => rej(r.error); r.readAsDataURL(blob) })
/** 英語の録音を文字にする。キーが無ければ null */
export async function transcribeEnglish(blob) {
  const s = settings()
  const type = (blob.type || 'audio/mp4').split(';')[0]
  if (s.keys.openai) {
    const fd = new FormData()
    fd.append('file', blob, 'speech.' + (type.includes('webm') ? 'webm' : type.includes('ogg') ? 'ogg' : 'm4a'))
    fd.append('model', 'gpt-4o-mini-transcribe')
    fd.append('language', 'en')
    const res = await fetch('https://api.openai.com/v1/audio/transcriptions', { method: 'POST', headers: { authorization: `Bearer ${s.keys.openai}` }, body: fd })
    if (!res.ok) throw new AIError(`文字起こし（OpenAI）: ${res.status} ${(await res.text()).slice(0, 200)}`)
    return String((await res.json()).text || '').trim()
  }
  if (s.keys.gemini) {
    const body = { contents: [{ role: 'user', parts: [
      { inline_data: { mime_type: type, data: await blobToBase64(blob) } },
      { text: 'Transcribe exactly what the speaker says in English, word for word, without correcting grammar or pronunciation mistakes. Output only the transcript. If nothing intelligible is said, output nothing.' },
    ] }] }
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(s.models.gemini)}:generateContent`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': s.keys.gemini }, body: JSON.stringify(body) })
    if (!res.ok) throw new AIError(`文字起こし（Gemini）: ${res.status} ${(await res.text()).slice(0, 200)}`)
    const j = await res.json()
    return (j.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('').trim()
  }
  return null
}
