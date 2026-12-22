// 定数・ユーティリティ・設定
/** 画面に出す版（sw.js の VERSION と合わせて上げる）。端末が古い版のままかを確かめるため */
export const APP_BUILD = 'ls-v28'
export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16) }))
export const nowISO = () => new Date().toISOString()
const pad = n => String(n).padStart(2, '0')
/** ローカル日付 YYYY-MM-DD（toISOString は UTC なので使わない） */
export const localDay = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const dayOf = iso => iso ? localDay(new Date(iso)) : ''
/** 'YYYY-MM-DD' をローカル時刻の Date に */
export const parseDay = s => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1) }
export const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x }
export const daysBetween = (a, b) => Math.round((parseDay(localDay(new Date(b))) - parseDay(localDay(new Date(a)))) / 864e5)
export function fmtDate(v, { year = true } = {}) {
  if (!v) return ''
  if (/^\d{4}(-\d{2})?$/.test(v)) return v.replace('-', '/')
  const d = /^\d{4}-\d{2}-\d{2}$/.test(v) ? parseDay(v) : new Date(v)
  if (isNaN(d)) return String(v)
  return year ? `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())}` : `${d.getMonth() + 1}/${d.getDate()}`
}
export function relTime(iso) {
  if (!iso) return ''
  const s = (Date.now() - new Date(iso).getTime()) / 1000
  if (s < 60) return 'たった今'
  if (s < 3600) return `${Math.floor(s / 60)}分前`
  if (s < 86400) return `${Math.floor(s / 3600)}時間前`
  const d = Math.floor(s / 86400)
  if (d < 30) return `${d}日前`
  return fmtDate(iso)
}
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
export const sum = arr => arr.reduce((a, b) => a + (b || 0), 0)
export function groupBy(arr, fn) { const m = new Map(); for (const x of arr) { const k = fn(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x) } return m }
export const uniq = arr => [...new Set(arr.filter(Boolean))]
export const shuffle = arr => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]] } return a }
/** 用語・トピック名の同一判定用 */
export const norm = s => String(s || '').normalize('NFKC').toLowerCase().replace(/[\s・･\-‐ー_.,、。()（）「」『』"'"]/g, '')

// ---------- 資料 ----------
export const ITEM_KINDS = { article: '記事', video: '動画', transcript: '文字起こし', research: '調査レポート', note: 'メモ', podcast: '音声' }
export const ITEM_STATES = { new: '未読', skimmed: '要約を読んだ', read: '読了', studied: '学習済', archived: 'アーカイブ' }
export const STATE_ORDER = ['new', 'skimmed', 'read', 'studied']
export const STATUS = { queued: '処理待ち', processing: 'AI処理中', ready: '整理済み', error: 'エラー' }
export const VIA = { share: '共有', email: 'メール', drive: 'Drive', import: 'ファイル', manual: '手入力', feed: 'フォロー', sample: 'サンプル', bookmarklet: 'ブックマークレット', chrome: 'Chrome' }

const SOURCES = [
  [/nikkei\.com|nikkei\.co\.jp/, '日経'], [/smartnews\.com/, 'SmartNews'], [/news\.line\.me|line\.me/, 'LINEニュース'],
  [/gartner\.(com|co\.jp)/, 'Gartner'], [/youtube\.com|youtu\.be/, 'YouTube'], [/newspicks\.com/, 'NewsPicks'],
  [/note\.com/, 'note'], [/x\.com|twitter\.com/, 'X'], [/itmedia\.co\.jp/, 'ITmedia'], [/nikkei-bp|xtech\.nikkei/, '日経クロステック'],
  [/toyokeizai\.net/, '東洋経済'], [/diamond\.jp/, 'ダイヤモンド'], [/techcrunch\.com/, 'TechCrunch'], [/theverge\.com/, 'The Verge'],
  [/mckinsey\.com/, 'McKinsey'], [/hbr\.org/, 'HBR'], [/anthropic\.com/, 'Anthropic'], [/openai\.com/, 'OpenAI'], [/blog\.google|deepmind/, 'Google'],
  [/drive\.google\.com|docs\.google\.com/, 'Google Drive'], [/arxiv\.org/, 'arXiv'], [/bloomberg/, 'Bloomberg'], [/reuters/, 'Reuters'],
]
export function sourceFromUrl(url) {
  try {
    const h = new URL(url).hostname
    for (const [re, name] of SOURCES) if (re.test(h)) return name
    return h.replace(/^www\./, '')
  } catch { return '' }
}
export function cleanUrl(url) {
  try {
    const u = new URL(String(url).trim())
    for (const k of [...u.searchParams.keys()]) if (/^(utm_|fbclid|gclid|ref$|ref_src|igshid|si$|mc_|n_cid|s_cid)/.test(k)) u.searchParams.delete(k)
    u.hash = ''
    return u.toString()
  } catch { return String(url || '').trim() }
}
export const isUrl = s => /^https?:\/\/\S+$/i.test(String(s || '').trim())
export const firstUrl = s => (String(s || '').match(/https?:\/\/[^\s<>"')\]]+/) || [])[0] || ''
export const isYouTube = url => /youtube\.com\/watch|youtu\.be\/|youtube\.com\/shorts|youtube\.com\/live/.test(url || '')
export const itemDate = it => it.published_at || it.captured_at || it.created_at

// ---------- 用語 ----------
export const TERM_KINDS = { concept: '概念', framework: 'フレームワーク', term: '用語', tech: '技術', org: '企業・組織', person: '人物', english: '英単語' }
export const TERM_REL = { broader: '上位概念', narrower: '下位概念', related: '関連', contrast: '対比', part: '構成要素', synonym: '類義' }
export const ITEM_REL = { follow_up: '続報', background: '背景', contrast: '反論・対立', example: '具体例', same_topic: '同じテーマ', deeper: '詳しく' }
export const CARD_TYPES = { mcq: '4択', qa: '一問一答', cloze: '穴埋め', tf: '正誤', term: '用語', en: '英単語', phrase: 'フレーズ' }

// ---------- 設定（端末ごと・localStorage） ----------
const SKEY = 'learnstock.settings'
// 接続先の Supabase（あなたのプロジェクト）。URL と anon キーは公開して使う前提の値で、データはログインと RLS で守られる。
// ここに入れておくので、新しいブラウザではログインするだけで使える（別の Supabase を使うときは設定で上書きできる）
export const BUILTIN_SUPABASE = {
  url: 'https://aowozgaddvxfrmxvhdms.supabase.co',
  anonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImFvd296Z2FkZHZ4ZnJteHZoZG1zIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODMxMTgyNzUsImV4cCI6MjA5ODY5NDI3NX0.1xNtiQW_OyyFKioaz2D9BKZ4tMPer9atxjXeQie8Nlk',
}
export const DEFAULT_SETTINGS = {
  // 既定はサーバー経由の Gemini（キーは Supabase の Secrets にあり、ブラウザにキーを入れなくてよい）
  provider: 'server', // anthropic | openai | gemini | server
  keys: { anthropic: '', openai: '', gemini: '' },
  models: { anthropic: 'claude-opus-5-5', openai: 'gpt-5-mini', gemini: 'gemini-3.5-flash-lite', openaiImage: 'gpt-image-1', geminiImage: 'gemini-2.5-flash-image', openaiTts: 'gpt-4o-mini-tts' },
  serverProvider: 'gemini',
  effort: 'medium',
  autoProcess: true,
  readerProxy: '',
  goals: { read: 3, review: 20, terms: 3 },
  newPerDay: 15,
  reviewBatch: 20,
  supabase: { url: BUILTIN_SUPABASE.url, anonKey: BUILTIN_SUPABASE.anonKey, autoSync: true },
  lifelog: { enabled: false, rules: [] }, // rules: [{item_id, item_name, kind, metric, threshold}]
  voice: { a: '', b: '', rate: 1.05 },
  // 英会話フレーズ: 1日の新規数・難易度・重点の場面（空ならすべて）・出題の向き・答えを見たら読み上げ・英語の声と速さ（ふつう・ゆっくり）
  phrase: { perDay: 5, level: 'B2', scenes: [], dir: 'ja2en', autoSpeak: true, voice: '', rate: 0.95, slowRate: 0.6 },
  // 時系列マップの裏での更新: auto 新しい資料で更新 / web 一次情報を Web 検索で確認 / webEveryHours その間隔 / feeds フォローを定期的に取得
  chrono: { auto: true, web: true, webEveryHours: 24, feeds: true },
  theme: 'auto',
}
let cached = null
export function settings() {
  if (cached) return cached
  let s = {}
  try { s = JSON.parse(localStorage.getItem(SKEY) || '{}') } catch {}
  cached = withBuiltin(deepMerge(structuredClone(DEFAULT_SETTINGS), s))
  return cached
}
// 以前に空のまま保存した端末でも、組み込みの接続先を使う
function withBuiltin(s) {
  if (!s.supabase.url || !s.supabase.anonKey) { s.supabase.url = BUILTIN_SUPABASE.url; s.supabase.anonKey = BUILTIN_SUPABASE.anonKey }
  return s
}
export function saveSettings(next, { remote = false } = {}) {
  cached = withBuiltin(deepMerge(structuredClone(DEFAULT_SETTINGS), next))
  try { localStorage.setItem(SKEY, JSON.stringify(cached)) } catch {}
  dispatchEvent(new CustomEvent('ls-settings', { detail: { remote } }))
  return cached
}
function deepMerge(a, b) {
  for (const k of Object.keys(b || {})) {
    if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a[k] && typeof a[k] === 'object' && !Array.isArray(a[k])) a[k] = deepMerge(a[k], b[k])
    else a[k] = b[k]
  }
  return a
}
export const aiReady = (s = settings()) => s.provider === 'server' ? !!(s.supabase.url && s.supabase.anonKey) : !!s.keys[s.provider]
